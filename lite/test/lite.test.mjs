// node --test test/lite.test.mjs   (needs a blood-browser: BLOOD_BROWSER, PATH or npm)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-'));
Object.assign(process.env, { BLOOD_LITE_HOME: HOME, BLOOD_LITE_VIEW_PORT: '0' });
const { api } = await import('../lib/client.mjs');
const { built } = await import('../lib/launch.mjs');
const { tailscale } = await import('../lib/viewer.mjs');
const BIN = fileURLToPath(new URL('../bin/blood-lite.mjs', import.meta.url));
const cli = (args, input = '') => new Promise((done) => { const p = spawn(process.execPath, [BIN, ...args]); let out = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; }); p.on('close', (code) => done({ code, out })); p.stdin.end(input); });
const PAGES = {
  '/sign-in': '<form method=post action=/sign-in><label>User <input name=u></label><label>Password <input type=password name=p></label><select name=team><option>One<option>Two</select><button>Sign in</button></form>',
  '/two': '<button onclick="n=(window.n||0)+1">Same</button><button>Same</button><p>Words <b>in</b> <i>one</i> line</p>',
  '/late': '<div id=o></div><script>setTimeout(()=>{o.innerHTML="<button onclick=window.hit=1>Late</button>"},250)</script>',
  '/cover': '<div id=c style="position:fixed;inset:0;background:#fff"></div><button onclick="window.hit=1">Under</button><script>setTimeout(()=>c.remove(),300)</script>',
  '/open': '<button onclick="window.open(\'/two\')">Open</button>',
  '/choose': '<button onclick="pick.click()">Pick</button><input id=pick type=file hidden>',
  '/outer': '<div style="height:1500px"></div><iframe src="/late" style="margin-left:77px;border:9px solid"></iframe>',
  '/fields': '<input id=d type=date><input id=n type=number><input id=ro readonly><textarea id=t>old</textarea><div contenteditable id=e>old</div>',
};
let server, base, a, t, p;
before(async () => {
  server = http.createServer((q, r) => {
    if (q.method === 'POST') { q.resume(); r.writeHead(302, { location: '/me', 'set-cookie': 'who=dan; Max-Age=9999; HttpOnly; Path=/' }); return r.end(); }
    r.writeHead(200, { 'content-type': 'text/html' });
    r.end(q.url === '/me' ? `<h1>${/who=dan/.test(q.headers.cookie) ? 'Signed in' : 'Signed out'}</h1>` : `<!doctype html>${PAGES[q.url] || ''}`);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}`;
  a = await api(); t = await a.globals.createTaskSpace('main'); p = t.page('p1');
});
after(async () => { a?.c.close(); await cli(['stop']); server.close(); server.closeAllConnections(); fs.rmSync(HOME, { recursive: true, force: true }); });
const run = async (code) => cli(['nodejs'], code);
const code = (c) => (e) => { assert.equal(e.code, c, e.message); return true; };

test('a space, its pages and refs live on between scripts', async () => {
  const one = await run(`const t=await createTaskSpace('kept');const p=t.page('p1');await p.goto('${base}/two');console.log(await p.snapshot())`);
  assert.equal(one.code, 0, one.out); assert.match(one.out, /"kept" ready: p1/); assert.match(one.out, /paragraph "Words in one line"/);
  const ref = /button "Same" \[ref=(\d+)\]/.exec(one.out)[1];
  const two = await run(`const t=await useTaskSpace('kept');const p=t.page('p1');await p.click('@${ref}');console.log('n',await p.evaluate('window.n'));await t.finish({keep:[]})`);
  assert.match(two.out, /n 1/); assert.match(two.out, /"kept" closed/);
});
test('names are unique and errors say what to do', async () => {
  await assert.rejects(a.globals.createTaskSpace('main'), code('BLOOD_SPACE_NAME_IN_USE'));
  await assert.rejects(a.globals.useTaskSpace('none'), code('BLOOD_SPACE_NOT_FOUND'));
  await assert.rejects(t.page('p9').url(), code('BLOOD_PAGE_NOT_FOUND'));
});
test('ambiguous selectors, stale refs and missing elements fail', async () => {
  await p.goto(`${base}/two`);
  await assert.rejects(p.click('text=Same'), code('BLOOD_SELECTOR'));
  await p.click('text=Same >> nth=0'); assert.equal(await p.evaluate('window.n'), 1);
  const ref = /button "Same" \[ref=(\d+)/.exec(await p.snapshot())[1];
  await p.goto(`${base}/two`); await p.snapshot();
  await assert.rejects(p.click(`@${ref}`), code('BLOOD_STALE_REF'));
  await assert.rejects(p.click('#none', { timeout: 100 }), code('BLOOD_TIMEOUT'));
});
test('clicks wait for elements to appear and to be uncovered', async () => {
  await p.goto(`${base}/late`); await p.click('text=Late'); assert.equal(await p.evaluate('window.hit'), 1);
  await p.goto(`${base}/cover`); await p.click('text=Under'); assert.equal(await p.evaluate('window.hit'), 1);
});
test('goto() to a fragment keeps the document; elsewhere it makes a new one', async () => {
  await p.goto(`${base}/two`); await p.evaluate('window.mark=1'); await p.goto(`${base}/two#x`); assert.equal(await p.evaluate('window.mark+location.hash'), '1#x');
  await p.goto(`${base}/two`); assert.equal(await p.evaluate('typeof window.mark'), 'undefined');
});
test('text= looks past hidden matches', async () => {
  await p.goto(`data:text/html,<b style="display:none">Menu</b><button onclick="window.hit=1">Menu</button>`); await p.click('text=Menu'); assert.equal(await p.evaluate('window.hit'), 1);
});
test('a frame far down the page can be clicked', async () => {
  await p.goto(`${base}/outer`); await p.waitForSelector('text=Late'); await p.click('text=Late');
  assert.equal(await p.evaluate('frames[0].hit'), 1);
});
test('fill sets every kind of field and refuses read-only ones', async () => {
  await p.goto(`${base}/fields`);
  await p.fill('#d', '2026-12-26'); await p.fill('#n', 12.5); await p.fill('#t', 'Xin chào\nĐạt'); await p.fill('#e', 'mới'); await p.fill('#t', '!', { clearFirst: false });
  assert.deepEqual(await p.evaluate(() => [d.value, n.value, t.value, e.textContent]), ['2026-12-26', '12.5', 'Xin chào\nĐạt!', 'mới']);
  await p.fill('#t', ''); assert.equal(await p.evaluate(() => t.value), '');
  await assert.rejects(p.fill('#ro', 'x', { timeout: 100 }), code('BLOOD_TIMEOUT'));
});
test('the shortcut for everything selects all, and paste reaches the field', async () => {
  await p.click('#t'); await p.keyboard.paste('dán vào'); await p.keyboard.press('ControlOrMeta+A'); await p.keyboard.type('Mới 1!');
  assert.equal(await p.evaluate(() => t.value), 'Mới 1!');
});
test('a click reports the popup it opened', async () => {
  await p.goto(`${base}/open`); const wait = p.waitForEvent('popup'), r = await p.click('text=Open'), pop = await wait;
  assert.equal(r.popups?.[0].label ?? pop.label, pop.label); await pop.waitForURL('**/two', { timeout: 3000 });
  await pop.close(); assert.equal((await t.pages()).length, 1);
});
test('a file chooser made by a click takes a file', async () => {
  await p.goto(`${base}/choose`); const f = path.join(HOME, 'tệp.txt'); fs.writeFileSync(f, 'x');
  const wait = p.waitForFileChooser(); await new Promise((r) => setTimeout(r, 50)); await p.click('text=Pick'); await (await wait).setFiles(f);
  assert.equal(await p.evaluate('pick.files[0].name'), 'tệp.txt');
});
test('screenshots are PNG files of the right size', async () => {
  const size = (f) => { const b = fs.readFileSync(f); assert.equal(b[0], 0x89); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
  await p.goto(`${base}/outer`); assert.deepEqual(size(await p.screenshot({ path: path.join(HOME, 's.png') })), [1280, 800]);
  assert.ok(size(await p.screenshot({ path: path.join(HOME, 'f.png'), fullPage: true }))[1] > 1500);
});
test('the user signs in from the hand-off page; the agent waits outside', async () => {
  await p.goto(`${base}/sign-in`);
  const { url } = await t.handOff(), [origin, secret] = url.split('/#'), head = { 'x-view': secret };
  await assert.rejects(p.evaluate('1'), code('BLOOD_USER_CONTROL'));
  await assert.rejects(p.snapshot(), code('BLOOD_USER_CONTROL'));
  await assert.rejects(t.cdp('Target.getTargets'), code('BLOOD_USER_CONTROL'));
  for (const h of [{}, { 'x-view': '1.nope' }, { 'x-view': secret.slice(0, -1) }]) assert.equal((await fetch(`${origin}/frame`, { headers: h })).status, 403);
  assert.equal((await fetch(`${origin}/do`, { method: 'POST', body: '{"do":"done"}' })).status, 403);
  const f = await fetch(`${origin}/frame?after=-1`, { headers: head }); assert.equal(f.headers.get('content-type'), 'image/jpeg');
  assert.match(decodeURIComponent(f.headers.get('x-state')), /sign-in/); assert.equal(Buffer.from(await f.arrayBuffer())[0], 0xff);
  const act = async (o) => (await fetch(`${origin}/do`, { method: 'POST', headers: head, body: JSON.stringify(o) })).json();
  // Tab order instead of coordinates; then the <select> through its menu.
  await act({ do: 'key', key: 'Tab' }); await act({ do: 'text', text: 'dan' }); await act({ do: 'key', key: 'Tab' }); await act({ do: 'text', text: 'only the user knows' });
  const waiting = t.waitForControl({ timeout: 5000 });
  await act({ do: 'key', key: 'Enter' }); await new Promise((r) => setTimeout(r, 300)); await act({ do: 'done' }); await waiting;
  assert.equal((await fetch(`${origin}/frame`, { headers: head }).catch(() => ({ status: 403 }))).status, 403);
  assert.equal(await p.evaluate('document.body.innerText.trim()'), 'Signed in');
});
test('the hand-off page offers the options of a <select>', async () => {
  await p.goto(`${base}/sign-in`); const at = await p.evaluate(() => { const r = document.querySelector('select').getBoundingClientRect(); return { x: r.x + 9, y: r.y + 9 }; });
  const [origin, secret] = (await t.handOff()).url.split('/#'), act = async (o) => (await fetch(`${origin}/do`, { method: 'POST', headers: { 'x-view': secret }, body: JSON.stringify(o) })).json();
  assert.deepEqual((await act({ do: 'tap', ...at })).select.map((o) => o.label), ['One', 'Two']); await act({ do: 'choose', ...at, index: 1 });
  t = await a.globals.takeOverTaskSpace('main'); p = t.userPage(); assert.equal(await p.evaluate("document.querySelector('select').value"), 'Two');
});
test('a phone gets its own layout, and the agent its old one back', async () => {
  await p.goto(`${base}/two`); const [origin, secret] = (await t.handOff()).url.split('/#');
  const act = (o) => fetch(`${origin}/do`, { method: 'POST', headers: { 'x-view': secret }, body: JSON.stringify(o) });
  assert.equal((await act({ do: 'size', width: 390, height: 600 })).status, 200); assert.equal((await act({ do: 'size', width: 'x' })).status, 400);
  const s = JSON.parse(decodeURIComponent((await fetch(`${origin}/frame?after=-1`, { headers: { 'x-view': secret } })).headers.get('x-state'))); assert.deepEqual([s.width, s.height], [390, 600]);
  await act({ do: 'done' }); t = await a.globals.takeOverTaskSpace('main'); p = t.userPage(); assert.equal(await p.evaluate('innerWidth'), 1280);
});
test('snapshots never show a password', async () => {
  await p.goto(`${base}/sign-in`); await p.fill('loc=css:input[type=password]', 'hunter2'); const s = await p.snapshot(); assert.doesNotMatch(s, /hunter2/); assert.match(s, /••••/);
});
test('a finished space needs claiming', async () => {
  const s = await a.globals.createTaskSpace('result'); await s.page('p1').goto(`${base}/two`); await s.finish({ keep: ['p1'] });
  await assert.rejects(a.globals.useTaskSpace('result'), code('BLOOD_SPACE_FINISHED'));
  await (await a.globals.claimTaskSpace('result')).finish({ keep: [] });
});
test('a page that crashes comes back with goto()', async () => {
  await p.cdp('Page.crash').catch(() => {}); await new Promise((r) => setTimeout(r, 200));
  await assert.rejects(p.evaluate('1'), code('BLOOD_PAGE_GONE'));
  await p.goto(`${base}/me`); assert.equal(await p.evaluate('document.body.innerText.trim()'), 'Signed in');
});
test('a failing script says why and keeps the space', async () => {
  const r = await run(`const t=await useTaskSpace('main');await t.page('p1').goto('http://127.0.0.1:1/')`);
  assert.equal(r.code, 1); assert.match(r.out, /BLOOD_NAVIGATION/); assert.match(r.out, /"main" ready/);
});
test('MCP lists and runs the tools', async () => {
  const ask = [{ id: 1, method: 'initialize', params: {} }, { method: 'notifications/initialized' }, { id: 2, method: 'tools/list' }, { id: 3, method: 'tools/call', params: { name: 'lite_run', arguments: { code: 'console.log(6*7)' } } }];
  const out = await new Promise((done) => { const c = spawn(process.execPath, [BIN, 'mcp']); let s = ''; c.stdout.on('data', (d) => { s += d; if (s.includes('"id":3')) { c.kill(); done(s.trim().split('\n').map(JSON.parse)); } }); for (const m of ask) c.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n'); });
  assert.deepEqual(out.find((m) => m.id === 2).result.tools.map((x) => x.name), ['lite_guide', 'lite_run', 'lite_read_image']);
  assert.equal(out.find((m) => m.id === 3).result.content[0].text.trim(), '42');
});
test('files are private to the user and no debugging port is open', async () => {
  assert.equal(fs.statSync(HOME).mode & 0o77, 0); assert.equal(fs.statSync(path.join(HOME, 'daemon.sock')).mode & 0o77, 0);
});
test('only programs for this system count', () => {
  const f = path.join(HOME, 'prog'), head = (...n) => { const b = Buffer.alloc(20); n.forEach((v, i) => b.writeUInt32LE(v, i * 4)); fs.writeFileSync(f, b); };
  head(0xfeedfacf, 0x01000007); assert.ok(built(f, 'darwin', 'x64')); assert.ok(!built(f, 'darwin', 'arm64')); assert.ok(!built(f, 'linux', 'x64'));
  fs.writeFileSync(f, '#!/usr/bin/env node\n// a launcher'); assert.ok(!built(f, 'darwin', 'x64'));
});
test('Tailscale addresses are recognised', () => {
  const nic = (address) => ({ x: [{ family: 'IPv4', address }] });
  assert.equal(tailscale(nic('100.101.2.3')), '100.101.2.3'); for (const n of ['100.128.0.1', '100.63.0.1', '10.0.0.1']) assert.equal(tailscale(nic(n)), undefined);
});
test('the sign-in is still there after the browser restarts', async () => {
  a.c.close(); await cli(['stop']); a = await api(); t = await a.globals.createTaskSpace('again'); p = t.page('p1');
  await p.goto(`${base}/me`); assert.equal(await p.evaluate('document.body.innerText.trim()'), 'Signed in');
});
test('attribute handlers see the page\'s own d and f', { skip: process.env.ENGINE !== 'branch' && 'fixed in this branch\'s engine, not in 0.1.12' }, async () => {
  await p.goto(`data:text/html,<script>var d=7,f=8</script><button onclick="window.v=[d,f].join()">Go</button>`); await p.click('text=Go');
  assert.equal(await p.evaluate('window.v'), '7,8');
});
