# otlpview CLI

Open local OpenTelemetry trace files (`.pb`, `.json`, `.ndjson`, `.gz`, or Jaeger JSON) directly in [OTLP Trace Viewer](https://otlpview.pages.dev/) from your terminal.

```bash
npx otlpview ./traces.json
npx otlpview ./export.pb
```

## Publishing to npm

```bash
cd cli
npm login
npm publish --access public
```
