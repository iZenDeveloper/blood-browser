// MCP over stdio. Each run is a process of its own, so a runaway script can be stopped.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/blood-lite.mjs', import.meta.url));
const text = (t, isError) => ({ content: [{ type: 'text', text: t || '(no output)' }], ...(isError && { isError }) });
const TOOLS = [
  { name: 'lite_guide', description: 'The guide to blood-lite. Call once before the first lite_run and follow it.', inputSchema: { type: 'object', properties: {} } },
  { name: 'lite_run', description: 'Run a JavaScript browser script in Blood Browser with the task space and Page API of the guide. Returns what it printed.', inputSchema: { type: 'object', properties: { code: { type: 'string', description: 'Script body; top-level await works' }, timeout_ms: { type: 'integer', description: 'Default 120000, at most 600000' } }, required: ['code'] } },
  { name: 'lite_read_image', description: 'Show a PNG or JPEG file, such as one from page.screenshot().', inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] } },
];
const run = (code, ms) => new Promise((done) => {
  const p = spawn(process.execPath, [BIN, 'nodejs'], { stdio: ['pipe', 'pipe', 'pipe'] }); let out = '', late = false;
  const add = (d) => { if (out.length < 200000) out += d; };
  p.stdout.setEncoding('utf8').on('data', add); p.stderr.setEncoding('utf8').on('data', add);
  const t = setTimeout(() => { late = true; p.kill('SIGKILL'); }, ms);
  p.on('close', (c) => { clearTimeout(t); done(text(late ? `${out}\nStopped after ${ms} ms. The task space is still there.` : out, late || c !== 0)); });
  p.stdin.on('error', () => {}); p.stdin.end(code);
});
async function tool(name, a = {}) {
  if (name === 'lite_guide') return text(fs.readFileSync(new URL('../SKILL.md', import.meta.url), 'utf8'));
  if (name === 'lite_run') return run(String(a.code), Math.min(Math.max(Number(a.timeout_ms) || 120000, 1000), 600000));
  if (name === 'lite_read_image') {
    const b = fs.readFileSync(String(a.path)), mimeType = b[0] === 0x89 ? 'image/png' : b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : null;
    return mimeType ? { content: [{ type: 'image', data: b.toString('base64'), mimeType }] } : text('Not a PNG or JPEG', true);
  }
  throw Object.assign(new Error(`Unknown tool ${name}`), { rpc: -32602 });
}
export async function main() {
  const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
  createInterface({ input: process.stdin }).on('line', async (line) => {
    let m; try { m = JSON.parse(line); } catch { return send({ id: null, error: { code: -32700, message: 'Parse error' } }); }
    if (m.id === undefined) return;
    try {
      const result = m.method === 'initialize' ? { protocolVersion: m.params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'blood-lite', version: '0.1.0' } }
        : m.method === 'ping' ? {} : m.method === 'tools/list' ? { tools: TOOLS }
          : m.method === 'tools/call' ? await tool(m.params.name, m.params.arguments).catch((e) => { if (e.rpc) throw e; return text(e.message, true); })
            : (() => { throw Object.assign(new Error(`Unknown method ${m.method}`), { rpc: -32601 }); })();
      send({ id: m.id, result });
    } catch (e) { send({ id: m.id, error: { code: e.rpc || -32603, message: e.message } }); }
  });
}
