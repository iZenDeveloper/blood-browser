// By hand, on a real network: `blood-lite nodejs test/live.js`. Loads that lost the start of a document before this fork's fix.
const { execFileSync } = await import('node:child_process');
const usage = () => execFileSync('ps', ['-axo', 'rss=,time=,command='], { encoding: 'utf8' }).split('\n').filter((l) => /blood-browser|blood-lite\.mjs daemon/.test(l) && !/ps -axo/.test(l)).map((l) => l.trim().split(/\s+/));
const sum = () => `${Math.round(usage().reduce((n, [kb]) => n + Number(kb), 0) / 1024)} MB in ${usage().length} processes, CPU time ${usage().map((u) => u[1]).join(' + ')}`;
const task = await createTaskSpace('live'), p = task.page('p1');
console.log('idle:', sum());
const URL_ = 'https://accounts.google.com/'; let bad = 0, n = 0;
await p.goto(URL_);
for (; n < 25; n++) {
  // As a link would: goto() has a way around.
  await p.evaluate((u) => { window.old = 1; setTimeout(() => { location.href = u; }, 0); }, URL_);
  await p.waitForFunction(() => !window.old && document.readyState === 'complete', undefined, { timeout: 20000 });
  if (await p.evaluate('document.compatMode') !== 'CSS1Compat') bad++;
}
console.log(`google to google by the page itself: ${bad} of ${n} damaged`);
for (const u of ['https://vnexpress.net', 'https://tiki.vn', 'https://vietnamkit.com', 'https://lexrails.ai', 'https://www.reddit.com/r/programming/']) {
  const t = performance.now(); let peak = 0; const watch = setInterval(() => { peak = Math.max(peak, usage().reduce((n, [kb]) => n + Number(kb), 0) / 1024); }, 300);
  const how = await p.goto(u, { timeout: 60000 }).then(() => 'ok', (e) => e.message.slice(0, 120)); clearInterval(watch);
  console.log(u, how, `${Math.round(performance.now() - t)} ms, peak ${Math.round(peak)} MB,`, await p.evaluate('document.body.innerText.length').catch((e) => e.message));
}
await task.finish({ keep: [] });
await new Promise((r) => setTimeout(r, 2000)); const a = sum(); await new Promise((r) => setTimeout(r, 15000)); console.log('after:', a, '| 15 s later:', sum());
