// The API scripts use: task spaces, Pages, mouse and keyboard.
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { SOCKET, LOG, FILES, prepare } from './paths.mjs';
import { INSTALL } from './inject.mjs';

const BIN = fileURLToPath(new URL('../bin/blood-lite.mjs', import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const oops = (message, code) => Object.assign(new Error(message), code && { code });

export class Connection {
  constructor(socket) {
    this.socket = socket; this.id = 0; this.waiting = new Map(); this.listeners = new Set();
    let rest = ''; socket.setEncoding('utf8');
    socket.on('data', (d) => {
      rest += d; let at;
      while ((at = rest.indexOf('\n')) >= 0) {
        const m = JSON.parse(rest.slice(0, at)); rest = rest.slice(at + 1);
        if (m.ev) { for (const f of [...this.listeners]) f(m.ev); continue; }
        const w = this.waiting.get(m.id); this.waiting.delete(m.id);
        m.e ? w.reject(oops(m.e.message, m.e.code)) : w.resolve(m.r);
      }
    });
    const gone = () => { this.gone = true; for (const w of this.waiting.values()) w.reject(oops('The blood-lite daemon has stopped', 'BLOOD_BROWSER_GONE')); this.waiting.clear(); };
    socket.on('close', gone); socket.on('error', gone);
  }
  call(op, args) {
    if (this.gone) return Promise.reject(oops('The blood-lite daemon has stopped', 'BLOOD_BROWSER_GONE'));
    const id = ++this.id;
    return new Promise((resolve, reject) => { this.waiting.set(id, { resolve, reject }); this.socket.write(JSON.stringify({ id, op, args }) + '\n'); });
  }
  on(f) { this.listeners.add(f); return () => this.listeners.delete(f); }
  close() { this.socket.end(); }
}

const dial = () => new Promise((r) => { const s = net.connect(SOCKET, () => r(s)); s.on('error', () => r(null)); });

export async function connect({ start = true } = {}) {
  let s = await dial();
  if (!s) {
    if (!start) return null;
    prepare();
    const from = fs.existsSync(LOG) && fs.statSync(LOG).size < 5e6 ? fs.statSync(LOG).size : 0;
    const log = fs.openSync(LOG, from ? 'a' : 'w', 0o600);
    const child = spawn(process.execPath, [BIN, 'daemon'], { detached: true, stdio: ['ignore', log, log], cwd: os.homedir() });
    let dead = false; child.on('exit', () => { dead = true; }); child.unref(); fs.closeSync(log);
    const until = Date.now() + 15000;
    while (!s && Date.now() < until && !(dead && !(s = await dial()))) { await sleep(25); s ||= await dial(); }
    if (!s) throw oops(`The daemon did not start:\n${fs.readFileSync(LOG, 'utf8').slice(from).slice(-800)}`, 'BLOOD_DAEMON');
    const c = new Connection(s);
    try { await c.call('version'); } catch { throw oops(`The browser did not start:\n${fs.readFileSync(LOG, 'utf8').slice(from).slice(-800)}`, 'BLOOD_DAEMON'); }
    return c;
  }
  return new Connection(s);
}

const VK = { Enter: 13, Tab: 9, Backspace: 8, Escape: 27, Delete: 46, Insert: 45, Home: 36, End: 35, PageUp: 33, PageDown: 34, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Space: 32, Shift: 16, Control: 17, Alt: 18, Meta: 91 };
const PUNCT = { ' ': ['Space', 32], '-': ['Minus', 189], '=': ['Equal', 187], '[': ['BracketLeft', 219], ']': ['BracketRight', 221], '\\': ['Backslash', 220], ';': ['Semicolon', 186], "'": ['Quote', 222], '`': ['Backquote', 192], ',': ['Comma', 188], '.': ['Period', 190], '/': ['Slash', 191] };
const MOD = { Alt: 1, Control: 2, Meta: 4, Shift: 8 };
function keyInfo(name) {
  if (name === 'ControlOrMeta') name = 'Control'; // the engine keeps Linux's shortcuts everywhere
  if (name === 'Space') name = ' ';
  const f = /^F(\d{1,2})$/.exec(name);
  if (f) return { key: name, code: name, vk: 111 + Number(f[1]) };
  if (VK[name]) return { key: name, code: MOD[name] ? `${name}Left` : name, vk: VK[name], text: name === 'Enter' ? '\r' : undefined, mod: MOD[name] };
  if (/^Key[A-Z]$/.test(name)) name = name[3].toLowerCase();
  if (/^Digit\d$/.test(name)) name = name[5];
  if (name.length !== 1) throw oops(`Unknown key ${JSON.stringify(name)}`);
  if (/[a-z]/i.test(name)) return { key: name, code: `Key${name.toUpperCase()}`, vk: name.toUpperCase().charCodeAt(0), text: name };
  if (/\d/.test(name)) return { key: name, code: `Digit${name}`, vk: name.charCodeAt(0), text: name };
  const p = PUNCT[name]; return { key: name, code: p?.[0] || '', vk: p?.[1] || 0, text: name };
}

class Keyboard {
  constructor(page) { this.page = page; this.mods = 0; }
  async down(name) {
    const k = keyInfo(name); if (k.mod) this.mods |= k.mod;
    const shifted = this.mods & 8 && /^[a-z]$/.test(k.key) ? k.key.toUpperCase() : k.key;
    const text = k.text && !(this.mods & 7) ? (k.key === 'Enter' ? '\r' : shifted) : undefined;
    const commands = this.mods === 2 && k.key.toLowerCase() === 'a' ? ['selectAll'] : undefined;
    await this.page.input('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key: shifted, code: k.code, windowsVirtualKeyCode: k.vk, text, unmodifiedText: text, modifiers: this.mods, commands });
  }
  async up(name) {
    const k = keyInfo(name); if (k.mod) this.mods &= ~k.mod;
    await this.page.input('Input.dispatchKeyEvent', { type: 'keyUp', key: k.key, code: k.code, windowsVirtualKeyCode: k.vk, modifiers: this.mods });
  }
  async press(combo) {
    const keys = combo === '+' ? ['+'] : combo.split(/\+(?=.)/);
    for (const k of keys) await this.down(k);
    for (const k of keys.reverse()) await this.up(k);
  }
  async type(text, { delay = 0 } = {}) {
    for (const ch of text) {
      if (ch === '\n') await this.press('Enter'); else if (ch === '\t') await this.press('Tab');
      else if (/^[a-z0-9 ]$/.test(ch) || PUNCT[ch]) await this.press(ch === ' ' ? 'Space' : ch);
      else if (/^[A-Z]$/.test(ch)) { await this.down('Shift'); await this.down(ch); await this.up(ch); await this.up('Shift'); }
      else await this.insertText(ch);
      if (delay) await sleep(delay);
    }
  }
  async insertText(text) { await this.page.input('Input.insertText', { text }); }
  /** Editors get a paste event; a field nobody handles it for gets the text. */
  async paste(data) {
    const { text, html } = typeof data === 'string' ? { text: data } : data;
    const handled = await this.page.evaluate(({ text, html }) => {
      let e = document.activeElement || document.body; while (e.shadowRoot?.activeElement) e = e.shadowRoot.activeElement;
      const d = new DataTransfer(); d.setData('text/plain', text); if (html) d.setData('text/html', html);
      return !e.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true, composed: true }));
    }, { text, html });
    if (!handled) await this.insertText(text);
  }
}

const BUTTONS = { left: 1, right: 2, middle: 4 };
class Mouse {
  constructor(page) { this.page = page; this.x = 0; this.y = 0; this.held = 0; }
  send(type, extra) { return this.page.input('Input.dispatchMouseEvent', { type, x: this.x, y: this.y, modifiers: this.page.keyboard.mods, buttons: this.held, ...extra }); }
  async move(x, y, { steps = 1 } = {}) {
    const [fx, fy] = [this.x, this.y];
    for (let i = 1; i <= steps; i++) { this.x = fx + (x - fx) * i / steps; this.y = fy + (y - fy) * i / steps; await this.send('mouseMoved', { button: this.held & 1 ? 'left' : 'none' }); }
  }
  async down({ button = 'left', clickCount = 1 } = {}) { this.held |= BUTTONS[button]; await this.send('mousePressed', { button, clickCount }); }
  async up({ button = 'left', clickCount = 1 } = {}) { this.held &= ~BUTTONS[button]; await this.send('mouseReleased', { button, clickCount }); }
  async click(x, y, { button = 'left', clickCount = 1, delay = 0 } = {}) {
    return this.page.receipt(async () => {
      await this.move(x, y);
      for (let n = 1; n <= clickCount; n++) { await this.down({ button, clickCount: n }); if (delay) await sleep(delay); await this.up({ button, clickCount: n }); }
    });
  }
  async wheel(dx, dy) { await this.send('mouseWheel', { deltaX: dx, deltaY: dy }); }
}

const source = (fn, arg) => typeof fn === 'function' ? `(${fn})(${arg === undefined ? '' : JSON.stringify(arg)})` : String(fn);
const glob = (g) => new RegExp(`^${g.replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\0').replace(/\*/g, '[^/]*').replace(/\0/g, '.*').replace(/\?/g, '\\?').replace(/\{([^}]*)\}/g, (_, a) => `(${a.split(',').join('|')})`)}$`);
const matches = (m, url) => m instanceof RegExp ? m.test(url) : typeof m === 'function' ? !!m(new URL(url)) : url === m || glob(m).test(url);

export class Page {
  constructor(task, info) { this.task = task; this.label = info.label; this.spaceId = task.spaceId; this.info_ = info; this.keyboard = new Keyboard(this); this.mouse = new Mouse(this); this.log = []; this.worlds = new Map(); this.hooks = new Set(); }
  get c() { return this.task.c; }
  get targetId() { return this.info_.targetId; }
  get openedBy() { return this.info_.openedBy; }

  /** Pages are named by label, so a handle works before anything was asked about it. */
  async ready() {
    if (this.off) return;
    this.opening ||= (async () => {
      const i = await this.c.call('page', { id: this.spaceId, label: this.label });
      this.info_ = i; this.dialog = i.dialog;
      this.off = this.c.on((ev) => this.event(ev));
    })();
    try { await this.opening; } finally { this.opening = null; }
  }
  event({ page, method, params }) {
    if (page !== this.targetId && !(page === null && method?.startsWith('Browser.download'))) return;
    if (method === 'Page.javascriptDialogOpening') this.dialog = { type: params.type, message: params.message, defaultValue: params.defaultPrompt };
    if (method === 'Page.javascriptDialogClosed') this.dialog = null;
    if (method === 'Page.frameNavigated') this.worlds.clear();
    this.log.push({ method, params }); if (this.log.length > 1000) this.log.shift();
    for (const f of [...this.hooks]) f(method, params);
  }
  events() { const e = this.log; this.log = []; return e; }
  async cdp(method, params = {}) { await this.ready(); return this.c.call('cdp', { id: this.spaceId, label: this.label, method, params }); }

  /** Resolves with the first event for which `pick` answers something. */
  hear(pick, timeout, what) {
    let hook, timer;
    const p = new Promise((ok, no) => {
      hook = (m, a) => { let v; try { v = pick(m, a); } catch (e) { return no(e); } if (v !== undefined) ok(v); };
      this.hooks.add(hook); timer = setTimeout(() => no(oops(`Timed out after ${timeout} ms waiting for ${what}`, 'BLOOD_TIMEOUT')), timeout); timer.unref();
    }).finally(() => { this.hooks.delete(hook); clearTimeout(timer); });
    p.catch(() => {}); return p;
  }
  /** A click that opens a dialog is answered only when the dialog closes, so either ends the wait. */
  async input(method, params) {
    await this.ready();
    if (this.dialog) throw this.blocked();
    let hook; const opened = new Promise((r) => { hook = (m) => { if (m === 'Page.javascriptDialogOpening') r(); }; this.hooks.add(hook); });
    const call = this.cdp(method, params); call.catch(() => {});
    try { await Promise.race([call, opened]); } finally { this.hooks.delete(hook); }
  }
  blocked() { return oops(`A ${this.dialog.type} dialog is open: ${JSON.stringify(this.dialog.message)}. Use acceptDialog() or dismissDialog() first`, 'BLOOD_DIALOG'); }
  async receipt(work) {
    await this.ready();
    const popups = [], hook = (m, a) => { if (m === 'Lite.popup') popups.push({ label: a.label, targetId: a.targetId }); };
    this.hooks.add(hook);
    try { await work(); if (!this.dialog) await this.c.call('space', { id: this.spaceId }); } finally { this.hooks.delete(hook); }
    return { ...(popups.length && { popups }), ...(this.dialog && { dialog: this.dialog }) };
  }

  async run(expression, contextId, byValue = true) {
    await this.ready();
    if (this.dialog) throw this.blocked();
    const r = await this.cdp('Runtime.evaluate', { expression, contextId, returnByValue: byValue, awaitPromise: true, userGesture: true });
    if (r.exceptionDetails) { const x = r.exceptionDetails.exception; throw oops(x?.description || x?.value || r.exceptionDetails.text, 'BLOOD_EVALUATE'); }
    return byValue ? r.result.value : r.result;
  }
  async evaluate(fn, arg) { return this.run(source(fn, arg)); }

  /** Calls the injected helper in one frame, installing it when the document is new. */
  async lite(frame, method, ...args) {
    const call = `__lite.${method}(${args.map((a) => JSON.stringify(a) ?? 'undefined').join(',')})`;
    for (let attempt = 0; ; attempt++) {
      try {
        let ctx = this.worlds.get(frame);
        if (!ctx) { ctx = (await this.cdp('Page.createIsolatedWorld', { frameId: frame, worldName: 'blood-lite' })).executionContextId; this.worlds.set(frame, ctx); }
        return await this.run(`(${INSTALL},${call})`, ctx, method !== 'node');
      } catch (e) {
        this.worlds.delete(frame);
        if (attempt > 3 || !/context|navigat/i.test(e.message) || e.code === 'BLOOD_EVALUATE') throw e;
        await sleep(20);
      }
    }
  }
  /** Refs count up for the life of a Page, so one from an old document never names something new. */
  refs(count) { return this.c.call('refs', { id: this.spaceId, label: this.label, count }); }
  /** Every frame with the ref of the <iframe> that holds it. */
  async frames() {
    await this.ready();
    const { frameTree } = await this.cdp('Page.getFrameTree'), out = [{ id: this.targetId, parent: null }];
    if (!frameTree.childFrames?.length) return out;
    const visit = async (tree, parent) => {
      if (!tree.childFrames?.length) return;
      const base = await this.refs(0), { refs, used } = await this.lite(tree.frame.id, 'iframes', base); await this.refs(used);
      for (const { ref, shown } of refs) {
        const o = await this.lite(tree.frame.id, 'node', `@${ref}`); if (!o.objectId) continue;
        const { node } = await this.cdp('DOM.describeNode', { objectId: o.objectId });
        const id = node.frameId || node.contentDocument?.frameId;
        const child = tree.childFrames.find((c) => c.frame.id === id); if (!child) continue;
        const f = { id, parent, ref, shown, url: child.frame.url }; out.push(f); await visit(child, f);
      }
    };
    await visit(frameTree, out[0]); return out;
  }
  async offset(frame, scroll) {
    let x = 0, y = 0;
    const chain = []; for (let f = frame; f.parent; f = f.parent) chain.unshift(f);
    for (const f of chain) { if (scroll) await this.lite(f.parent.id, 'scrollTo', `@${f.ref}`); const r = await this.lite(f.parent.id, 'rect', `@${f.ref}`); if (!r) throw oops('The iframe is gone'); x += r.x; y += r.y; }
    return { x, y };
  }
  /** Runs `method` where the selector matches: the top document first, then frames. */
  async inFrame(sel, method, ...args) {
    await this.ready();
    const top = { id: this.targetId, parent: null }, r = await this.lite(top.id, method, sel, ...args);
    if (!r?.missing) return [r, top];
    for (const f of (await this.frames()).slice(1)) { const q = await this.lite(f.id, method, sel, ...args); if (!q?.missing) return [q, f]; }
    return [r, null];
  }
  async until(sel, timeout, step) {
    const end = performance.now() + timeout; let why, wait = 8;
    for (;;) {
      const r = await step(); if (r.value) return r.value;
      if (r.error) throw oops(r.error, 'BLOOD_SELECTOR');
      why = r.missing ? `${sel} matches nothing${/^(@|ref=)/.test(sel) ? '; the page changed since that snapshot, take a new one' : ''}` : r.wait;
      if (/^(@|ref=)/.test(sel) && r.missing) throw oops(why, 'BLOOD_STALE_REF');
      if (performance.now() > end) throw oops(`${why} (waited ${timeout} ms)`, 'BLOOD_TIMEOUT');
      await sleep(wait); wait = Math.min(wait * 2, 100);
    }
  }
  async locate(sel, { timeout = 3000, ...o } = {}) {
    let prev;
    return this.until(sel, timeout, async () => {
      const [r, f] = await this.inFrame(sel, 'point', o);
      if (r.x === undefined) return r;
      const off = f.parent ? await this.offset(f, true) : { x: 0, y: 0 }, p = f.parent ? (await this.lite(f.id, 'point', sel, o)) : r;
      if (p.x === undefined) return p;
      const at = { x: p.x + off.x, y: p.y + off.y };
      // Two looks in the same place: it isn't moving.
      if (prev && Math.abs(prev.x - at.x) < 1 && Math.abs(prev.y - at.y) < 1 || o.force) return { value: at };
      prev = at; return { wait: `${sel} is moving` };
    });
  }

  async click(sel, o = {}) { const p = await this.locate(sel, o); return this.mouse.click(p.x, p.y, o); }
  async dblclick(sel, o = {}) { return this.click(sel, { ...o, clickCount: 2 }); }
  async hover(sel, o = {}) { const p = await this.locate(sel, { ...o, enabled: false }); await this.mouse.move(p.x, p.y); }
  async dragAndDrop(from, to, o = {}) {
    const a = await this.locate(from, { timeout: o.timeout, position: o.sourcePosition });
    return this.receipt(async () => {
      await this.mouse.move(a.x, a.y); await this.mouse.down();
      const b = await this.locate(to, { timeout: o.timeout, position: o.targetPosition, force: true });
      await this.mouse.move(b.x, b.y, { steps: 8 }); await this.mouse.move(b.x, b.y); await this.mouse.up();
    });
  }
  async focus(sel, { timeout = 3000 } = {}) { await this.until(sel, timeout, async () => { const [r] = await this.inFrame(sel, 'focus'); return r.ok ? { value: true } : r; }); }
  async press(sel, key, o) { await this.focus(sel, o); return this.receipt(() => this.keyboard.press(key)); }
  async fill(sel, value, { clearFirst = true, timeout = 3000 } = {}) {
    value = String(value);
    await this.until(sel, timeout, async () => {
      const [r, f] = await this.inFrame(sel, 'prepare', value, clearFirst);
      if (r.done) return { value: true };
      if (!r.type) return r;
      if (value) await this.keyboard.insertText(value); else if (!r.empty) await this.keyboard.press('Delete');
      if (this.dialog) return { value: true };
      const s = await this.lite(f.id, 'filled', value);
      // Masks reformat what was typed; an untouched field means the page refused it.
      if (!s.ok && value && !s.value) return { error: `${sel} did not take the text` };
      return { value: true };
    });
  }
  async selectOption(sel, value, { timeout = 3000 } = {}) { return this.until(sel, timeout, async () => { const [r] = await this.inFrame(sel, 'select', value); return r.values ? { value: r.values } : r; }); }
  async setInputFiles(sel, files) {
    const names = [].concat(files), o = await this.until(sel, 3000, async () => {
      for (const f of await this.frames()) { const n = await this.lite(f.id, 'node', sel); if (n.objectId) return { value: n }; }
      return { missing: true };
    });
    await this.cdp('DOM.setFileInputFiles', { files: stage(names), objectId: o.objectId });
  }
  async waitForFileChooser({ timeout = 30000 } = {}) {
    await this.ready();
    const seen = this.hear((m, a) => m === 'Page.fileChooserOpened' ? a : undefined, timeout, 'a file chooser');
    await this.cdp('Page.setInterceptFileChooserDialog', { enabled: true });
    try {
      const a = await seen;
      return { isMultiple: () => a.mode === 'selectMultiple', setFiles: async (files) => { await this.cdp('DOM.setFileInputFiles', { files: stage([].concat(files)), backendNodeId: a.backendNodeId }); return this.dialog ? { dialog: this.dialog } : {}; } };
    } finally { await this.cdp('Page.setInterceptFileChooserDialog', { enabled: false }).catch(() => {}); }
  }

  async goto(url, { waitUntil = 'load', timeout = 30000, referer } = {}) {
    await this.ready();
    if (!/^[a-z][\w+.-]*:/i.test(url)) url = `https://${url}`;
    this.info_ = { ...this.info_, ...await this.c.call('revive', { id: this.spaceId, label: this.label }) };
    if (this.dialog) await this.dismissDialog();
    // Blood 0.1.12 can lose the start of a document that arrives while a busy one still stands. Leave that one first.
    const now = await this.url(), rest = (u) => u.split('#')[0];
    if (/^https?:/.test(now) && !(url.includes('#') && rest(now) === rest(url))) await this.navigation(() => this.cdp('Page.navigate', { url: 'about:blank' }), url, 'load', timeout);
    return this.navigation(() => this.cdp('Page.navigate', { url, referrer: referer }), url, waitUntil, timeout);
  }
  async reload({ waitUntil = 'load', timeout = 30000 } = {}) { await this.ready(); return this.navigation(async () => { await this.cdp('Page.reload'); return { any: true }; }, 'the page', waitUntil, timeout); }
  async navigation(start, what, waitUntil, timeout) {
    if (!['commit', 'domcontentloaded', 'load', 'networkidle'].includes(waitUntil)) throw oops(`waitUntil: ${waitUntil}?`);
    const name = { commit: 'commit', domcontentloaded: 'DOMContentLoaded', load: 'load', networkidle: 'networkIdle' }[waitUntil], seen = new Set(); let want;
    const done = this.hear((m, a) => {
      if (m !== 'Page.lifecycleEvent' || a.frameId !== this.targetId || a.name !== name) return;
      seen.add(a.loaderId); return want && (want === true || want === a.loaderId) ? true : undefined;
    }, timeout, `${what} (${waitUntil})`);
    const r = await Promise.race([start(), done.then(() => new Promise(() => {}))]);
    if (r.errorText && !r.isDownload) throw oops(`${what}: ${r.errorText}`, 'BLOOD_NAVIGATION');
    if (r.isDownload || !r.any && !r.loaderId) return; // a download, or only the fragment changed
    want = r.any || r.loaderId;
    if (!seen.has(want) && !(want === true && seen.size)) await done.catch(async (e) => {
      const state = await this.evaluate('document.readyState').catch(() => '');
      if (state) e.message += `. The document is there (readyState ${state}); snapshot() works, or use waitUntil: "domcontentloaded"`;
      throw e;
    });
    this.worlds.clear();
  }
  async waitForFunction(fn, arg, { timeout = 30000, polling = 100 } = {}) {
    const end = performance.now() + timeout, src = source(fn, arg); let wait = Math.min(10, polling), last;
    for (;;) {
      try { if (await this.run(`(async()=>!!(await (${src})))()`)) return true; last = null; }
      catch (e) { if (e.code === 'BLOOD_DIALOG' || e.code === 'BLOOD_USER_CONTROL') throw e; last = e; } // a navigation may be under way
      if (performance.now() > end) throw oops(`waitForFunction timed out after ${timeout} ms${last ? `: ${last.message}` : ''}`, 'BLOOD_TIMEOUT');
      await sleep(wait); wait = Math.min(wait * 2, polling);
    }
  }
  async waitForSelector(sel, { timeout = 30000, state = 'visible' } = {}) {
    if (!['attached', 'detached', 'visible', 'hidden'].includes(state)) throw oops(`state: ${state}?`);
    await this.ready(); const end = performance.now() + timeout; let wait = 10;
    for (;;) {
      let s = { attached: false, visible: false };
      try { for (const f of await this.frames()) { const q = await this.lite(f.id, 'state', sel); s = { attached: s.attached || q.attached, visible: s.visible || q.visible }; if (s.visible) break; }
        if ({ attached: s.attached, detached: !s.attached, visible: s.visible, hidden: !s.visible }[state]) return; }
      catch (e) { if (e.code === 'BLOOD_EVALUATE' || e.code === 'BLOOD_DIALOG' || e.code === 'BLOOD_USER_CONTROL') throw e; }
      if (performance.now() > end) throw oops(`${sel} did not become ${state} within ${timeout} ms`, 'BLOOD_TIMEOUT');
      await sleep(wait); wait = Math.min(wait * 2, 100);
    }
  }
  async waitForURL(want, { timeout = 30000 } = {}) {
    const end = performance.now() + timeout; let url;
    for (;;) { url = await this.url(); if (matches(want, url)) return; if (performance.now() > end) throw oops(`URL is still ${url} after ${timeout} ms`, 'BLOOD_TIMEOUT'); await sleep(30); }
  }
  async waitForLoadState(state = 'load', { timeout = 30000 } = {}) {
    if (state === 'networkidle') {
      await this.ready(); await this.cdp('Network.enable'); const open = new Set(); let last = performance.now();
      const hook = (m, a) => { if (m === 'Network.requestWillBeSent') open.add(a.requestId); else if (m === 'Network.loadingFinished' || m === 'Network.loadingFailed') open.delete(a.requestId); else return; last = performance.now(); };
      this.hooks.add(hook);
      try { await this.waitForLoadState('load', { timeout }); const end = performance.now() + timeout; while (open.size || performance.now() - last < 500) { if (performance.now() > end) throw oops('The network did not go idle', 'BLOOD_TIMEOUT'); await sleep(50); } }
      finally { this.hooks.delete(hook); await this.cdp('Network.disable').catch(() => {}); }
      return;
    }
    const ok = state === 'domcontentloaded' ? 'document.readyState!=="loading"' : 'document.readyState==="complete"';
    await this.waitForFunction(ok, undefined, { timeout });
  }
  async waitForTimeout(ms) { await sleep(ms); }
  waitForEvent(name, { timeout = 30000 } = {}) {
    const start = this.ready();
    if (name === 'popup') { const p = this.hear((m, a) => m === 'Lite.popup' ? a : undefined, timeout, 'a popup').then((i) => this.task.page(i.label)); p.catch(() => {}); return start.then(() => p); }
    if (name === 'dialog') { const p = this.hear((m) => m === 'Page.javascriptDialogOpening' ? this.dialog : undefined, timeout, 'a dialog'); return start.then(() => p); }
    if (name === 'download') {
      const states = new Map(), ends = new Map();
      const watch = (m, a) => { if (m === 'Browser.downloadProgress' && a.state !== 'inProgress') { states.set(a.guid, a.state); ends.get(a.guid)?.(a.state); } };
      this.hooks.add(watch);
      const p = this.hear((m, a) => m === 'Browser.downloadWillBegin' ? a : undefined, timeout, 'a download').then((a) => {
        const end = new Promise((r) => { ends.set(a.guid, r); if (states.has(a.guid)) r(states.get(a.guid)); }), file = path.join(FILES, a.guid);
        const finished = async () => { if (await end !== 'completed') throw oops('The download was canceled or failed', 'BLOOD_DOWNLOAD'); return file; };
        return { url: () => a.url, suggestedFilename: () => a.suggestedFilename, path: finished, failure: async () => await end === 'completed' ? null : 'canceled',
          saveAs: async (to) => { const from = await finished(); await fs.promises.mkdir(path.dirname(to), { recursive: true }); await fs.promises.copyFile(from, to); },
          cancel: () => this.task.cdp('Browser.cancelDownload', { guid: a.guid }), delete: async () => { await end; await fs.promises.rm(file, { force: true }); } };
      });
      p.catch(() => this.hooks.delete(watch)); return start.then(() => p);
    }
    return start.then(() => this.hear((m, a) => m === name ? a : undefined, timeout, name));
  }

  async acceptDialog(text) { return this.answer(true, text); }
  async dismissDialog() { return this.answer(false); }
  async answer(accept, promptText) {
    await this.ready(); if (!this.dialog) throw oops('No dialog is open');
    const closed = this.hear((m) => m === 'Page.javascriptDialogClosed' ? true : undefined, 5000, 'the dialog to close');
    await this.cdp('Page.handleJavaScriptDialog', { accept, promptText }); await closed.catch(() => {}); this.dialog = null;
  }

  async url() { return (await this.task.info(this.label)).url; }
  async title() { return this.evaluate('document.title'); }
  async info() { await this.ready(); if (this.dialog) return { dialog: this.dialog }; return this.evaluate(() => ({ url: location.href, title: document.title, w: innerWidth, h: innerHeight, sx: Math.round(scrollX), sy: Math.round(scrollY), pw: document.documentElement.scrollWidth, ph: document.documentElement.scrollHeight })); }

  async snapshot({ scope = 'only_within_viewport', root } = {}) {
    if (scope === 'subtree' && !root) throw oops('scope "subtree" needs a root');
    await this.ready(); if (this.dialog) return `[${this.label}] A ${this.dialog.type} dialog is open: ${JSON.stringify(this.dialog.message)}`;
    const frames = await this.frames(), viewport = scope === 'only_within_viewport'; let cut = false;
    const read = async (f, root) => {
      const next = await this.refs(0), r = await this.lite(f.id, 'snapshot', { next, viewport: viewport && !f.parent, root });
      if (r.tree) { cut ||= r.cut; await this.refs(r.used); }
      return r;
    };
    const lines = [];
    const print = async (nodes, depth, f) => {
      for (const n of nodes) {
        const quoted = n.name !== undefined && n.name !== '' ? ` ${JSON.stringify(n.name)}` : '', attrs = [...(n.ref ? [`ref=${n.ref}`] : []), ...(n.attrs || [])];
        const only = n.kids?.length === 1 && n.kids[0].role === 'text' && !quoted ? n.kids[0] : null;
        lines.push(`${'  '.repeat(depth)}${n.role}${only ? ` ${JSON.stringify(only.name)}` : quoted}${attrs.length ? ` [${attrs.join(', ')}]` : ''}`);
        if (n.frame) { const c = frames.find((g) => g.parent === f && g.ref === n.frame); if (c) { const r = await read(c); if (r.tree) await print(r.tree, depth + 1, c); } }
        else if (n.kids && !only) await print(n.kids, depth + 1, f);
      }
    };
    let r, at;
    for (const f of root ? frames : [frames[0]]) { r = await read(f, root); at = f; if (!r.missing) break; }
    if (!r.tree) throw oops(r.error || `${root} matches nothing`, 'BLOOD_SELECTOR');
    await print(r.tree, 1, at);
    const i = await this.info();
    const more = viewport ? [i.sy > 0 && `${i.sy}px above`, i.ph - i.h - i.sy > 1 && `${i.ph - i.h - i.sy}px below`].filter(Boolean).join(', ') : '';
    const short = i.url.length > 200 ? `${i.url.slice(0, 199)}…` : i.url;
    return `[${this.label} ${JSON.stringify(i.title)} ${short}]\nroot${more ? ` (more: ${more})` : ''}\n${lines.join('\n')}${cut ? '\n… cut; use scope "subtree" with a root' : ''}`;
  }
  async screenshot({ path: to, fullPage = false, clip } = {}) {
    await this.ready(); if (this.dialog) throw this.blocked();
    let area = clip && { ...clip, scale: 1 };
    if (fullPage && !clip) { const m = await this.cdp('Page.getLayoutMetrics'), s = m.cssContentSize || m.contentSize; area = { x: 0, y: 0, width: s.width, height: s.height, scale: 1 }; }
    const { data } = await this.cdp('Page.captureScreenshot', { format: 'png', ...(area && { clip: area, captureBeyondViewport: true }) });
    to ||= path.join(os.tmpdir(), `blood-lite-${randomUUID().slice(0, 8)}.png`);
    await fs.promises.mkdir(path.dirname(to), { recursive: true }); await fs.promises.writeFile(to, Buffer.from(data, 'base64')); return to;
  }
  async fetch(url, { saveAs, timeout = 30000, ...init } = {}) {
    const r = await this.evaluate(async ({ url, init, timeout, binary }) => {
      const r = await fetch(url, { ...init, signal: AbortSignal.timeout(timeout) }); let body;
      if (binary) { const b = new Uint8Array(await r.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); body = btoa(s); } else body = await r.text();
      return { ok: r.ok, status: r.status, statusText: r.statusText, url: r.url, headers: Object.fromEntries(r.headers), body };
    }, { url, init, timeout, binary: !!saveAs });
    if (saveAs) { await fs.promises.mkdir(path.dirname(saveAs), { recursive: true }); await fs.promises.writeFile(saveAs, Buffer.from(r.body, 'base64')); r.body = undefined; r.path = saveAs; }
    return r;
  }
  async close() { await this.c.call('close', { id: this.spaceId, label: this.label }); this.off?.(); }
}

/** Copies uploads to the directory a containerised browser can read. */
function stage(files) {
  return files.map((f) => { if (!path.isAbsolute(f)) throw oops(`Use an absolute path: ${f}`); const dir = path.join(FILES, `up-${randomUUID()}`); fs.mkdirSync(dir, { mode: 0o700 }); const to = path.join(dir, path.basename(f)); fs.copyFileSync(f, to); return to; });
}

export class TaskSpace {
  constructor(c, s) { this.c = c; this.spaceId = s.id; this.name = s.name; this.state = s; this.handles = new Map(); }
  get ownership() { return this.state.ownership; }
  page(label) { let p = this.handles.get(label); if (!p) { p = new Page(this, this.state.pages.find((q) => q.label === label) || { label }); this.handles.set(label, p); } return p; }
  userPage() { return this.page(this.state.userPage || this.state.pages.at(-1)?.label || 'p1'); }
  async refresh() { return this.state = { ...this.state, ...await this.c.call('space', { id: this.spaceId }) }; }
  async info(label) { const p = (await this.refresh()).pages.find((p) => p.label === label); if (!p) throw oops(`Page ${label} is closed`, 'BLOOD_PAGE_NOT_FOUND'); return p; }
  async pages() { return (await this.refresh()).pages.map((p) => this.page(p.label)); }
  async tabs() { return (await this.refresh()).pages.map((p) => ({ ...p, page: this.page(p.label) })).map(({ page, ...t }) => Object.defineProperty(t, 'page', { value: page })); }
  async newPage() { const i = await this.c.call('new', { id: this.spaceId }); await this.refresh(); return this.page(i.label); }
  async cdp(method, params = {}) { return this.c.call('cdp', { id: this.spaceId, method, params }); }
  async finish({ keep } = {}) {
    if (keep !== 'all' && !Array.isArray(keep)) throw oops('finish() needs keep: an array of Page labels, or "all"');
    this.state = await this.c.call('finish', { id: this.spaceId, keep }); this.closed = !this.state.pages.length;
  }
  /** Gives the user a page to drive the browser from; tell them the address. */
  async handOff({ page } = {}) { const r = await this.c.call('handoff', { id: this.spaceId, label: page?.label || page }); await this.refresh(); console.log(`The user can take over at ${r.url}\nEnd this script, give them that link, and wait until they say they are done.`); return r; }
  async waitForControl({ timeout = 600000 } = {}) {
    const end = Date.now() + timeout;
    while ((await this.refresh()).ownership !== 'agent') { if (Date.now() > end) throw oops('The user still has control', 'BLOOD_TIMEOUT'); await sleep(300); }
  }
}

const HELP = {
  spaces: 'createTaskSpace(name) · useTaskSpace(name) · claimTaskSpace(name) · takeOverTaskSpace(name) · listTaskSpaces()',
  task: 'task.page(label) · pages() · tabs() · newPage() · userPage() · handOff({ page? }) · waitForControl({ timeout? }) · finish({ keep }) · cdp(method, params)',
  page: 'goto(url, { waitUntil?, timeout? }) · reload() · snapshot({ scope?, root? }) · screenshot({ path?, fullPage?, clip? }) · evaluate(fn, arg) · click(sel, { button?, clickCount?, position?, force?, timeout? }) · dblclick · hover · fill(sel, text, { clearFirst? }) · press(sel, key) · focus · selectOption(sel, value) · dragAndDrop(from, to) · setInputFiles(sel, files) · waitForFileChooser() · waitForSelector(sel, { state? }) · waitForFunction(fn, arg, { timeout? }) · waitForURL · waitForLoadState · waitForEvent("popup" | "download" | "dialog") · acceptDialog(text?) · dismissDialog() · fetch(url, { saveAs? }) · url() · title() · info() · events() · cdp(method, params) · close()',
  mouse: 'page.mouse: move(x, y, { steps? }) · click(x, y) · down() · up() · wheel(dx, dy)',
  keyboard: 'page.keyboard: press("ControlOrMeta+A") · type(text) · insertText(text) · paste(text | { text, html }) · down(key) · up(key)',
  selectors: '@21 or ref=21 · text=… · text="exact" · loc=css:… or CSS · loc=role:button[name="Save"] · loc=href:/path · xpath=… · :has-text("…") · >> nth=N',
};

export async function api() {
  const c = await connect(), used = new Map();
  const space = async (op, name) => { const t = new TaskSpace(c, await c.call(op, { name })); used.set(t.spaceId, t); return t; };
  const globals = {
    createTaskSpace: (name) => space('create', name), useTaskSpace: (name) => space('use', name),
    claimTaskSpace: (name) => space('claim', name), takeOverTaskSpace: (name) => space('takeover', name),
    listTaskSpaces: () => c.call('list'), help: async (topic) => { console.log(HELP[topic] || Object.values(HELP).join('\n\n')); },
  };
  const report = async () => {
    const open = new Map((await c.call('list')).map((s) => [s.id, s]));
    return `[${[...used.values()].map((t) => {
      const s = open.get(t.spaceId); if (!s) return `${t.spaceId} ${JSON.stringify(t.name)} closed`;
      const state = { agent: 'ready', user: 'finished', agentDelegatedToUser: 'user_control' }[s.ownership];
      return `${s.id} ${JSON.stringify(s.name)} ${state}: ${s.pages.map((p) => `${p.label} ${JSON.stringify((p.title || p.url).slice(0, 80))}${p.openedBy === 'user' ? ' (user)' : ''}${p.opener && !t.handles.has(p.label) ? ` (new from ${p.opener})` : ''}${p.crashed ? ' (crashed)' : ''}`).join(', ')}`;
    }).join('; ')}]`;
  };
  return { c, globals, report, used };
}
