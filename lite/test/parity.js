// Runs unchanged under `blood-lite nodejs` and `ego-browser nodejs`: 19 jobs, each checked by the page's or the server's state.
const http = await import('node:http'), fs = await import('node:fs'), os = await import('node:os');
const ROUNDS = 5, cdn = async (p) => (await fetch('https://cdn.jsdelivr.net/npm/' + p)).text();
const LIBS = { react: 'react@18.3.1/umd/react.production.min.js', reactdom: 'react-dom@18.3.1/umd/react-dom.production.min.js', vue: 'vue@3.5.13/dist/vue.global.prod.js', jq: 'jquery@3.7.1/dist/jquery.min.js' };
const libs = {}; for (const k in LIBS) libs[k] = globalThis.PARITY_LIBS?.[k] ?? await cdn(LIBS[k]);
const S = {}, H = (b) => `<!doctype html><meta charset=utf-8><title>t</title><body>${b}</body>`;
const P = {
  '/static': () => H('<table>' + Array.from({ length: 1000 }, (_, i) => `<tr class=r><td>Item ${i}</td><td class=p>${i * 3}</td></tr>`).join('') + '</table>'),
  '/login': () => H('<form method=post action=/login><input id=u name=u><input id=p name=p type=text><button id=go>Go</button></form>'),
  '/spa': () => H(`<ul id=l></ul><script>let n=0;async function m(){let r=await fetch('/api?o='+n);for(const x of await r.json()){let e=document.createElement('li');e.textContent=x;l.append(e);n++}}m();addEventListener('scroll',()=>{if(scrollY+innerHeight>document.body.scrollHeight-50&&n<60)m()})</script><style>li{height:60px}</style>`),
  '/react': () => H(`<div id=root></div><script src=/lib/react></script><script src=/lib/reactdom></script><script>const e=React.createElement;function A(){const[t,s]=React.useState([]),[v,c]=React.useState('');return e('div',null,e('input',{id:'i',value:v,onChange:x=>c(x.target.value)}),e('button',{id:'a',onClick:()=>{s([...t,v]);c('')}},'Add'),e('ul',null,t.map((x,i)=>e('li',{key:i},x))))}ReactDOM.createRoot(root).render(e(A))</script>`),
  '/vue': () => H(`<div id=app><input id=i v-model=q><li v-for="x in f">{{x}}</li></div><script src=/lib/vue></script><script>Vue.createApp({data:()=>({q:'',a:['apple','banana','cherry','apricot']}),computed:{f(){return this.a.filter(x=>x.includes(this.q))}}}).mount('#app')</script>`),
  '/jq': () => H(`<button id=b>x</button><div id=o style="display:none">hi</div><script src=/lib/jq></script><script>$('#b').on('click',()=>$('#o').fadeIn(100,()=>{window.done=1}))</script>`),
  '/form': () => H(`<select id=s><option value=a>A<option value=b>B</select><input type=checkbox id=c><input type=radio name=r id=r1><input type=date id=d>`),
  '/hover': () => H(`<style>#m div{display:none}#m:hover div{display:block}</style><div id=m style="width:200px">Menu<div><a href=# id=x onclick="window.ok=1;return false">Item</a></div></div>`),
  '/keys': () => H(`<div id=e contenteditable style="width:300px;height:80px;border:1px solid"></div>`),
  '/frame': () => H(`<iframe id=f src=/inner width=300 height=200></iframe>`),
  '/inner': () => H(`<button id=ib onclick="parent.okf=1">Inside</button>`),
  '/shadow': () => H(`<x-a></x-a><script>customElements.define('x-a',class extends HTMLElement{connectedCallback(){this.attachShadow({mode:'open'}).innerHTML='<button id=sb>Shadow</button>';this.shadowRoot.querySelector('button').onclick=()=>window.oks=1}})</script>`),
  '/popup': () => H(`<a id=a href=/static target=_blank>open</a>`),
  '/dialog': () => H(`<button id=b onclick="window.ans=confirm('sure?')">c</button>`),
  '/upload': () => H(`<form method=post action=/upload enctype=multipart/form-data><input type=file id=f name=f><button id=go>Up</button></form>`),
  '/download': () => H(`<a id=a href=/file>dl</a>`),
  '/dnd': () => H(`<div id=a draggable=true style="width:80px;height:80px;background:red">A</div><div id=b style="width:200px;height:200px;background:#ccc;margin-top:40px"></div><script>a.ondragstart=e=>e.dataTransfer.setData('text','A1');b.ondragover=e=>e.preventDefault();b.ondrop=e=>{e.preventDefault();window.dropped=e.dataTransfer.getData('text')}</script>`),
  '/canvas': () => H(`<style>body{margin:0}</style><canvas id=c width=300 height=200></canvas><script>const x=c.getContext('2d');c.onmousedown=e=>{x.fillStyle='#00f';x.fillRect(e.offsetX-20,e.offsetY-20,40,40)}</script>`),
  '/layout': () => H(`<style>body{margin:0}#g{display:grid;grid-template-columns:1fr 2fr 100px;gap:10px;width:800px}#g div{height:50px}#f{display:flex;justify-content:space-between;width:800px}#f i{width:100px;height:20px}#s{position:absolute;left:50%;top:300px;transform:translateX(-50%);width:200px;height:10px}</style><div id=g><div></div><div id=g2></div><div></div></div><div id=f><i></i><i id=f2></i><i></i></div><div id=s></div>`),
  '/cpu': () => H(`<script>function go(){let t=performance.now(),s=0;for(let i=0;i<5e6;i++)s=(s*31+i)%1000003;let o={};for(let i=0;i<1e5;i++)o['k'+i]=i;let j=JSON.parse(JSON.stringify(o));for(let i=0;i<3000;i++){let d=document.createElement('p');d.textContent=i;document.body.append(d)}return[s,Object.keys(j).length,document.querySelectorAll('p').length,performance.now()-t]}</script>`),
};
const srv = http.createServer((q, r) => {
  const u = new URL(q.url, 'http://x'), ok = (b, t = 'text/html', h = {}) => { r.writeHead(200, { 'content-type': t, ...h }); r.end(b); };
  if (q.method === 'POST') {
    const b = []; q.on('data', (d) => b.push(d)).on('end', () => {
      const t = Buffer.concat(b).toString();
      if (u.pathname !== '/login') { S.upload = t; return ok(H('<p id=ok>uploaded</p>')); }
      const g = new URLSearchParams(t); if (g.get('u') !== 'dan' || g.get('p') !== 'test-1') return ok('bad');
      r.writeHead(302, { location: '/me', 'set-cookie': 'sid=42; HttpOnly; Path=/' }); r.end();
    }); return;
  }
  if (u.pathname === '/me') return ok(H(`<h1 id=w>${(q.headers.cookie || '').includes('sid=42') ? 'Welcome dan' : 'no'}</h1>`));
  if (u.pathname === '/api') { const o = +u.searchParams.get('o'); return setTimeout(() => ok(JSON.stringify(Array.from({ length: 20 }, (_, i) => 'row' + (o + i))), 'application/json'), 50); }
  if (u.pathname === '/file') return ok('hello-file', 'application/octet-stream', { 'content-disposition': 'attachment; filename="f.txt"' });
  if (u.pathname.startsWith('/lib/')) return ok(libs[u.pathname.slice(5)], 'text/javascript');
  if (P[u.pathname]) return ok(P[u.pathname]()); r.writeHead(404); r.end();
});
const bind = globalThis.PARITY_BIND || '127.0.0.1', host = globalThis.PARITY_HOST || '127.0.0.1';
await new Promise((z) => srv.listen(0, bind, z)); const base = `http://${host}:${srv.address().port}`;
const dir = fs.mkdtempSync(os.tmpdir() + '/parity-'); fs.writeFileSync(dir + '/up.txt', 'bench-upload-content');
const task = await createTaskSpace('parity'), p = task.page('p1'), g = (u) => p.goto(base + u), ev = (f) => p.evaluate(f), w = (f, x) => p.waitForFunction(f, x, { timeout: 8000 }); let n = 0;
const T = {
  static_extract: async () => { await g('/static'); const r = await ev(() => [...document.querySelectorAll('.r')].map((x) => +x.querySelector('.p').textContent)); return r.length === 1000 && r[999] === 2997; },
  login_cookie: async () => { await g('/login'); await p.fill('#u', 'dan'); await p.fill('#p', 'test-1'); await p.click('#go'); await w(() => !!document.querySelector('#w')); return await ev(() => document.querySelector('#w').textContent) === 'Welcome dan'; },
  infinite_scroll: async () => { await g('/spa'); for (const n of [20, 40, 60]) { await w((n) => document.querySelectorAll('li').length >= n, n); if (n < 60) await ev(() => window.scrollTo(0, document.body.scrollHeight)); } return await ev(() => document.querySelectorAll('li')[59].textContent) === 'row59'; },
  react_todo: async () => { await g('/react'); for (const t of ['one', 'two', 'three']) { await p.fill('#i', t); await p.click('#a'); await w((t) => [...document.querySelectorAll('li')].some((x) => x.textContent === t), t); } return await ev(() => document.querySelectorAll('li').length) === 3; },
  vue_filter: async () => { await g('/vue'); await p.fill('#i', 'ap'); await w(() => document.querySelectorAll('li').length === 2); return true; },
  jquery_anim: async () => { await g('/jq'); await p.click('#b'); await w(() => !!window.done); return true; },
  form_controls: async () => { await g('/form'); await p.selectOption('#s', 'b'); await p.click('#c'); await p.click('#r1'); return await ev(() => s.value + c.checked + r1.checked) === 'btruetrue'; },
  css_hover: async () => { await g('/hover'); await p.hover('#m'); await p.click('#x'); return await ev(() => window.ok) === 1; },
  contenteditable: async () => { await g('/keys'); await p.click('#e'); await p.keyboard.type('Xin chào'); await p.keyboard.press('Backspace'); return await ev(() => e.textContent) === 'Xin chà'; },
  iframe_click: async () => { await g('/frame'); const s = String(await p.snapshot()), k = /button[^\n]*?ref=(\d+)/i.exec(s); if (!k) throw Error('no button in ' + s); await p.click('@' + k[1]); await w(() => !!window.okf); return true; },
  shadow_click: async () => { await g('/shadow'); await p.click("loc=role:button[name='Shadow']"); await w(() => !!window.oks); return true; },
  popup_tab: async () => { await g('/popup'); const e = p.waitForEvent('popup'); await p.click('#a'); const n = await e; await n.waitForFunction(() => document.querySelectorAll('.r').length === 1000, undefined, { timeout: 8000 }); await n.close(); return true; },
  dialog: async () => { await g('/dialog'); const r = await p.click('#b'); if (!r.dialog) throw Error('no dialog'); await p.acceptDialog(); return await ev(() => window.ans) === true; },
  upload: async () => { S.upload = ''; await g('/upload'); await p.setInputFiles('#f', [dir + '/up.txt']); await p.click('#go'); await w(() => !!document.querySelector('#ok')); return S.upload.includes('bench-upload-content'); },
  download: async () => { await g('/download'); const e = p.waitForEvent('download', { timeout: 8000 }); await p.click('#a'); const d = await e, f = `${dir}/d${n++}`; await d.saveAs(f); return fs.readFileSync(f, 'utf8') === 'hello-file'; },
  drag_drop: async () => { await g('/dnd'); await p.dragAndDrop('#a', '#b'); return await ev(() => window.dropped) === 'A1'; },
  canvas_mouse: async () => { await g('/canvas'); await p.mouse.click(150, 100); return await ev(() => [...c.getContext('2d').getImageData(150, 100, 1, 1).data].join()) === '0,0,255,255'; },
  css_layout: async () => { await g('/layout'); const r = await ev(() => ['g2', 'f2', 's'].map((i) => Math.round(document.getElementById(i).getBoundingClientRect().x)).concat(Math.round(g2.getBoundingClientRect().width), innerWidth)); return r[0] === 237 && r[1] === 350 && Math.abs(r[2] - (r[4] / 2 - 100)) <= 1 && r[3] === 453; },
  js_cpu: async () => { await g('/cpu'); const r = await ev(() => go()); return r[1] === 1e5 && r[2] === 3000; },
};
let passed = 0, total = 0;
for (const [k, f] of Object.entries(T)) {
  const ts = []; let err = '';
  for (let i = 0; i < ROUNDS; i++) { const t = performance.now(); try { if (await Promise.race([f(), new Promise((_, j) => setTimeout(() => j(Error('timeout 15 s')), 15000))])) ts.push(performance.now() - t); else err = 'wrong result'; } catch (e) { err = String(e.message).slice(0, 200); } }
  ts.sort((a, b) => a - b); passed += ts.length; if (ts.length) total += ts[ts.length >> 1];
  console.log(k.padEnd(16), `${ts.length}/${ROUNDS}`, ts.length ? `${ts[ts.length >> 1].toFixed(1)} ms` : '-', err);
}
console.log(`PARITY ${passed}/${ROUNDS * Object.keys(T).length} total ${Math.round(total)} ms`);
await task.finish({ keep: [] }); fs.rmSync(dir, { recursive: true, force: true }); srv.closeAllConnections(); srv.close();
