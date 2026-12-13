#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { execFile } from 'node:child_process';

const args = process.argv.slice(2);
if (args.length === 0 || args.includes('-h') || args.includes('--help')) {
  console.log(`Usage: npx otlpview <trace-file.{pb,json,ndjson,gz}>

Examples:
  npx otlpview ./traces.json
  npx otlpview ./export.pb
  npx otlpview ./collector-dump.ndjson.gz

Web UI: https://otlpview.pages.dev/`);
  process.exit(0);
}

const filePath = path.resolve(process.cwd(), args[0]);
if (!fs.existsSync(filePath)) {
  console.error(`Error: File not found: ${filePath}`);
  process.exit(1);
}

const fileBytes = fs.readFileSync(filePath);
const baseName = path.basename(filePath);

function openBrowser(url) {
  const plat = process.platform;
  if (plat === 'darwin') execFile('open', [url]);
  else if (plat === 'win32') execFile('cmd', ['/c', 'start', '', url]);
  else execFile('xdg-open', [url]);
}

// If small plain-text JSON/NDJSON (<15KB), open otlpview.pages.dev directly via #json= hash (instant, no local server needed)
const lower = baseName.toLowerCase();
if (
  (lower.endsWith('.json') || lower.endsWith('.ndjson') || lower.endsWith('.jsonl')) &&
  fileBytes.length <= 15000
) {
  const url = `https://otlpview.pages.dev/#json=${encodeURIComponent(fileBytes.toString('utf8'))}`;
  console.log(`Opening ${baseName} in OTLP Trace Viewer...`);
  openBrowser(url);
  process.exit(0);
}

// For binary .pb, .gz, or large files: host a local loopback handoff page that posts bytes to otlpview or renders instructions
const b64 = fileBytes.toString('base64');
const html = `<!doctype html>
<html><head><meta charset="utf-8"><title>Loading ${baseName} — OTLP Trace Viewer</title>
<style>body{font-family:system-ui,sans-serif;background:#020617;color:#e2e8f0;display:flex;align-items:center;justify-content:center;height:100vh;margin:0}
.box{background:#0f172a;border:1px solid #1e293b;border-radius:14px;padding:28px 32px;max-width:480px;text-align:center}
button{background:#0284c7;color:#fff;border:0;border-radius:8px;padding:10px 18px;font-size:14px;font-weight:600;cursor:pointer;margin-top:14px}
code{color:#38bdf8}</style></head>
<body><div class="box">
  <h2 style="margin-top:0">Ready: <code>${baseName}</code> (${(fileBytes.length / 1024).toFixed(1)} KB)</h2>
  <p style="font-size:13px;color:#94a3b8">Click below to download/copy and open <a href="https://otlpview.pages.dev/" style="color:#38bdf8">otlpview.pages.dev</a> locally.</p>
  <button id="go">Open OTLP Trace Viewer</button>
  <script>
    const b64 = ${JSON.stringify(b64)};
    document.getElementById('go').onclick = () => {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: 'application/octet-stream' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = ${JSON.stringify(baseName)};
      a.click();
      window.open('https://otlpview.pages.dev/', '_blank');
    };
  </script>
</div></body></html>`;

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
  setTimeout(() => server.close(), 15000);
});

server.listen(0, '127.0.0.1', () => {
  const port = server.address().port;
  const localUrl = `http://127.0.0.1:${port}/`;
  console.log(`Handoff page ready for ${baseName} at ${localUrl}`);
  openBrowser(localUrl);
});
