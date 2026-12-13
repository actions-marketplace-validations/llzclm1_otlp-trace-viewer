import React, { useState, useMemo, useEffect } from 'react';
import {
  Activity,
  Upload,
  ShieldCheck,
  AlertCircle,
  Search,
  Sparkles,
  X,
  FileCode2,
  Layers,
  Copy,
  Check,
} from 'lucide-react';
import { parseTraceInput, ParsedTraceResult, NormalizedSpan } from './lib/otlpParser';
import { SAMPLE_OTLP_JSON } from './lib/sampleTrace';
import { OTLP_SEO_PAGES, getCurrentOtlpSeoPage } from './lib/seoPages';
import { trackEvent } from './lib/analytics';

const SERVICE_COLORS = [
  'bg-sky-500',
  'bg-emerald-500',
  'bg-violet-500',
  'bg-amber-500',
  'bg-pink-500',
  'bg-cyan-500',
];

export default function App() {
  const seoPage = useMemo(() => getCurrentOtlpSeoPage(), []);
  const [parsedResult, setParsedResult] = useState<ParsedTraceResult | null>(null);
  const [activeTraceIdx, setActiveTraceIdx] = useState(0);
  const [selectedSpan, setSelectedSpan] = useState<NormalizedSpan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [onlyErrors, setOnlyErrors] = useState(false);
  const [pasteMode, setPasteMode] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [copiedMd, setCopiedMd] = useState(false);

  // Support #json=<urlencoded_trace> from the Chrome right-click extension (hash stays 100% browser-local)
  useEffect(() => {
    trackEvent('pageview');
    const hash = window.location.hash;
    if (hash.startsWith('#json=')) {
      try {
        const raw = decodeURIComponent(hash.slice(6));
        if (raw.trim()) {
          parseTraceInput(raw)
            .then((parsed) => {
              setParsedResult(parsed);
              setActiveTraceIdx(0);
              const first = parsed.traces[0];
              setSelectedSpan(
                first?.spans.find((s) => s.events.length > 0) ||
                  first?.spans.find((s) => s.status === 'ERROR') ||
                  first?.spans[0] ||
                  null
              );
            })
            .catch((e) => {
              setPasteMode(true);
              setPasteText(raw);
              setError(e instanceof Error ? e.message : 'Could not parse selected JSON snippet.');
            });
        }
      } catch {
        // ignore malformed URI component
      }
    }
  }, []);

  const trace = parsedResult?.traces[activeTraceIdx] || null;

  const serviceColorMap = useMemo(() => {
    const map = new Map<string, string>();
    trace?.services.forEach((svc, idx) => {
      map.set(svc, SERVICE_COLORS[idx % SERVICE_COLORS.length]);
    });
    return map;
  }, [trace]);

  const filteredSpans = useMemo(() => {
    if (!trace) return [];
    return trace.spans.filter((s) => {
      if (onlyErrors && s.status !== 'ERROR') return false;
      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return (
        s.name.toLowerCase().includes(q) ||
        s.serviceName.toLowerCase().includes(q) ||
        s.spanId.toLowerCase().includes(q)
      );
    });
  }, [trace, query, onlyErrors]);

  const loadParsed = (parsed: ParsedTraceResult) => {
    trackEvent('parse_trace');
    setParsedResult(parsed);
    setActiveTraceIdx(0);
    const firstTrace = parsed.traces[0];
    setSelectedSpan(
      firstTrace?.spans.find((s) => s.events.length > 0) ||
        firstTrace?.spans.find((s) => s.status === 'ERROR') ||
        firstTrace?.spans[0] ||
        null
    );
  };

  const handleFile = async (file: File) => {
    setError(null);
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      loadParsed(await parseTraceInput(buf));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to parse trace file.');
    }
  };

  const handleLoadSample = async () => {
    setError(null);
    loadParsed(await parseTraceInput(SAMPLE_OTLP_JSON));
  };

  const handlePasteSubmit = async () => {
    setError(null);
    try {
      loadParsed(await parseTraceInput(pasteText));
      setPasteMode(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Invalid OTLP / NDJSON / Jaeger JSON.');
    }
  };

  const handleCopyMarkdown = async () => {
    if (!trace || !parsedResult) return;
    const topSpans = [...trace.spans]
      .sort((a, b) => (b.status === 'ERROR' ? 1 : 0) - (a.status === 'ERROR' ? 1 : 0) || b.durationMs - a.durationMs)
      .slice(0, 6);

    const lines: string[] = [
      `### OpenTelemetry Trace Summary: \`${trace.rootName}\``,
      `- **Trace ID:** \`${trace.traceId}\` (${parsedResult.format})`,
      `- **Total Duration:** ${trace.totalDurationMs.toFixed(2)} ms | **Spans:** ${trace.spans.length} | **Services:** ${trace.services.length} | **Errors:** ${trace.errorCount}`,
      '',
      '| Service | Operation | Duration | Status |',
      '| :--- | :--- | ---: | :--- |',
      ...topSpans.map(
        (s) =>
          `| \`${s.serviceName}\` | \`${s.name}\` | ${s.durationMs.toFixed(2)} ms | ${
            s.status === 'ERROR' ? `ERROR${s.statusMessage ? ` (${s.statusMessage})` : ''}` : s.status
          } |`
      ),
    ];

    const spanWithStack = trace.spans.find((s) =>
      s.events.some((ev) => Object.keys(ev.attributes).some((k) => k.includes('stacktrace')))
    );
    if (spanWithStack) {
      for (const ev of spanWithStack.events) {
        const st = ev.attributes['exception.stacktrace'];
        if (st) {
          lines.push('', `**Exception in \`${spanWithStack.serviceName}\` (\`${spanWithStack.name}\`):**`, '```text', String(st), '```');
          break;
        }
      }
    }

    lines.push('', '_Visualized locally via [OTLP Trace Viewer](https://otlpview.pages.dev/)_');
    await navigator.clipboard.writeText(lines.join('\n'));
    trackEvent('copy_markdown');
    setCopiedMd(true);
    setTimeout(() => setCopiedMd(false), 2200);
  };

  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-slate-800 bg-slate-950/90 sticky top-0 z-20 backdrop-blur">
        <div className="max-w-7xl mx-auto px-4 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <a href="/" className="flex items-center gap-2.5 hover:opacity-90">
              <Activity className="w-5 h-5 text-sky-400" />
              <span className="font-semibold tracking-tight text-slate-100">OTLP Trace Viewer</span>
            </a>
            <span className="hidden sm:inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              <ShieldCheck className="w-3.5 h-3.5" /> 100% Client-Side • Zero Upload
            </span>
          </div>
          <div className="flex items-center gap-2">
            {trace && (
              <button
                onClick={handleCopyMarkdown}
                className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-md bg-sky-600 hover:bg-sky-500 text-white font-medium transition"
                title="Copy trace summary & stacktrace as Markdown for GitHub Issues or Slack"
              >
                {copiedMd ? (
                  <>
                    <Check className="w-3.5 h-3.5" /> Copied Markdown!
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" /> Copy for GitHub / Slack
                  </>
                )}
              </button>
            )}
            <button
              onClick={handleLoadSample}
              className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 transition"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-400" /> Load Sample
            </button>
            {parsedResult && (
              <button
                onClick={() => {
                  setParsedResult(null);
                  setSelectedSpan(null);
                }}
                className="text-xs px-3 py-1.5 rounded-md border border-slate-700 hover:bg-slate-800 text-slate-300"
              >
                New File
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 py-6">
        {error && (
          <div className="mb-4 p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-sm flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {!parsedResult || !trace ? (
          <div className="max-w-3xl mx-auto mt-6">
            <div className="text-center mb-6">
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                {seoPage.h1}
              </h1>
              <p className="mt-2 text-slate-400 text-sm">{seoPage.subtitle}</p>
            </div>

            <label
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files[0];
                if (f) handleFile(f);
              }}
              className="block border-2 border-dashed border-slate-700 hover:border-sky-500/70 rounded-xl p-10 text-center cursor-pointer bg-slate-900/50 transition"
            >
              <Upload className="w-10 h-10 text-sky-400 mx-auto mb-3" />
              <div className="text-slate-200 font-medium">
                Drop your OTLP Protobuf (.pb), JSON, NDJSON, or Gzip file here
              </div>
              <div className="text-xs text-slate-500 mt-1">
                Processed locally in your browser. Your logs never leave your machine.
              </div>
              <input
                type="file"
                className="hidden"
                accept=".json,.ndjson,.jsonl,.pb,.bin,.gz,.txt"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFile(f);
                }}
              />
            </label>

            <div className="mt-4 flex justify-center gap-3">
              <button
                onClick={() => setPasteMode(!pasteMode)}
                className="inline-flex items-center gap-1.5 text-xs px-3 py-2 rounded-md bg-slate-900 border border-slate-700 hover:bg-slate-800 text-slate-300"
              >
                <FileCode2 className="w-3.5 h-3.5" /> Paste Raw JSON / NDJSON
              </button>
              <button
                onClick={handleLoadSample}
                className="inline-flex items-center gap-1.5 text-xs px-3 py-2 rounded-md bg-sky-600 hover:bg-sky-500 text-white font-medium"
              >
                <Sparkles className="w-3.5 h-3.5" /> Try Sample Multi-Trace
              </button>
            </div>

            {pasteMode && (
              <div className="mt-4 space-y-2">
                <textarea
                  rows={8}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder="Paste OTLP JSON, Collector NDJSON, or Jaeger JSON..."
                  className="w-full rounded-lg bg-slate-900 border border-slate-700 p-3 text-xs font-mono text-slate-200 focus:outline-none focus:border-sky-500"
                />
                <button
                  onClick={handlePasteSubmit}
                  className="px-4 py-2 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium"
                >
                  Visualize Trace
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {parsedResult.traces.length > 1 && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                <span className="inline-flex items-center gap-1 text-xs text-slate-400 shrink-0">
                  <Layers className="w-3.5 h-3.5" /> Traces ({parsedResult.traces.length}):
                </span>
                {parsedResult.traces.map((t, idx) => (
                  <button
                    key={t.traceId}
                    onClick={() => {
                      setActiveTraceIdx(idx);
                      setSelectedSpan(t.spans[0] || null);
                    }}
                    className={`shrink-0 text-xs px-3 py-1.5 rounded-lg border transition flex items-center gap-2 ${
                      idx === activeTraceIdx
                        ? 'bg-sky-500/15 border-sky-500 text-sky-300'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <span className="font-mono">{t.traceId.slice(0, 8)}</span>
                    <span className="truncate max-w-[160px]">{t.rootName}</span>
                    <span className="text-[11px] opacity-75">{t.totalDurationMs.toFixed(0)}ms</span>
                    {t.errorCount > 0 && (
                      <span className="px-1.5 py-0.2 rounded bg-red-500/20 text-red-400 text-[10px]">
                        {t.errorCount} err
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div className="p-3 rounded-lg bg-slate-900 border border-slate-800">
                <div className="text-xs text-slate-400">Detected Format</div>
                <div className="text-sm font-semibold text-sky-400 mt-0.5">
                  {parsedResult.format}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-900 border border-slate-800">
                <div className="text-xs text-slate-400">Trace Duration</div>
                <div className="text-sm font-semibold text-white mt-0.5">
                  {trace.totalDurationMs.toFixed(2)} ms
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-900 border border-slate-800">
                <div className="text-xs text-slate-400">Spans</div>
                <div className="text-sm font-semibold text-white mt-0.5">{trace.spans.length}</div>
              </div>
              <div className="p-3 rounded-lg bg-slate-900 border border-slate-800">
                <div className="text-xs text-slate-400">Services</div>
                <div className="text-sm font-semibold text-white mt-0.5">
                  {trace.services.length}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-900 border border-slate-800">
                <div className="text-xs text-slate-400">Errors</div>
                <div
                  className={`text-sm font-semibold mt-0.5 ${
                    trace.errorCount > 0 ? 'text-red-400' : 'text-emerald-400'
                  }`}
                >
                  {trace.errorCount}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter by span name, service, or spanId..."
                  className="w-full pl-9 pr-3 py-2 text-xs rounded-lg bg-slate-900 border border-slate-800 text-slate-200 focus:outline-none focus:border-sky-500"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyErrors}
                  onChange={(e) => setOnlyErrors(e.target.checked)}
                  className="rounded border-slate-700 bg-slate-900"
                />
                Errors only ({trace.errorCount})
              </label>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="lg:col-span-2 rounded-xl border border-slate-800 bg-slate-900/60 overflow-hidden">
                <div className="grid grid-cols-12 text-[11px] font-medium text-slate-400 border-b border-slate-800 px-3 py-2 bg-slate-900">
                  <div className="col-span-5">Service &amp; Operation</div>
                  <div className="col-span-7 flex justify-between">
                    <span>0 ms</span>
                    <span>{(trace.totalDurationMs / 2).toFixed(1)} ms</span>
                    <span>{trace.totalDurationMs.toFixed(1)} ms</span>
                  </div>
                </div>
                <div className="divide-y divide-slate-800/60 max-h-[540px] overflow-y-auto">
                  {filteredSpans.length === 0 ? (
                    <div className="py-12 text-center text-xs text-slate-400 space-y-2">
                      <div>No spans match the current filter in this trace.</div>
                      <button
                        onClick={() => {
                          setOnlyErrors(false);
                          setQuery('');
                        }}
                        className="px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 text-sky-400"
                      >
                        Reset filters
                      </button>
                    </div>
                  ) : (
                    filteredSpans.map((span) => {
                      const leftPct =
                        ((span.startTimeMs - trace.minStartMs) / trace.totalDurationMs) * 100;
                      const widthPct = Math.max(
                        1.2,
                        (span.durationMs / trace.totalDurationMs) * 100
                      );
                      const isSelected = selectedSpan?.spanId === span.spanId;
                      const barColor =
                        span.status === 'ERROR'
                          ? 'bg-red-500'
                          : serviceColorMap.get(span.serviceName) || 'bg-sky-500';

                      return (
                        <div
                          key={span.spanId}
                          onClick={() => setSelectedSpan(span)}
                          className={`grid grid-cols-12 items-center px-3 py-2 text-xs cursor-pointer transition ${
                            isSelected ? 'bg-sky-500/15' : 'hover:bg-slate-800/50'
                          }`}
                        >
                          <div
                            className="col-span-5 pr-2 truncate flex items-center gap-1.5"
                            style={{ paddingLeft: `${span.depth * 14}px` }}
                          >
                            <span className={`w-2 h-2 rounded-full shrink-0 ${barColor}`} />
                            <span className="text-slate-400 shrink-0">{span.serviceName}</span>
                            <span className="text-slate-200 font-medium truncate">{span.name}</span>
                          </div>
                          <div className="col-span-7 relative h-5 flex items-center">
                            <div
                              className={`h-3.5 rounded ${barColor} opacity-90`}
                              style={{
                                marginLeft: `${Math.min(98, Math.max(0, leftPct))}%`,
                                width: `${Math.min(100 - leftPct, widthPct)}%`,
                              }}
                            />
                            <span className="ml-2 text-[11px] text-slate-400 shrink-0">
                              {span.durationMs.toFixed(1)}ms
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 h-fit max-h-[600px] overflow-y-auto">
                {selectedSpan ? (
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs text-sky-400 font-medium">
                          {selectedSpan.serviceName} • {selectedSpan.kind}
                        </div>
                        <div className="text-sm font-semibold text-white mt-0.5 break-all">
                          {selectedSpan.name}
                        </div>
                      </div>
                      <button
                        onClick={() => setSelectedSpan(null)}
                        className="text-slate-500 hover:text-slate-300"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    {selectedSpan.status === 'ERROR' && (
                      <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-300">
                        <strong>ERROR:</strong>{' '}
                        {selectedSpan.statusMessage || 'Span marked as error'}
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="p-2 rounded bg-slate-950/70">
                        <div className="text-slate-500">Duration</div>
                        <div className="font-mono text-slate-200">
                          {selectedSpan.durationMs.toFixed(2)} ms
                        </div>
                      </div>
                      <div className="p-2 rounded bg-slate-950/70">
                        <div className="text-slate-500">Span ID</div>
                        <div className="font-mono text-slate-200 truncate">
                          {selectedSpan.spanId}
                        </div>
                      </div>
                    </div>

                    <div>
                      <div className="text-xs font-medium text-slate-400 mb-1.5">Attributes</div>
                      <div className="rounded-lg bg-slate-950/70 border border-slate-800 divide-y divide-slate-800/70 text-xs">
                        {Object.keys(selectedSpan.attributes).length === 0 ? (
                          <div className="p-2.5 text-slate-500">No attributes</div>
                        ) : (
                          Object.entries(selectedSpan.attributes).map(([k, v]) => (
                            <div key={k} className="p-2 flex justify-between gap-2">
                              <span className="font-mono text-slate-400">{k}</span>
                              <span className="font-mono text-slate-200 text-right break-all">
                                {String(v)}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>

                    {selectedSpan.events.length > 0 && (
                      <div>
                        <div className="text-xs font-medium text-amber-400 mb-1.5">
                          Events &amp; Stacktraces ({selectedSpan.events.length})
                        </div>
                        <div className="space-y-2">
                          {selectedSpan.events.map((ev, idx) => (
                            <div
                              key={idx}
                              className="p-2.5 rounded-lg bg-slate-950/80 border border-amber-500/20 text-xs space-y-1.5"
                            >
                              <div className="font-semibold text-amber-300">{ev.name}</div>
                              {Object.entries(ev.attributes).map(([k, v]) =>
                                k.includes('stacktrace') ? (
                                  <pre
                                    key={k}
                                    className="p-2 rounded bg-black/50 text-[11px] font-mono text-red-300 overflow-x-auto whitespace-pre-wrap"
                                  >
                                    {String(v)}
                                  </pre>
                                ) : (
                                  <div key={k} className="flex justify-between gap-2">
                                    <span className="font-mono text-slate-400">{k}</span>
                                    <span className="font-mono text-slate-200 text-right break-all">
                                      {String(v)}
                                    </span>
                                  </div>
                                )
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-xs text-slate-500 py-8 text-center">
                    Click any span in the waterfall to inspect its attributes and events.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Dynamic SEO Guide & FAQ Section */}
        <section className="mt-16 pt-8 border-t border-slate-800/80 max-w-4xl mx-auto text-sm text-slate-400 space-y-6">
          <h2 className="text-lg font-semibold text-slate-200">{seoPage.guideHeading}</h2>
          <div className="grid sm:grid-cols-2 gap-6">
            {seoPage.sections.map((sec, idx) => (
              <div key={idx}>
                <h3 className="font-medium text-slate-200 mb-1">{sec.heading}</h3>
                <p className="text-xs leading-relaxed">{sec.body}</p>
              </div>
            ))}
          </div>

          {seoPage.faqs.length > 0 && (
            <div className="pt-4 space-y-3">
              <h3 className="text-sm font-semibold text-slate-200">Frequently Asked Questions</h3>
              <div className="space-y-2.5">
                {seoPage.faqs.map((faq, idx) => (
                  <div
                    key={idx}
                    className="p-3.5 rounded-lg bg-slate-900/60 border border-slate-800/80"
                  >
                    <div className="text-xs font-semibold text-slate-200">{faq.q}</div>
                    <p className="text-xs text-slate-400 mt-1 leading-relaxed">{faq.a}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Internal SEO Link Matrix */}
          <nav
            aria-label="OpenTelemetry Format Decoders & Guides"
            className="pt-6 border-t border-slate-800/70"
          >
            <div className="text-xs font-semibold text-slate-300 mb-2.5">
              OpenTelemetry Format Viewers &amp; Guides
            </div>
            <div className="flex flex-wrap gap-2">
              {OTLP_SEO_PAGES.map((p) => {
                const href = p.slug ? `/${p.slug}/` : '/';
                const active = p.slug === seoPage.slug;
                return (
                  <a
                    key={p.slug || 'home'}
                    href={href}
                    className={`text-xs px-2.5 py-1 rounded-md border transition ${
                      active
                        ? 'bg-sky-500/15 border-sky-500/40 text-sky-300'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                    }`}
                  >
                    {p.navLabel}
                  </a>
                );
              })}
            </div>
          </nav>
        </section>
      </main>
    </div>
  );
}
