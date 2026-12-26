// One long-lived process per user. It owns the browser, the task spaces and their pages; scripts come and go.
import net from 'node:net';
import fs from 'node:fs';
import { EventEmitter } from 'node:events';
import { launch } from './launch.mjs';
import { SOCKET, FILES, prepare, config } from './paths.mjs';
import { Viewer } from './viewer.mjs';

const fail = (code, message) => Object.assign(new Error(message), { code });

class Pipe extends EventEmitter {
  constructor({ input, output }) {
    super();
    this.input = input; this.id = 0; this.waiting = new Map(); this.closed = false;
    let parts = [];
    output.on('data', (chunk) => {
      let from = 0, at;
      while ((at = chunk.indexOf(0, from)) >= 0) {
        parts.push(chunk.subarray(from, at)); from = at + 1;
        const text = Buffer.concat(parts).toString(); parts = [];
        if (text) this.message(JSON.parse(text));
      }
      if (from < chunk.length) parts.push(chunk.subarray(from));
    });
    output.on('close', () => this.close());
    input.on('error', () => this.close());
  }
  message(m) {
    if (!m.id) return this.emit('event', m);
    const w = this.waiting.get(m.id); this.waiting.delete(m.id);
    if (w) m.error ? w.reject(fail('CDP', m.error.message)) : w.resolve(m.result);
  }
  send(method, params = {}, sessionId) {
    if (this.closed) return Promise.reject(fail('BLOOD_BROWSER_GONE', 'The browser has exited'));
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject, sessionId });
      this.input.write(JSON.stringify({ id, method, params, sessionId }) + '\0');
    });
  }
  /** Commands of a page that is gone never get an answer. */
  drop(sessionId, message) {
    for (const [id, w] of this.waiting) if (w.sessionId === sessionId) { this.waiting.delete(id); w.reject(fail('BLOOD_PAGE_GONE', message)); }
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    for (const w of this.waiting.values()) w.reject(fail('BLOOD_BROWSER_GONE', 'The browser has exited'));
    this.waiting.clear(); this.emit('close');
  }
}

export class Daemon {
  constructor(cfg, log) {
    this.cfg = cfg; this.log = log;
    this.spaces = new Map(); this.nextSpace = 1;
    this.pages = new Map(); // targetId -> page
    this.sessions = new Map(); // sessionId -> page
    this.clients = new Set(); this.adopting = new Map(); this.last = Date.now();
    this.viewer = new Viewer(this);
  }

  async start() {
    this.browser = launch(this.cfg, this.log);
    this.browser.child.stderr?.on('data', (d) => this.log(String(d).trim()));
    this.browser.child.on('error', (e) => { this.log(e.message); this.pipe?.close(); });
    this.pipe = new Pipe(this.browser);
    this.pipe.on('event', (m) => this.event(m));
    this.pipe.on('close', () => { this.log('browser exited'); this.shutdown(1); });
    this.version = await this.pipe.send('Browser.getVersion');
    await this.pipe.send('Target.setDiscoverTargets', { discover: true });
    await this.pipe.send('Browser.setDownloadBehavior', { behavior: 'allowAndName', downloadPath: FILES, eventsEnabled: true });
    this.timer = setInterval(() => {
      if (!this.clients.size && !this.spaces.size && Date.now() - this.last > this.cfg.idleMinutes * 60000) this.shutdown(0);
    }, 15000);
  }

  shutdown(code) {
    if (this.stopping) return;
    this.stopping = true; clearInterval(this.timer);
    try { fs.unlinkSync(SOCKET); } catch { /* gone */ }
    this.viewer.close();
    // Closing the browser politely lets it write the profile.
    const end = () => { this.browser?.stop(); setTimeout(() => process.exit(code), 100); };
    if (!this.pipe || this.pipe.closed) return end();
    Promise.race([this.pipe.send('Browser.close').catch(() => {}), new Promise((r) => setTimeout(r, 3000))]).then(() => setTimeout(end, 200));
  }

  event({ method, params, sessionId }) {
    if (sessionId) {
      const page = this.sessions.get(sessionId);
      if (!page) return;
      if (method === 'Page.javascriptDialogOpening') page.dialog = { type: params.type, message: params.message, defaultValue: params.defaultPrompt };
      if (method === 'Page.javascriptDialogClosed') page.dialog = null;
      if (method === 'Inspector.targetCrashed') { page.crashed = true; this.pipe.drop(sessionId, `Page ${page.label} crashed; goto() opens it again`); }
      if (method === 'Page.screencastFrame') return this.viewer.frame(page, params);
      return this.broadcast({ page: page.targetId, method, params });
    }
    if (method === 'Target.targetCreated' && params.targetInfo.type === 'page') return void this.popup(params.targetInfo);
    if (method === 'Target.targetInfoChanged') { const p = this.pages.get(params.targetInfo.targetId); if (p) { p.url = params.targetInfo.url; p.title = params.targetInfo.title; } }
    if (method === 'Target.targetDestroyed') return this.forget(params.targetId);
    if (method.startsWith('Browser.download')) this.broadcast({ page: this.pages.has(params.frameId) ? params.frameId : null, method, params });
  }

  broadcast(ev) { for (const c of this.clients) c.write(JSON.stringify({ ev }) + '\n'); }

  async attach(page) {
    const { sessionId } = await this.pipe.send('Target.attachToTarget', { targetId: page.targetId, flatten: true });
    page.sessionId = sessionId; page.crashed = false; page.dialog = null;
    this.sessions.set(sessionId, page);
    await this.pipe.send('Page.enable', {}, sessionId);
    await this.pipe.send('Page.setLifecycleEventsEnabled', { enabled: true }, sessionId);
    const { width, height } = this.cfg.viewport;
    await this.pipe.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, sessionId);
  }

  add(space, targetId, extra = {}) {
    const page = { label: `p${space.nextPage++}`, space, targetId, url: 'about:blank', title: '', nextRef: 1, openedBy: 'agent', ...extra };
    space.pages.set(page.label, page); this.pages.set(targetId, page);
    return page;
  }

  async open(space) {
    const { targetId } = await this.pipe.send('Target.createTarget', { url: 'about:blank' });
    const page = this.add(space, targetId);
    await this.attach(page);
    return page;
  }

  async popup(info) {
    const opener = this.pages.get(info.openerId);
    if (!opener || this.pages.has(info.targetId)) return;
    const user = opener.space.owner === 'user';
    const page = this.add(opener.space, info.targetId, { url: info.url, opener: opener.label, fresh: true, openedBy: user ? 'user' : 'agent' });
    page.ready = this.attach(page).then(() => this.pipe.send('Target.getTargetInfo', { targetId: page.targetId })).then(({ targetInfo }) => {
      page.url = targetInfo.url || page.url; page.title = targetInfo.title; this.broadcast({ page: opener.targetId, method: 'Lite.popup', params: this.describe(page) }); this.viewer.changed(page.space); })
      .catch((e) => this.log(`popup ${info.targetId}: ${e.message}`));
  }

  forget(targetId) {
    const page = this.pages.get(targetId);
    if (!page) return;
    this.pages.delete(targetId); this.sessions.delete(page.sessionId); page.space.pages.delete(page.label);
    this.pipe.drop(page.sessionId, `Page ${page.label} was closed`);
    this.broadcast({ page: targetId, method: 'Lite.closed', params: {} });
    this.viewer.changed(page.space);
  }

  /** Puts a new target behind the label of a crashed page. */
  async revive(page) {
    const old = page.targetId;
    const { targetId } = await this.pipe.send('Target.createTarget', { url: 'about:blank' });
    this.pages.delete(old); this.sessions.delete(page.sessionId);
    this.pipe.send('Target.closeTarget', { targetId: old }).catch(() => {});
    page.targetId = targetId; this.pages.set(targetId, page);
    await this.attach(page);
  }

  describe(p) { return { label: p.label, targetId: p.targetId, url: p.url, title: p.title, openedBy: p.openedBy, opener: p.opener, crashed: !!p.crashed }; }
  summary(s) { return { id: s.id, name: s.name, ownership: s.owner === 'user' ? 'agentDelegatedToUser' : s.finished ? 'user' : 'agent', pages: [...s.pages.values()].map((p) => this.describe(p)) }; }

  find(ref) {
    const s = [...this.spaces.values()].find((s) => s.name === ref || s.id === ref);
    if (!s) throw fail('BLOOD_SPACE_NOT_FOUND', `No task space ${JSON.stringify(ref)}. Open ones: ${[...this.spaces.values()].map((s) => JSON.stringify(s.name)).join(', ') || 'none'}`);
    return s;
  }
  mine(s) {
    if (s.owner === 'user') throw fail('BLOOD_USER_CONTROL', `The user controls task space ${JSON.stringify(s.name)}. Stop, and wait until they say they are done; then takeOverTaskSpace(name).`);
    return s;
  }
  page(space, label) {
    const p = space.pages.get(label);
    if (!p) throw fail('BLOOD_PAGE_NOT_FOUND', `No Page ${label} in ${JSON.stringify(space.name)}. Open ones: ${[...space.pages.keys()].join(', ') || 'none'}`);
    return p;
  }

  async call(op, a) {
    switch (op) {
      case 'version': return { browser: this.version, kind: this.browser.kind, pid: process.pid };
      case 'stop': setTimeout(() => this.shutdown(0), 20); return {};
      case 'list': return [...this.spaces.values()].map((s) => this.summary(s));
      case 'create': {
        if (typeof a.name !== 'string' || !a.name.trim()) throw fail('BLOOD_ARGUMENT', 'A task space needs a name');
        if ([...this.spaces.values()].some((s) => s.name === a.name)) throw fail('BLOOD_SPACE_NAME_IN_USE', `Task space ${JSON.stringify(a.name)} already exists; continue it with useTaskSpace(), or claimTaskSpace() if it is finished`);
        const s = { id: this.nextSpace++, name: a.name, owner: 'agent', finished: false, pages: new Map(), nextPage: 1 };
        this.spaces.set(s.id, s);
        try { await this.open(s); } catch (e) { this.spaces.delete(s.id); throw e; }
        return this.summary(s);
      }
      case 'use': {
        const s = this.mine(this.find(a.name));
        if (s.finished) throw fail('BLOOD_SPACE_FINISHED', 'This task space is finished; claimTaskSpace() continues it');
        return this.summary(s);
      }
      case 'claim': { const s = this.mine(this.find(a.name)); s.finished = false; return this.summary(s); }
      case 'takeover': { const s = this.find(a.name); this.viewer.end(s); s.owner = 'agent'; s.finished = false; return { ...this.summary(s), userPage: s.userPage }; }
      case 'space': return this.summary(this.find(a.id));
      case 'new': return this.describe(await this.open(this.mine(this.find(a.id))));
      case 'page': { const p = this.page(this.find(a.id), a.label); await p.ready; p.fresh = false; return { ...this.describe(p), dialog: p.dialog }; }
      case 'refs': { const p = this.page(this.mine(this.find(a.id)), a.label); const from = p.nextRef; p.nextRef += a.count; return from; }
      case 'revive': { const p = this.page(this.mine(this.find(a.id)), a.label); if (p.crashed) await this.revive(p); return this.describe(p); }
      case 'close': {
        const p = this.page(this.mine(this.find(a.id)), a.label);
        await this.pipe.send('Target.closeTarget', { targetId: p.targetId }); this.forget(p.targetId); return {};
      }
      case 'handoff': { const s = this.mine(this.find(a.id)); const link = await this.viewer.begin(s, a.label); s.owner = 'user'; return link; }
      case 'finish': {
        const s = this.mine(this.find(a.id));
        for (const p of [...s.pages.values()]) if (a.keep !== 'all' && !a.keep.includes(p.label) && p.openedBy !== 'user') {
          await this.pipe.send('Target.closeTarget', { targetId: p.targetId }).catch(() => {}); this.forget(p.targetId);
        }
        s.finished = true;
        if (!s.pages.size) this.spaces.delete(s.id);
        return this.summary(s);
      }
      case 'cdp': {
        const s = this.mine(this.find(a.id));
        if (a.params?.sessionId) throw fail('BLOOD_ARGUMENT', 'Do not pass sessionId: commands are already bound to their Page');
        if (!a.label) return this.pipe.send(a.method, a.params);
        const p = this.page(s, a.label);
        if (p.crashed) throw fail('BLOOD_PAGE_GONE', `Page ${p.label} crashed; goto() opens it again`);
        s.last = p.label; return this.pipe.send(a.method, a.params, p.sessionId);
      }
      default: throw fail('BLOOD_ARGUMENT', `Unknown operation ${op}`);
    }
  }

  serve(socket) {
    this.clients.add(socket); let rest = '';
    socket.setEncoding('utf8');
    socket.on('data', (d) => {
      rest += d; let at;
      while ((at = rest.indexOf('\n')) >= 0) {
        const { id, op, args } = JSON.parse(rest.slice(0, at)); rest = rest.slice(at + 1); this.last = Date.now();
        this.call(op, args || {}).then((r) => socket.write(JSON.stringify({ id, r: r ?? null }) + '\n'),
          (e) => socket.write(JSON.stringify({ id, e: { message: e.message, code: e.code } }) + '\n'));
      }
    });
    socket.on('error', () => {});
    socket.on('close', () => { this.clients.delete(socket); this.last = Date.now(); });
  }
}

export async function main() {
  prepare();
  const log = (m) => m && console.error(new Date().toISOString(), m);
  const alive = await new Promise((r) => { const s = net.connect(SOCKET, () => { s.destroy(); r(true); }); s.on('error', () => r(false)); });
  if (alive) return;
  try { fs.unlinkSync(SOCKET); } catch { /* none */ }
  const daemon = new Daemon(config(), log);
  let ready; const started = new Promise((r) => { ready = r; });
  const server = net.createServer((s) => started.then(() => daemon.serve(s)));
  // Listening first makes the socket the lock against a second daemon.
  await new Promise((ok, no) => { server.on('error', no); server.listen(SOCKET, ok); });
  fs.chmodSync(SOCKET, 0o600);
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => daemon.shutdown(0));
  try { await daemon.start(); ready(); log('ready'); } catch (e) { log(`failed: ${e.message}`); daemon.shutdown(1); }
}
