// One process per page, as both projects' own numbers are taken. node cold.mjs name=cmd...
import http from 'node:http'; import fs from 'node:fs'; import { spawnSync, spawn } from 'node:child_process';
const [bw, bb] = process.argv.slice(2);
const article = '<!doctype html><title>A</title><h1>Article</h1>' + Array.from({ length: 60 }, (_, i) => `<h2>Part ${i}</h2><p>${'Some words with a <a href="/x">link</a> and more words. '.repeat(5)}</p>`).join('');
const js = '<!doctype html><title>J</title><ul id="l"></ul><p id="s"></p><script>let n=0;for(let i=1;i<=40;i++){const e=document.createElement("li");e.textContent="item "+i;document.getElementById("l").appendChild(e);n+=i}document.getElementById("s").textContent="sum="+n</script>';
const shot = '<!doctype html><style>body{margin:0;font-family:sans-serif}.r{display:flex;gap:10px}.r div{flex:1;background:#cde;padding:20px}</style><h1>Shot</h1><div class="r"><div>One</div><div>Two</div><div>Three</div></div>' + '<p>Text text text.</p>'.repeat(20);
const s = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end({ '/a': article, '/j': js, '/s': shot }[q.url] || ''); }); await new Promise((z) => s.listen(8767, '127.0.0.1', z));
const u = 'http://127.0.0.1:8767', run = (c, a) => new Promise((r) => { const t = performance.now(), p = spawn(c, a); let o = ''; p.stdout.on('data', (d) => { o += d; }); p.on('close', (x) => r([performance.now() - t, o, x])); });
const cases = {
  'article to markdown': [[bw, ['--headless', '--dump', 'markdown', '--allow-http', u + '/a']], [bb, ['markdown', '--no-js', u + '/a']], (o) => o.includes('Part 59')],
  'page made by script': [[bw, ['--profile', 'compat', '--headless', '--dump', 'text', '--allow-http', u + '/j']], [bb, ['text', u + '/j']], (o) => o.includes('sum=820')],
  'screenshot 1280x720': [[bw, ['--headless', '--screenshot', '/tmp/bw.png', '--viewport', '1280x720', '--allow-http', u + '/s']], [bb, ['screenshot', '--viewport', '1280x720', u + '/s', '-o', '/tmp/bb.png']], () => true],
};
for (const [n, [a, b, ok]] of Object.entries(cases)) {
  const med = []; for (const [i, [c, args]] of [a, b].entries()) { const ts = []; let good = true; for (let k = 0; k < 25; k++) { const [t, o, x] = await run(c, args); if (k > 2) ts.push(t); good &&= x === 0 && ok(o); } ts.sort((x, y) => x - y); med[i] = `${ts[ts.length >> 1].toFixed(1)} ms${good ? '' : ' WRONG'}`; }
  console.log(`COLD ${n}: bareweb ${med[0]}, blood ${med[1]}`);
}
s.close();
