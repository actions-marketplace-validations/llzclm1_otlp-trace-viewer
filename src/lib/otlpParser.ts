export interface NormalizedSpan {
  traceId: string;
  spanId: string;
  parentSpanId: string;
  name: string;
  serviceName: string;
  kind: string;
  startTimeMs: number;
  endTimeMs: number;
  durationMs: number;
  status: 'UNSET' | 'OK' | 'ERROR';
  statusMessage?: string;
  attributes: Record<string, string | number | boolean>;
  events: Array<{
    name: string;
    timeMs: number;
    attributes: Record<string, string | number | boolean>;
  }>;
  depth: number;
}

export interface TraceGroup {
  traceId: string;
  rootName: string;
  spans: NormalizedSpan[];
  minStartMs: number;
  maxEndMs: number;
  totalDurationMs: number;
  services: string[];
  errorCount: number;
}

export interface ParsedTraceResult {
  format: 'OTLP JSON' | 'OTLP NDJSON' | 'OTLP Protobuf (.pb)' | 'Jaeger JSON';
  traces: TraceGroup[];
  totalSpans: number;
}

const SPAN_KINDS: Record<number, string> = {
  0: 'UNSPECIFIED',
  1: 'INTERNAL',
  2: 'SERVER',
  3: 'CLIENT',
  4: 'PRODUCER',
  5: 'CONSUMER',
};

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function normalizeId(raw: unknown, expectedBytes: 8 | 16): string {
  if (!raw) return '';
  const s = String(raw).trim();
  if (!s) return '';
  const hexLen = expectedBytes * 2;
  if (/^[0-9a-fA-F]+$/.test(s) && s.length === hexLen) {
    const lower = s.toLowerCase();
    return /^0+$/.test(lower) ? '' : lower;
  }
  // Handle Base64-encoded traceId (24 chars) or spanId (12 chars) from protojson exporters
  if (/^[A-Za-z0-9+/]+=*$/.test(s) && (s.length === 24 || s.length === 12)) {
    try {
      const bin = atob(s);
      if (bin.length === expectedBytes) {
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const hex = bytesToHex(bytes);
        return /^0+$/.test(hex) ? '' : hex;
      }
    } catch {
      // fall through
    }
  }
  return /^0+$/.test(s) ? '' : s;
}

function decodeAnyValue(val: Record<string, unknown> | undefined): string | number | boolean {
  if (!val) return '';
  if (val.stringValue !== undefined) return String(val.stringValue);
  if (val.intValue !== undefined) return Number(val.intValue);
  if (val.doubleValue !== undefined) return Number(val.doubleValue);
  if (val.boolValue !== undefined) return Boolean(val.boolValue);
  if (val.bytesValue !== undefined) return String(val.bytesValue);
  if (val.arrayValue && typeof val.arrayValue === 'object') {
    const values = (val.arrayValue as { values?: Array<Record<string, unknown>> }).values || [];
    return JSON.stringify(values.map((v) => decodeAnyValue(v)));
  }
  if (val.kvlistValue && typeof val.kvlistValue === 'object') {
    const values =
      (val.kvlistValue as { values?: Array<{ key: string; value?: Record<string, unknown> }> })
        .values || [];
    return JSON.stringify(extractAttributes(values));
  }
  return JSON.stringify(val);
}

function extractAttributes(
  attrs?: Array<{ key: string; value?: Record<string, unknown> }>
): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  if (!Array.isArray(attrs)) return out;
  for (const item of attrs) {
    if (item?.key) out[item.key] = decodeAnyValue(item.value);
  }
  return out;
}

function nsToMs(ns: string | number | bigint | undefined): number {
  if (ns === undefined || ns === null) return 0;
  try {
    const big = typeof ns === 'bigint' ? ns : BigInt(String(ns));
    return Number(big / 1000000n) + Number(big % 1000000n) / 1e6;
  } catch {
    return Number(ns) / 1e6;
  }
}

class ProtoReader {
  private view: DataView;
  private bytes: Uint8Array;
  pos = 0;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get eof(): boolean {
    return this.pos >= this.bytes.length;
  }

  readVarint(): bigint {
    let result = 0n;
    let shift = 0n;
    while (this.pos < this.bytes.length) {
      const byte = BigInt(this.bytes[this.pos++]);
      result |= (byte & 0x7fn) << shift;
      if ((byte & 0x80n) === 0n) break;
      shift += 7n;
    }
    return result;
  }

  readFixed64(): bigint {
    const val = this.view.getBigUint64(this.pos, true);
    this.pos += 8;
    return val;
  }

  readBytes(): Uint8Array {
    const len = Number(this.readVarint());
    const slice = this.bytes.subarray(this.pos, this.pos + len);
    this.pos += len;
    return slice;
  }

  readString(): string {
    return new TextDecoder().decode(this.readBytes());
  }

  skip(wireType: number): void {
    if (wireType === 0) this.readVarint();
    else if (wireType === 1) this.pos += 8;
    else if (wireType === 2) {
      const len = Number(this.readVarint());
      this.pos += len;
    } else if (wireType === 5) this.pos += 4;
    else throw new Error(`Unsupported protobuf wire type: ${wireType}`);
  }
}

function decodeProtoAnyValue(bytes: Uint8Array): string | number | boolean {
  const r = new ProtoReader(bytes);
  while (!r.eof) {
    const tag = Number(r.readVarint());
    const field = tag >>> 3;
    const wire = tag & 7;
    if (field === 1 && wire === 2) return r.readString();
    if (field === 2 && wire === 0) return r.readVarint() !== 0n;
    if (field === 3 && wire === 0) return Number(BigInt.asIntN(64, r.readVarint()));
    if (field === 4 && wire === 1) {
      const v = new DataView(bytes.buffer, bytes.byteOffset + r.pos, 8).getFloat64(0, true);
      r.pos += 8;
      return v;
    }
    if (field === 5 && wire === 2) {
      const ar = new ProtoReader(r.readBytes());
      const items: Array<string | number | boolean> = [];
      while (!ar.eof) {
        const atag = Number(ar.readVarint());
        if ((atag >>> 3) === 1 && (atag & 7) === 2) {
          items.push(decodeProtoAnyValue(ar.readBytes()));
        } else ar.skip(atag & 7);
      }
      return JSON.stringify(items);
    }
    if (field === 7 && wire === 2) return bytesToHex(r.readBytes());
    r.skip(wire);
  }
  return '';
}

function decodeProtoKeyValue(bytes: Uint8Array): [string, string | number | boolean] {
  const r = new ProtoReader(bytes);
  let key = '';
  let val: string | number | boolean = '';
  while (!r.eof) {
    const tag = Number(r.readVarint());
    const field = tag >>> 3;
    const wire = tag & 7;
    if (field === 1 && wire === 2) key = r.readString();
    else if (field === 2 && wire === 2) val = decodeProtoAnyValue(r.readBytes());
    else r.skip(wire);
  }
  return [key, val];
}

function decodeProtoEvent(bytes: Uint8Array): NormalizedSpan['events'][number] {
  const r = new ProtoReader(bytes);
  let timeMs = 0;
  let name = 'event';
  const attributes: Record<string, string | number | boolean> = {};
  while (!r.eof) {
    const tag = Number(r.readVarint());
    const field = tag >>> 3;
    const wire = tag & 7;
    if (field === 1 && wire === 1) timeMs = nsToMs(r.readFixed64());
    else if (field === 2 && wire === 2) name = r.readString();
    else if (field === 3 && wire === 2) {
      const [k, v] = decodeProtoKeyValue(r.readBytes());
      if (k) attributes[k] = v;
    } else r.skip(wire);
  }
  return { name, timeMs, attributes };
}

function decodeProtoSpan(bytes: Uint8Array, serviceName: string): NormalizedSpan {
  const r = new ProtoReader(bytes);
  let traceId = '';
  let spanId = '';
  let parentSpanId = '';
  let name = 'unnamed-span';
  let kind = 'INTERNAL';
  let startTimeMs = 0;
  let endTimeMs = 0;
  let status: 'UNSET' | 'OK' | 'ERROR' = 'UNSET';
  let statusMessage: string | undefined;
  const attributes: Record<string, string | number | boolean> = {};
  const events: NormalizedSpan['events'] = [];

  while (!r.eof) {
    const tag = Number(r.readVarint());
    const field = tag >>> 3;
    const wire = tag & 7;
    if (field === 1 && wire === 2) traceId = normalizeId(bytesToHex(r.readBytes()), 16);
    else if (field === 2 && wire === 2) spanId = normalizeId(bytesToHex(r.readBytes()), 8);
    else if (field === 4 && wire === 2) parentSpanId = normalizeId(bytesToHex(r.readBytes()), 8);
    else if (field === 5 && wire === 2) name = r.readString();
    else if (field === 6 && wire === 0) kind = SPAN_KINDS[Number(r.readVarint())] || 'UNSPECIFIED';
    else if (field === 7 && wire === 1) startTimeMs = nsToMs(r.readFixed64());
    else if (field === 8 && wire === 1) endTimeMs = nsToMs(r.readFixed64());
    else if (field === 9 && wire === 2) {
      const [k, v] = decodeProtoKeyValue(r.readBytes());
      if (k) attributes[k] = v;
    } else if (field === 11 && wire === 2) {
      events.push(decodeProtoEvent(r.readBytes()));
    } else if (field === 15 && wire === 2) {
      const sr = new ProtoReader(r.readBytes());
      while (!sr.eof) {
        const stag = Number(sr.readVarint());
        const sf = stag >>> 3;
        const sw = stag & 7;
        if (sf === 2 && sw === 2) statusMessage = sr.readString();
        else if (sf === 3 && sw === 0) {
          const code = Number(sr.readVarint());
          status = code === 2 ? 'ERROR' : code === 1 ? 'OK' : 'UNSET';
        } else sr.skip(sw);
      }
    } else {
      r.skip(wire);
    }
  }

  return {
    traceId: traceId || 'default-trace',
    spanId,
    parentSpanId,
    name,
    serviceName,
    kind,
    startTimeMs,
    endTimeMs,
    durationMs: Math.max(0, endTimeMs - startTimeMs),
    status,
    statusMessage,
    attributes,
    events,
    depth: 0,
  };
}

function decodeOtlpProtobuf(bytes: Uint8Array): NormalizedSpan[] {
  const spans: NormalizedSpan[] = [];
  const root = new ProtoReader(bytes);

  while (!root.eof) {
    const tag = Number(root.readVarint());
    const field = tag >>> 3;
    const wire = tag & 7;
    if (field === 1 && wire === 2) {
      const rsReader = new ProtoReader(root.readBytes());
      let serviceName = 'unknown-service';
      const scopeSpansBuffers: Uint8Array[] = [];

      while (!rsReader.eof) {
        const rtag = Number(rsReader.readVarint());
        const rf = rtag >>> 3;
        const rw = rtag & 7;
        if (rf === 1 && rw === 2) {
          const resReader = new ProtoReader(rsReader.readBytes());
          while (!resReader.eof) {
            const restag = Number(resReader.readVarint());
            if ((restag >>> 3) === 1 && (restag & 7) === 2) {
              const [k, v] = decodeProtoKeyValue(resReader.readBytes());
              if (k === 'service.name') serviceName = String(v);
            } else {
              resReader.skip(restag & 7);
            }
          }
        } else if (rf === 2 && rw === 2) {
          scopeSpansBuffers.push(rsReader.readBytes());
        } else {
          rsReader.skip(rw);
        }
      }

      for (const ssBuf of scopeSpansBuffers) {
        const ssReader = new ProtoReader(ssBuf);
        while (!ssReader.eof) {
          const sstag = Number(ssReader.readVarint());
          if ((sstag >>> 3) === 2 && (sstag & 7) === 2) {
            spans.push(decodeProtoSpan(ssReader.readBytes(), serviceName));
          } else {
            ssReader.skip(sstag & 7);
          }
        }
      }
    } else {
      root.skip(wire);
    }
  }
  return spans;
}

function extractSpansFromOtlpJsonObj(json: Record<string, unknown>): NormalizedSpan[] {
  const resourceSpans = (json.resourceSpans || (Array.isArray(json) ? json : null)) as
    | Array<Record<string, unknown>>
    | null;
  if (!Array.isArray(resourceSpans)) return [];

  const spans: NormalizedSpan[] = [];
  for (const rs of resourceSpans) {
    const res = rs.resource as
      | { attributes?: Array<{ key: string; value?: Record<string, unknown> }> }
      | undefined;
    const resAttrs = extractAttributes(res?.attributes);
    const serviceName = String(resAttrs['service.name'] || 'unknown-service');
    const scopeSpans = (rs.scopeSpans || []) as Array<Record<string, unknown>>;
    for (const ss of scopeSpans) {
      const rawSpans = (ss.spans || []) as Array<Record<string, unknown>>;
      for (const sp of rawSpans) {
        const startMs = nsToMs(sp.startTimeUnixNano as string);
        const endMs = nsToMs(sp.endTimeUnixNano as string);
        const statusObj = sp.status as { code?: number | string; message?: string } | undefined;
        const rawCode = statusObj?.code;
        const status: NormalizedSpan['status'] =
          rawCode === 2 || rawCode === 'STATUS_CODE_ERROR'
            ? 'ERROR'
            : rawCode === 1 || rawCode === 'STATUS_CODE_OK'
            ? 'OK'
            : 'UNSET';
        spans.push({
          traceId: normalizeId(sp.traceId, 16) || 'default-trace',
          spanId: normalizeId(sp.spanId, 8),
          parentSpanId: normalizeId(sp.parentSpanId, 8),
          name: String(sp.name || 'unnamed-span'),
          serviceName,
          kind:
            typeof sp.kind === 'number'
              ? SPAN_KINDS[sp.kind] || 'UNSPECIFIED'
              : String(sp.kind || 'INTERNAL'),
          startTimeMs: startMs,
          endTimeMs: endMs,
          durationMs: Math.max(0, endMs - startMs),
          status,
          statusMessage: statusObj?.message,
          attributes: extractAttributes(
            sp.attributes as Array<{ key: string; value?: Record<string, unknown> }>
          ),
          events: ((sp.events as Array<Record<string, unknown>>) || []).map((ev) => ({
            name: String(ev.name || 'event'),
            timeMs: nsToMs(ev.timeUnixNano as string),
            attributes: extractAttributes(
              ev.attributes as Array<{ key: string; value?: Record<string, unknown> }>
            ),
          })),
          depth: 0,
        });
      }
    }
  }
  return spans;
}

function buildTraceGroups(
  allSpans: NormalizedSpan[],
  format: ParsedTraceResult['format']
): ParsedTraceResult {
  if (allSpans.length === 0) {
    throw new Error('No spans found in the provided file.');
  }

  const byTrace = new Map<string, NormalizedSpan[]>();
  for (const s of allSpans) {
    const tid = s.traceId || 'default-trace';
    const list = byTrace.get(tid) || [];
    list.push(s);
    byTrace.set(tid, list);
  }

  const traces: TraceGroup[] = [];
  for (const [traceId, spans] of byTrace.entries()) {
    const byId = new Map<string, NormalizedSpan>();
    for (const s of spans) byId.set(s.spanId, s);

    const childrenMap = new Map<string, NormalizedSpan[]>();
    const roots: NormalizedSpan[] = [];
    for (const s of spans) {
      if (s.parentSpanId && s.parentSpanId !== s.spanId && byId.has(s.parentSpanId)) {
        const list = childrenMap.get(s.parentSpanId) || [];
        list.push(s);
        childrenMap.set(s.parentSpanId, list);
      } else {
        roots.push(s);
      }
    }

    const ordered: NormalizedSpan[] = [];
    const visited = new Set<string>();
    const visit = (node: NormalizedSpan, depth: number) => {
      if (visited.has(node.spanId)) return;
      visited.add(node.spanId);
      node.depth = depth;
      ordered.push(node);
      const kids = (childrenMap.get(node.spanId) || []).sort(
        (a, b) => a.startTimeMs - b.startTimeMs
      );
      for (const k of kids) visit(k, depth + 1);
    };
    roots.sort((a, b) => a.startTimeMs - b.startTimeMs).forEach((r) => visit(r, 0));

    const minStartMs = Math.min(...ordered.map((s) => s.startTimeMs));
    const maxEndMs = Math.max(...ordered.map((s) => s.endTimeMs));
    const services = Array.from(new Set(ordered.map((s) => s.serviceName)));
    const errorCount = ordered.filter((s) => s.status === 'ERROR').length;

    traces.push({
      traceId,
      rootName: ordered[0]?.name || 'unnamed-trace',
      spans: ordered,
      minStartMs,
      maxEndMs,
      totalDurationMs: Math.max(0.01, maxEndMs - minStartMs),
      services,
      errorCount,
    });
  }

  traces.sort((a, b) => b.errorCount - a.errorCount || b.totalDurationMs - a.totalDurationMs);

  return {
    format,
    traces,
    totalSpans: allSpans.length,
  };
}

export async function parseTraceInput(input: Uint8Array | string): Promise<ParsedTraceResult> {
  let bytes: Uint8Array;
  if (typeof input === 'string') {
    bytes = new TextEncoder().encode(input);
  } else {
    bytes = input;
  }

  // Auto-decompress Gzip (magic bytes 0x1f 0x8b)
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const ds = new DecompressionStream('gzip');
    const writer = ds.writable.getWriter();
    writer.write(bytes as BufferSource);
    writer.close();
    const buf = await new Response(ds.readable).arrayBuffer();
    bytes = new Uint8Array(buf);
  }

  const text = new TextDecoder().decode(bytes).trim();
  if (text.startsWith('{') || text.startsWith('[')) {
    try {
      const json = JSON.parse(text);

      // 1. Standard OTLP JSON
      const otlpSpans = extractSpansFromOtlpJsonObj(json);
      if (otlpSpans.length > 0) {
        return buildTraceGroups(otlpSpans, 'OTLP JSON');
      }

      // 2. Jaeger JSON
      if (Array.isArray(json.data) && json.data[0]?.spans) {
        const allSpans: NormalizedSpan[] = [];
        for (const trace of json.data) {
          const processes = trace.processes || {};
          for (const sp of trace.spans || []) {
            const startMs = Number(sp.startTime || 0) / 1000;
            const durationMs = Number(sp.duration || 0) / 1000;
            const proc = processes[String(sp.processID || '')] || {};
            const refs = (sp.references as Array<{ refType: string; spanID: string }>) || [];
            const parentRef = refs.find((r) => r.refType === 'CHILD_OF');
            const attrs: Record<string, string | number | boolean> = {};
            for (const tag of (sp.tags as Array<{ key: string; value: string | number | boolean }>) ||
              []) {
              attrs[tag.key] = tag.value;
            }
            allSpans.push({
              traceId: String(sp.traceID || trace.traceID || 'jaeger-trace'),
              spanId: String(sp.spanID || ''),
              parentSpanId: parentRef?.spanID || '',
              name: String(sp.operationName || 'unnamed'),
              serviceName: String(proc.serviceName || 'unknown-service'),
              kind: 'INTERNAL',
              startTimeMs: startMs,
              endTimeMs: startMs + durationMs,
              durationMs,
              status: attrs.error === true ? 'ERROR' : 'OK',
              attributes: attrs,
              events: [],
              depth: 0,
            });
          }
        }
        return buildTraceGroups(allSpans, 'Jaeger JSON');
      }
    } catch {
      // 3. NDJSON (OpenTelemetry Collector fileexporter format)
      const lines = text.split(/\r?\n/).filter((l) => l.trim().startsWith('{'));
      if (lines.length > 1) {
        const ndSpans: NormalizedSpan[] = [];
        for (const line of lines) {
          try {
            const obj = JSON.parse(line);
            ndSpans.push(...extractSpansFromOtlpJsonObj(obj));
          } catch {
            // skip malformed lines
          }
        }
        if (ndSpans.length > 0) {
          return buildTraceGroups(ndSpans, 'OTLP NDJSON');
        }
      }
    }
  }

  // 4. Native OTLP Binary Protobuf (.pb)
  const pbSpans = decodeOtlpProtobuf(bytes);
  return buildTraceGroups(pbSpans, 'OTLP Protobuf (.pb)');
}
