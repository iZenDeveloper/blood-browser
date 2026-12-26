// Hand-off: a small page, made for a phone, on which the user drives a space. It exists only while they have control.
import http from 'node:http';
import os from 'node:os';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { INSTALL } from './inject.mjs';
import { HTML } from './viewer-page.mjs';

/** Tailscale's address of this machine: 100.64.0.0/10. */
export const tailscale = (nics = os.networkInterfaces()) => Object.values(nics).flat()
  .find((a) => a?.family === 'IPv4' && /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(a.address))?.address;

const KEYS = { Enter: [13, '\r'], Tab: [9], Backspace: [8], Escape: [27], ArrowLeft: [37], ArrowUp: [38], ArrowRight: [39], ArrowDown: [40], Delete: [46] };

export class Viewer {
  constructor(daemon) { this.d = daemon; this.open = new Map(); }

  async listen() {
    if (this.server) return;
    let host = this.d.cfg.viewHost;
    if (host === 'tailscale') { host = tailscale(); if (!host) throw new Error('viewHost is "tailscale", but this machine has no Tailscale address'); }
    const server = http.createServer((q, r) => this.handle(q, r).catch((e) => { if (!r.headersSent) r.writeHead(e.status || 500, { 'content-type': 'text/plain' }); r.end(e.message); }));
    await new Promise((ok, no) => { server.once('error', no); server.listen(this.d.cfg.viewPort, host, ok); })
      .catch((e) => { throw new Error(`Hand-off page on ${host}:${this.d.cfg.viewPort}: ${e.message}`); });
    server.unref(); this.server = server; this.host = host;
  }

  async begin(space, label) {
    if (!space.pages.size) throw new Error('This space has no Page to hand over');
    await this.listen();
    const v = { space, secret: randomBytes(24).toString('base64url'), label: [label, space.last].find((l) => space.pages.has(l)) || [...space.pages.keys()].at(-1), seq: 0, jpeg: null, waiting: new Set(), size: { ...this.d.cfg.viewport } };
    this.open.set(space.id, v);
    try { await this.watch(v); } catch (e) { this.end(space); throw e; }
    // The secret is in the fragment: browsers send it to nobody.
    return { url: `http://${this.host}:${this.server.address().port}/#${space.id}.${v.secret}` };
  }

  page(v) {
    let p = v.space.pages.get(v.label);
    if (!p) { p = [...v.space.pages.values()].at(-1); if (!p) throw Object.assign(new Error('No page is open'), { status: 409 }); v.label = p.label; }
    return p;
  }
  cdp(v, method, params) { return this.d.pipe.send(method, params, this.page(v).sessionId); }

  async watch(v) {
    if (v.casting) this.d.pipe.send('Page.stopScreencast', {}, v.casting).catch(() => {});
    const p = this.page(v); await p.ready; v.casting = p.sessionId;
    await this.resize(p, v.size);
    if (!p.dialog) {
      const shot = await this.cdp(v, 'Page.captureScreenshot', { format: 'jpeg', quality: 70 });
      this.put(v, Buffer.from(shot.data, 'base64'));
    }
    const { width, height } = v.size;
    await this.cdp(v, 'Page.startScreencast', { format: 'jpeg', quality: 70, maxWidth: width, maxHeight: height, everyNthFrame: 1 });
  }
  async resize(page, { width, height }) {
    if (page.width === width && page.height === height) return;
    [page.width, page.height] = [width, height];
    await this.d.pipe.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, page.sessionId);
  }
  put(v, jpeg) { v.jpeg = jpeg; v.seq++; this.wake(v); }
  wake(v) { for (const f of v.waiting) f(); v.waiting.clear(); }
  frame(page, params) {
    this.d.pipe.send('Page.screencastFrameAck', { sessionId: params.sessionId }, page.sessionId).catch(() => {});
    const v = this.open.get(page.space.id);
    if (v && v.casting === page.sessionId) this.put(v, Buffer.from(params.data, 'base64'));
  }
  changed(space) {
    const v = this.open.get(space.id); if (!v) return;
    if (!space.pages.has(v.label) && space.pages.size) this.watch(v).catch(() => {});
    v.seq++; this.wake(v);
  }

  end(space) {
    const v = this.open.get(space.id); if (!v) return;
    this.open.delete(space.id); space.userPage = v.label;
    this.d.pipe.send('Page.stopScreencast', {}, v.casting).catch(() => {});
    for (const p of space.pages.values()) if (p.width) this.resize(p, this.d.cfg.viewport).catch(() => {});
    this.wake(v);
    if (!this.open.size) this.close();
  }
  close() { this.server?.close(); this.server?.closeIdleConnections(); this.server = null; }

  auth(q) {
    const [id, secret = ''] = String(q.headers['x-view'] || '').split('.');
    const v = this.open.get(Number(id)), a = Buffer.from(secret), b = Buffer.from(v?.secret || '');
    if (!v || a.length !== b.length || !timingSafeEqual(a, b)) throw Object.assign(new Error('This link has ended'), { status: 403 });
    return v;
  }

  async handle(q, r) {
    const url = new URL(q.url, 'http://x');
    const headers = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' };
    if (q.method === 'GET' && url.pathname === '/') {
      r.writeHead(200, { ...headers, 'content-type': 'text/html; charset=utf-8', 'x-frame-options': 'DENY', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src blob:; connect-src 'self'" });
      return r.end(HTML);
    }
    const v = this.auth(q); // a custom header, so other sites can't send these requests
    if (q.method === 'GET' && url.pathname === '/frame') {
      if (Number(url.searchParams.get('after')) === v.seq) await new Promise((f) => { v.waiting.add(f); setTimeout(f, 20000).unref(); });
      if (this.open.get(v.space.id) !== v) throw Object.assign(new Error('This link has ended'), { status: 403 });
      const p = this.page(v);
      r.writeHead(200, { ...headers, 'content-type': 'image/jpeg', 'x-seq': v.seq, 'x-state': encodeURIComponent(JSON.stringify({
        name: v.space.name, url: p.url, label: v.label, dialog: p.dialog, width: v.size.width, height: v.size.height,
        pages: [...v.space.pages.values()].map((p) => ({ label: p.label, title: p.title || p.url })) })) });
      return r.end(v.jpeg);
    }
    if (q.method !== 'POST' || url.pathname !== '/do') throw Object.assign(new Error('Not found'), { status: 404 });
    let body = ''; for await (const c of q) { body += c; if (body.length > 1e5) throw Object.assign(new Error('Too large'), { status: 413 }); }
    const out = await this.act(v, JSON.parse(body));
    r.writeHead(200, { ...headers, 'content-type': 'application/json' }); r.end(JSON.stringify(out || {}));
  }

  async lite(v, expression) {
    const p = this.page(v);
    const { executionContextId } = await this.cdp(v, 'Page.createIsolatedWorld', { frameId: p.targetId, worldName: 'blood-lite' });
    const r = await this.cdp(v, 'Runtime.evaluate', { expression: `${INSTALL};${expression}`, contextId: executionContextId, returnByValue: true });
    return r.result?.value;
  }

  async act(v, a) {
    const p = this.page(v), num = (n) => { if (!Number.isFinite(n)) throw Object.assign(new Error('Bad number'), { status: 400 }); return n; };
    if (p.dialog && !['dialog', 'done', 'page'].includes(a.do)) return {};
    const mouse = (type, extra) => this.cdp(v, 'Input.dispatchMouseEvent', { type, x: num(a.x), y: num(a.y), ...extra });
    switch (a.do) {
      case 'tap': {
        // A native <select> opens a menu no screenshot shows, so its options go to the phone instead.
        const options = await this.lite(v, `__lite.optionsAt(${num(a.x)},${num(a.y)})`).catch(() => null);
        if (options) return { select: options };
        await mouse('mouseMoved');
        for (const type of ['mousePressed', 'mouseReleased']) mouse(type, { button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 }).catch(() => {});
        return {};
      }
      case 'choose': await this.lite(v, `__lite.chooseAt(${num(a.x)},${num(a.y)},${num(a.index)})`); return {};
      case 'scroll': await mouse('mouseWheel', { deltaX: num(a.dx), deltaY: num(a.dy) }); return {};
      case 'text': if (typeof a.text === 'string') await this.cdp(v, 'Input.insertText', { text: a.text }); return {};
      case 'key': {
        const k = KEYS[a.key]; if (!k) return {};
        const e = { key: a.key, code: a.key, windowsVirtualKeyCode: k[0] };
        await this.cdp(v, 'Input.dispatchKeyEvent', { type: k[1] ? 'keyDown' : 'rawKeyDown', text: k[1], ...e });
        await this.cdp(v, 'Input.dispatchKeyEvent', { type: 'keyUp', ...e }); return {};
      }
      case 'go': { const u = /^https?:\/\//i.test(a.url) ? a.url : `https://${a.url}`; await this.cdp(v, 'Page.navigate', { url: new URL(u).href }); return {}; }
      case 'size': {
        const side = (n) => Math.round(Math.min(Math.max(num(n), 280), 2000));
        v.size = { width: side(a.width), height: side(a.height) }; await this.watch(v); return {};
      }
      case 'back': { const h = await this.cdp(v, 'Page.getNavigationHistory'); const to = h.entries.slice(0, h.currentIndex).reverse().find((e) => e.url !== 'about:blank'); if (to) await this.cdp(v, 'Page.navigateToHistoryEntry', { entryId: to.id }); return {}; }
      case 'reload': await this.cdp(v, 'Page.reload'); return {};
      case 'page': if (v.space.pages.has(a.label)) { v.label = a.label; await this.watch(v); } return {};
      case 'dialog': await this.cdp(v, 'Page.handleJavaScriptDialog', { accept: !!a.accept, promptText: a.text }); return {};
      case 'done': { const s = v.space; this.end(s); s.owner = 'agent'; this.d.broadcast({ space: s.id, method: 'Lite.control', params: { label: s.userPage } }); return {}; }
      default: throw Object.assign(new Error('Unknown action'), { status: 400 });
    }
  }
}
