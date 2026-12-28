const fs = await import('node:fs');
const NAME = fs.readFileSync('/tmp/bench-name', 'utf8').trim(), OUT = '/tmp/bench-out';
fs.mkdirSync(OUT, { recursive: true });
const task = await createTaskSpace('bench'), p = task.page('p1'), text = async () => (p.text ? p.text() : p.evaluate(() => document.body?.innerText || ''));
const sites = [['vnexpress', 'https://vnexpress.net', 3000], ['cafef', 'https://cafef.vn', 3000], ['tiki', 'https://tiki.vn', 2000], ['vietnamkit', 'https://vietnamkit.com', 3000], ['lexrails', 'https://lexrails.ai', 3000], ['shortreel', 'https://shortreel.tv', 2000], ['evisa', 'https://evisa.kovitel.com', 2000], ['hackernews', 'https://news.ycombinator.com', 2000], ['github', 'https://github.com/context-dot-dev/blood-browser', 3000], ['wikipedia', 'https://vi.wikipedia.org/wiki/Vi%E1%BB%87t_Nam', 50000], ['react.dev', 'https://react.dev', 2000], ['google login', 'https://accounts.google.com/', 50], ['x.com', 'https://x.com/i/flow/login', 80], ['producthunt', 'https://www.producthunt.com', 1500], ['reddit', 'https://www.reddit.com/r/programming/', 1500]];
try { const { targetInfo } = await p.cdp('Target.getTargetInfo'); for (const [, u] of sites) for (const name of ['geolocation', 'notifications']) await p.cdp('Browser.setPermission', { permission: { name }, setting: 'denied', origin: new URL(u).origin, browserContextId: targetInfo.browserContextId }); } catch { /* bareweb and blood ask nobody */ }
for (const [n, u, min] of sites) {
  const t = performance.now(); let load = null, x = '', s = '';
  try { await p.goto(u, { timeout: 40000 }); load = Math.round(performance.now() - t); } catch (e) { x = String(e.message).slice(0, 120); }
  const end = performance.now() + (load === null ? 0 : 6000);
  do { try { s = await text(); } catch (e) { x ||= String(e.message).slice(0, 120); } if (s.length >= min) break; await new Promise((r) => setTimeout(r, 100)); } while (performance.now() < end);
  fs.writeFileSync(`${OUT}/${NAME}-${n}.txt`, s);
  console.log('ROW ' + JSON.stringify(['page', n, s.length >= min, Math.round(performance.now() - t), load, s.length, x]));
}
const flow = async (n, f) => { const t = performance.now(); try { const r = await f(); console.log('ROW ' + JSON.stringify(['flow', n, true, Math.round(performance.now() - t), r])); } catch (e) { console.log('ROW ' + JSON.stringify(['flow', n, false, Math.round(performance.now() - t), String(e.message).slice(0, 160)])); } };
const arrives = async (re, ms = 12000) => { await p.waitForURL(re, { timeout: ms }); const end = performance.now() + 6000; let s; do { s = await text(); if (s.length > 1000) return `${s.length} chars`; await new Promise((r) => setTimeout(r, 100)); } while (performance.now() < end); throw new Error(`arrived, but only ${s.length} chars`); };
await flow('wikipedia search', async () => { await p.goto('https://vi.wikipedia.org/wiki/Trang_Ch%C3%ADnh'); await p.fill('input[name=search] >> nth=0', 'Hội An'); await p.keyboard.press('Enter'); return arrives(/H%E1%BB%99i_An|Hội/i); });
await flow('hn comments', async () => { await p.goto('https://news.ycombinator.com'); await p.click('.subline a[href^="item?id="] >> nth=-1'); await p.waitForURL(/item\?id=/, { timeout: 10000 }); return p.url(); });
await flow('tiki search', async () => { await p.goto('https://tiki.vn'); await p.fill('input[type=text] >> nth=0', 'tai nghe'); await p.keyboard.press('Enter'); return arrives(/search\?/); });
await flow('vnexpress article', async () => { await p.goto('https://vnexpress.net', { timeout: 40000 }); await p.click('h3.title-news a >> nth=0'); return arrives(/\.html/); });
await flow('lexrails EN', async () => { await p.goto('https://lexrails.ai'); await p.click('text="EN" >> nth=0'); return arrives(/lexrails\.ai\/en/); });
await flow('evisa apply', async () => { await p.goto('https://evisa.kovitel.com'); await p.click('loc=href:/apply >> nth=0'); await p.waitForURL(/apply/, { timeout: 10000 }); return p.url(); });
await task.finish({ keep: [] });
