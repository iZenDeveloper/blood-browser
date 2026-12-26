#!/usr/bin/env node
import fs from 'node:fs';

const [cmd, ...rest] = process.argv.slice(2);
const usage = `blood-lite: task spaces for agents on Blood Browser
  blood-lite nodejs [-e CODE | FILE]   Run a script (standard input by default)
  blood-lite skill                     The guide for agents
  blood-lite mcp                       MCP server on stdin and stdout
  blood-lite status | stop             The background browser
  blood-lite doctor                    What would run here`;

async function run(code) {
  const { runScript } = await import('../lib/run.mjs');
  process.exitCode = await runScript(code);
}
try {
  if (cmd === 'nodejs') await run(rest[0] === '-e' ? rest[1] : rest[0] ? fs.readFileSync(rest[0], 'utf8') : fs.readFileSync(0, 'utf8'));
  else if (cmd === 'skill') process.stdout.write(fs.readFileSync(new URL('../SKILL.md', import.meta.url)));
  else if (cmd === 'daemon') await (await import('../lib/daemon.mjs')).main();
  else if (cmd === 'mcp') await (await import('../lib/mcp.mjs')).main();
  else if (cmd === 'status' || cmd === 'stop') {
    const c = await (await import('../lib/client.mjs')).connect({ start: false });
    if (!c) console.log('not running');
    else if (cmd === 'stop') { await c.call('stop'); await new Promise((r) => c.socket.on('close', r)); console.log('stopped'); }
    else { const v = await c.call('version'); console.log(`${v.browser.product} (${v.kind}), pid ${v.pid}`); for (const s of await c.call('list')) console.log(`${s.id} ${JSON.stringify(s.name)} ${s.ownership}: ${s.pages.map((p) => `${p.label} ${p.url}`).join(', ')}`); c.close(); }
  } else if (cmd === 'doctor') {
    const { config, HOME } = await import('../lib/paths.mjs'), { findNative } = await import('../lib/launch.mjs'), { tailscale } = await import('../lib/viewer.mjs'), c = config();
    console.log(`home       ${HOME}\nbrowser    ${findNative(c) || `Docker, ${c.image}`}\nhand-off   http://${c.viewHost === 'tailscale' ? tailscale() || '(no Tailscale address)' : c.viewHost}:${c.viewPort}\ntailscale  ${tailscale() || 'not found'}`);
  } else { console.log(usage); process.exitCode = cmd && !/^(-h|--help|help)$/.test(cmd) ? 2 : 0; }
} catch (e) { console.error(e.message); process.exitCode = 1; }
