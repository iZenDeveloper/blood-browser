// `blood-lite nodejs test/leaving.js`: a page that is busy as it leaves must not cost the next one its first bytes.
const http = await import('node:http'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const farewell = {
  nothing: '',
  storage: 'localStorage.setItem("k"+Math.random(),"v".repeat(1000));localStorage.getItem("k")',
  cookie: 'document.cookie="a="+Math.random();document.cookie',
  xhr: 'const x=new XMLHttpRequest();x.open("GET","/slow",false);x.send()',
  database: 'indexedDB.open("d"+Math.random())',
};
const first = '<!doctype html><html><head><title>New</title><style>' + '.a{color:red}'.repeat(1700), more = '/*' + 'x'.repeat(32000) + '*/';
const server = http.createServer(async (q, r) => {
  const name = q.url.slice(1);
  if (name === 'slow') { await wait(30); return r.end('ok'); }
  if (name in farewell) { r.writeHead(200, { 'content-type': 'text/html' }); return r.end(`<!doctype html><title>Old</title><script>addEventListener("pagehide",()=>{${farewell[name]}})</script>`); }
  if (name !== 'new') { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.write(first); await wait(3);
  for (let i = 0; i < 12; i++) { r.write(more); await wait(1); } r.end('</style></head><body><h1>whole</h1></body></html>');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`;
const task = await createTaskSpace('leaving'), p = task.page('p1'); let bad = 0;
for (const name of Object.keys(farewell)) {
  let lost = 0;
  for (let i = 0; i < 20; i++) {
    await p.goto(`${base}/${name}`);
    await p.evaluate((u) => { window.old = 1; setTimeout(() => { location.href = u; }, 0); }, `${base}/new`);
    await p.waitForFunction(() => !window.old && document.readyState === 'complete', undefined, { timeout: 8000 }).catch(() => {});
    if (await p.evaluate(() => document.compatMode + document.title + document.body?.innerText.trim()) !== 'CSS1CompatNewwhole') lost++;
  }
  bad += lost; console.log(name.padEnd(9), `${lost}/20 damaged`);
}
await task.finish({ keep: [] }); server.closeAllConnections(); server.close();
if (bad) throw new Error(`${bad} documents were damaged`);
