# OTLP Trace Viewer

**Live Web App (100% Client-Side, Zero Upload):** [https://otlpview.pages.dev](https://otlpview.pages.dev/)

A zero-backend, offline-capable **OpenTelemetry (OTLP) trace visualizer** running entirely inside your browser. Drop binary `.pb` Protobuf captures, OpenTelemetry Collector `fileexporter` NDJSON dumps, `.gz` archives, or Jaeger JSON exports to inspect multi-trace span waterfalls and exception stacktraces without spinning up Docker, Jaeger, or Grafana.

## Features

- **Native Binary OTLP Protobuf (`.pb` / `.bin`) Wire Decoder** — Decodes `ExportTraceServiceRequest` / `TracesData` spans, nanosecond timestamps, resource attributes, status codes, and Span Events directly in TypeScript without `protoc` or `.proto` schemas ([Online Protobuf Decoder](https://otlpview.pages.dev/otlp-protobuf-decoder/)).
- **OpenTelemetry Collector `fileexporter` NDJSON Support** — Merges multi-line JSONL / NDJSON trace dumps across batches and groups by `traceId`, prioritizing failing and high-latency traces ([Collector NDJSON Viewer](https://otlpview.pages.dev/opentelemetry-fileexporter-viewer/)).
- **Native Gzip (`.gz`) & Jaeger JSON Support** — Decompresses `.json.gz` / `.pb.gz` archives locally via Web `DecompressionStream` and normalizes Base64 / hex `traceId`s ([Gzip Trace Viewer](https://otlpview.pages.dev/gzip-otlp-trace-viewer/)).
- **1-Click Markdown Export for GitHub & Slack** — Copy bottleneck tables and `exception.stacktrace` digests ready to paste into GitHub Issues or incident channels.
- **100% Private & Air-Gap Friendly** — Zero backend servers, zero telemetry uploads.

## Local Development

```bash
npm install
npm run dev
```

## License

MIT
