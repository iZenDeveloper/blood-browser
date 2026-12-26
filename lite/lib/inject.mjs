// Runs in an isolated world of each frame: selectors, refs and snapshots. The page's scripts cannot see it.
export function install() {
  if (globalThis.__lite) return;
  const refs = new Map(), byNode = new WeakMap();
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const kids = (n) => {
    if (n.localName === 'slot') { const a = n.assignedNodes({ flatten: true }); if (a.length) return a; }
    return [...(n.shadowRoot || n).childNodes];
  };
  const parent = (n) => n.assignedSlot || n.parentElement || n.getRootNode()?.host || null;
  const all = (root = document) => {
    const out = [];
    const walk = (r) => { for (const e of r.querySelectorAll('*')) { out.push(e); if (e.shadowRoot) walk(e.shadowRoot); } };
    walk(root); if (root.shadowRoot) walk(root.shadowRoot);
    return out;
  };
  const shown = (e) => {
    const s = getComputedStyle(e);
    if (s.display === 'none' || s.visibility === 'hidden' || s.visibility === 'collapse') return false;
    if (s.display === 'contents') return [...e.children].some(shown) || !!clean(e.textContent);
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const INPUT = { button: 'button', submit: 'button', reset: 'button', image: 'button', checkbox: 'checkbox', radio: 'radio', range: 'slider', number: 'spinbutton', search: 'searchbox' };
  const TAG = { button: 'button', summary: 'button', textarea: 'textbox', select: 'combobox', h1: 'heading', h2: 'heading', h3: 'heading', h4: 'heading', h5: 'heading', h6: 'heading',
    nav: 'navigation', main: 'main', header: 'banner', footer: 'contentinfo', aside: 'complementary', form: 'form', dialog: 'dialog', table: 'table', tr: 'row', td: 'cell', th: 'columnheader',
    ul: 'list', ol: 'list', li: 'listitem', p: 'paragraph', img: 'img', iframe: 'iframe', option: 'option', article: 'article', fieldset: 'group', progress: 'progressbar', video: 'video', canvas: 'canvas' };
  const role = (e) => {
    const r = clean(e.getAttribute('role')).split(' ')[0];
    if (r) return r;
    const t = e.localName;
    if (t === 'a' || t === 'area') return e.hasAttribute('href') ? 'link' : '';
    if (t === 'input') return e.type === 'hidden' ? '' : INPUT[e.type] || (e.type === 'file' ? 'button' : 'textbox');
    if (t === 'select' && (e.multiple || e.size > 1)) return 'listbox';
    if (e.isContentEditable && !e.parentElement?.isContentEditable) return 'textbox';
    return TAG[t] || '';
  };
  const textOf = (e) => {
    let s = '';
    for (const n of kids(e)) {
      if (n.nodeType === 3) s += n.data;
      else if (n.nodeType === 1 && !['script', 'style', 'noscript', 'template'].includes(n.localName) && n.getAttribute('aria-hidden') !== 'true')
        s += n.localName === 'img' ? ` ${n.alt} ` : n.localName === 'br' ? ' ' : (getComputedStyle(n).display === 'inline' ? textOf(n) : ` ${textOf(n)} `);
    }
    return s;
  };
  const NAMED = new Set(['button', 'link', 'heading', 'option', 'cell', 'columnheader', 'rowheader', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'checkbox', 'radio', 'switch', 'treeitem', 'tooltip']);
  const name = (e) => {
    const by = e.getAttribute('aria-labelledby');
    if (by) { const s = clean(by.split(/\s+/).map((id) => e.getRootNode().getElementById?.(id)?.textContent || '').join(' ')); if (s) return s; }
    const label = clean(e.getAttribute('aria-label')); if (label) return label;
    if (e.labels?.length) { const s = clean([...e.labels].map((l) => { const c = l.cloneNode(true); for (const x of c.querySelectorAll('input,select,textarea')) x.remove(); return c.textContent; }).join(' ')); if (s) return s; }
    if (e.localName === 'input' && INPUT[e.type] === 'button') return clean(e.value || e.alt || (e.type === 'submit' ? 'Submit' : e.type === 'reset' ? 'Reset' : ''));
    if (e.localName === 'img' || e.localName === 'area') return clean(e.alt || e.title);
    if (NAMED.has(role(e))) { const s = clean(textOf(e)); if (s) return s; }
    return clean(e.getAttribute('title') || e.getAttribute('placeholder'));
  };
  const unquote = (s) => { s = s.trim(); return /^(['"]).*\1$/s.test(s) ? [s.slice(1, -1).replace(/\\(.)/g, '$1'), true] : [s, false]; };
  // The innermost elements whose own text matches, as a person reading the page would point at them.
  const matchText = (raw, within, only) => {
    const [want, exact] = unquote(raw), low = clean(want).toLowerCase();
    const hit = (e) => { const t = clean(e.localName === 'input' ? (INPUT[e.type] === 'button' ? e.value : '') : textOf(e)); return exact || only ? t === clean(want) : t.toLowerCase().includes(low); };
    const found = within.filter((e) => !['html', 'head', 'script', 'style', 'title', 'body'].includes(e.localName) && hit(e));
    return found.filter((e) => !found.some((o) => o !== e && e.contains(o)));
  };
  const ALIAS = { anchor: 'link', table_row: 'row', table_cell: 'cell', unordered_list: 'list', ordered_list: 'list', list_item: 'listitem', image: 'img' };
  const query = (sel) => {
    sel = String(sel).trim();
    const ref = /^(?:@|ref=)(\d+)$/.exec(sel);
    if (ref) { const e = refs.get(+ref[1])?.deref(); return e?.isConnected ? [e] : []; }
    let nth = null; const m = />>\s*nth=(-?\d+)$/.exec(sel); if (m) { nth = +m[1]; sel = sel.slice(0, m.index).trim(); }
    let out;
    if (sel.startsWith('text=')) { const m = matchText(sel.slice(5), all()), seen = m.filter(shown); out = seen.length ? seen : m; }
    else if (/^(xpath=|\/\/)/.test(sel)) {
      const r = document.evaluate(sel.replace(/^xpath=/, ''), document, null, 7, null);
      out = Array.from({ length: r.snapshotLength }, (_, i) => r.snapshotItem(i)).filter((n) => n.nodeType === 1);
    } else if (sel.startsWith('loc=href:')) {
      const h = sel.slice(9), abs = (() => { try { return new URL(h, location).href; } catch { return h; } })();
      out = all().filter((e) => e.localName === 'a' && (e.getAttribute('href') === h || e.href === abs));
    } else if (sel.startsWith('loc=role:')) {
      const p = /^loc=role:([\w-]+)(?:\[name(\*?)=(.+)\])?$/s.exec(sel);
      if (!p) throw new Error(`Bad role selector ${sel}`);
      const want = ALIAS[p[1]] || p[1], n = p[3] && clean(unquote(p[3])[0]);
      out = all().filter((e) => role(e) === want && shown(e) && (n === undefined || (p[2] ? name(e).toLowerCase().includes(n.toLowerCase()) : name(e) === n)));
    } else {
      let css = sel.replace(/^(loc=css:|css=)/, ''), text = null;
      const t = /:(has-text|text-is)\((.*)\)$/s.exec(css); if (t) { text = t; css = css.slice(0, t.index) || '*'; }
      const roots = [document, ...all().filter((e) => e.shadowRoot).map((e) => e.shadowRoot)];
      out = roots.flatMap((r) => [...r.querySelectorAll(css)]);
      if (text) { const w = clean(unquote(text[2])[0]); out = out.filter((e) => { const s = clean(textOf(e)); return text[1] === 'text-is' ? s === w : s.toLowerCase().includes(w.toLowerCase()); }); }
    }
    return nth === null ? out : [out.at(nth)].filter(Boolean);
  };
  const brief = (e) => `<${e.localName}${e.id ? ` id="${e.id}"` : ''}${e.className && typeof e.className === 'string' ? ` class="${e.className.slice(0, 40)}"` : ''}> ${clean(textOf(e)).slice(0, 50)}`.trim();
  const one = (sel) => {
    let es = query(sel);
    if (es.length > 1) { const v = es.filter(shown); if (v.length === 1) es = v; }
    if (!es.length) return { missing: true };
    if (es.length > 1) return { error: `${sel} matches ${es.length} elements: ${es.slice(0, 4).map(brief).join(' | ')}. Use a ref, or add >> nth=N` };
    return { e: es[0] };
  };
  const EDIT = 'input:not([type=button]):not([type=submit]):not([type=reset]):not([type=image]):not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=file]),textarea,[contenteditable]:not([contenteditable=false])';
  const editable = (e) => {
    if (e.matches(EDIT)) return e;
    if (e.isContentEditable) { while (e.parentElement?.isContentEditable) e = e.parentElement; return e; }
    if (e.localName === 'label' && e.control) return e.control;
    const inner = [...e.querySelectorAll(EDIT)]; return inner.length === 1 ? inner[0] : null;
  };
  const mark = (e, take) => { let r = byNode.get(e); if (!r) { r = take(); byNode.set(e, r); refs.set(r, new WeakRef(e)); } return r; };

  globalThis.__lite = {
    count: (sel) => query(sel).length,
    state(sel) { const es = query(sel); return { attached: es.length > 0, visible: es.some(shown) }; },
    rect(sel) { const e = one(sel).e; if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + e.clientLeft, y: r.y + e.clientTop, w: r.width, h: r.height }; },
    scrollTo(sel) { one(sel).e?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }); },
    /** Where to click: scrolled into view, enabled, and on top at that point. */
    point(sel, o = {}) {
      const { e, missing, error } = one(sel);
      if (!e) return { missing, error };
      let t = e;
      if (!shown(e)) return { wait: `${brief(e)} is not visible` };
      if (!o.force && o.enabled !== false && (e.disabled || e.closest?.('fieldset:disabled') || e.getAttribute('aria-disabled') === 'true')) return { wait: `${brief(e)} is disabled` };
      let r = t.getBoundingClientRect();
      if (r.top < 0 || r.left < 0 || r.bottom > innerHeight || r.right > innerWidth) { t.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }); r = t.getBoundingClientRect(); }
      // Text that wraps has gaps in its bounding box.
      const box = getComputedStyle(t).display === 'inline' && !o.position ? [...t.getClientRects()].find((q) => q.width && q.height) || r : r;
      const x = o.position ? r.x + o.position.x : Math.max(box.left, 0) + (Math.min(box.right, innerWidth) - Math.max(box.left, 0)) / 2;
      const y = o.position ? r.y + o.position.y : Math.max(box.top, 0) + (Math.min(box.bottom, innerHeight) - Math.max(box.top, 0)) / 2;
      if (!o.force) {
        let h = document.elementFromPoint(x, y); while (h?.shadowRoot) { const d = h.shadowRoot.elementFromPoint(x, y); if (!d || d === h) break; h = d; }
        let up = h; while (up && up !== t) up = parent(up);
        if (!up && !(h && (t.contains(h) || h.localName === 'label' && h.control === t || t.localName === 'label' && t.control === h))) return { wait: `${h ? brief(h) : 'nothing'} covers ${brief(e)}` };
      }
      return { x, y };
    },
    focus(sel) { const { e, ...r } = one(sel); if (!e) return r; e.focus(); return { ok: true }; },
    /** Focuses a field and selects what it holds. Fields without typing (dates, ranges, colours) are set here. */
    prepare(sel, value, clear) {
      const { e, ...r } = one(sel); if (!e) return r;
      const f = editable(e); if (!f) return { error: `${brief(e)} is not a text field` };
      if (!shown(f)) return { wait: `${brief(f)} is not visible` };
      if (f.disabled || f.readOnly) return { wait: `${brief(f)} is ${f.disabled ? 'disabled' : 'read-only'}` };
      f.scrollIntoView({ block: 'nearest', behavior: 'instant' }); f.focus();
      if (f.localName === 'input' && ['date', 'time', 'datetime-local', 'month', 'week', 'range', 'color'].includes(f.type)) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(f, value);
        f.dispatchEvent(new Event('input', { bubbles: true, composed: true })); f.dispatchEvent(new Event('change', { bubbles: true }));
        return f.value === value ? { done: true } : { error: `${brief(f)} does not accept ${JSON.stringify(value)}` };
      }
      const cur = f.value ?? f.textContent;
      if (f.select) { if (clear) f.select(); else try { f.setSelectionRange(cur.length, cur.length); } catch { /* number, email */ } }
      else { const g = getSelection(), range = document.createRange(); range.selectNodeContents(f); if (!clear) range.collapse(false); g.removeAllRanges(); g.addRange(range); }
      this.field = f; this.before = clear ? '' : cur;
      return { type: true, empty: !cur };
    },
    filled(value) { const f = this.field, v = f.value ?? f.textContent; return { ok: clean(v) === clean(this.before + value), value: v }; },
    select(sel, wanted) {
      const { e, ...r } = one(sel); if (!e) return r;
      const s = e.localName === 'label' ? e.control : e; if (s?.localName !== 'select') return { error: `${brief(e)} is not a <select>; click it and choose instead` };
      if (s.disabled) return { wait: `${brief(s)} is disabled` };
      const list = wanted === null ? [] : [].concat(wanted), opts = [...s.options], pick = new Set();
      for (const w of list) {
        const o = typeof w === 'number' ? opts[w] : typeof w === 'string' ? opts.find((o) => o.value === w) || opts.find((o) => clean(o.label) === clean(w))
          : opts.find((o, i) => (w.value === undefined || o.value === w.value) && (w.label === undefined || clean(o.label) === clean(w.label)) && (w.index === undefined || i === w.index));
        if (!o) return { error: `No option ${JSON.stringify(w)}. Options: ${opts.slice(0, 20).map((o) => clean(o.label)).join(', ')}` };
        if (o.disabled) return { error: `Option ${JSON.stringify(o.label)} is disabled` };
        pick.add(o);
      }
      if (!s.multiple && pick.size > 1) return { error: 'This <select> takes one option' };
      s.focus(); if (!pick.size) s.selectedIndex = -1; else for (const o of opts) o.selected = pick.has(o);
      s.dispatchEvent(new Event('input', { bubbles: true, composed: true })); s.dispatchEvent(new Event('change', { bubbles: true }));
      return { values: [...s.selectedOptions].map((o) => o.value) };
    },
    node(sel) { return one(sel).e || null; },
    iframes(next) { const from = next; return { refs: all().filter((e) => e.localName === 'iframe' || e.localName === 'frame').map((e) => ({ ref: mark(e, () => next++), shown: shown(e) })), used: next - from }; },
    at(x, y) { let h = document.elementFromPoint(x, y); while (h?.shadowRoot) { const d = h.shadowRoot.elementFromPoint(x, y); if (!d || d === h) break; h = d; } return h; },
    optionsAt(x, y) { const e = this.at(x, y); return e?.localName === 'select' && !e.multiple && !e.disabled ? [...e.options].map((o, i) => ({ i, label: clean(o.label), selected: o.selected, disabled: o.disabled })) : null; },
    chooseAt(x, y, i) { const e = this.at(x, y); if (e?.localName !== 'select' || !e.options[i]) return; e.focus(); e.selectedIndex = i; e.dispatchEvent(new Event('input', { bubbles: true, composed: true })); e.dispatchEvent(new Event('change', { bubbles: true })); },
    /** A tree of {role, name, text, ref, …}; plain containers melt into their parents. */
    snapshot({ next, viewport, root, limit = 6000 }) {
      const from = next, take = () => next++; let count = 0, cut = false;
      const inView = (e) => { const r = e.getBoundingClientRect(); return r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth; };
      const ACT = new Set(['button', 'link', 'textbox', 'searchbox', 'combobox', 'listbox', 'checkbox', 'radio', 'switch', 'slider', 'spinbutton', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'treeitem', 'iframe', 'canvas', 'video']);
      const SHOW = { cell: 'table_cell', row: 'table_row', columnheader: 'table_header', listitem: 'list_item', link: 'anchor', img: 'image' };
      // Text runs of one line join, whatever inline elements they came from.
      const put = (out, k) => {
        const last = out.at(-1);
        if (k.role === 'text' && k.inline && last?.role === 'text' && last.inline) { last.name += (last.after || k.before ? ' ' : '') + k.name; last.after = k.after; } else out.push(k);
      };
      const visit = (n, out, pointer) => {
        if (n.nodeType === 3) {
          const t = clean(n.data); if (!t) { const last = out.at(-1); if (n.data && last?.inline) last.after = true; else if (n.data) out.gap = true; return; }
          if (viewport) { const g = document.createRange(); g.selectNode(n); const r = g.getBoundingClientRect(); if (r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) return; }
          return put(out, { role: 'text', name: t, before: /^\s/.test(n.data) || !!out.gap, after: /\s$/.test(n.data), inline: true });
        }
        if (n.nodeType !== 1 || count >= limit) { cut ||= count >= limit; return; }
        const tag = n.localName;
        if (['script', 'style', 'noscript', 'template', 'head', 'meta', 'link'].includes(tag)) return;
        const s = getComputedStyle(n);
        if (s.display === 'none' || n.getAttribute('aria-hidden') === 'true' && !n.contains(document.activeElement)) return;
        const invisible = s.visibility !== 'visible' || s.opacity === '0' && !['input', 'select'].includes(tag);
        const r = role(n), kidsOut = [];
        const clicky = !ACT.has(r) && !pointer && (n.hasAttribute('onclick') || s.cursor === 'pointer' || n.hasAttribute('tabindex') && n.tabIndex >= 0);
        const act = (ACT.has(r) || clicky) && !invisible;
        const field = ['textbox', 'searchbox', 'spinbutton', 'slider'].includes(r) && 'value' in n;
        if (!field && tag !== 'select' && tag !== 'iframe') for (const k of kids(n)) visit(k, kidsOut, pointer || s.cursor === 'pointer');
        for (const k of kidsOut) k.inline &&= s.display === 'inline' || s.display === 'contents';
        if (invisible) { out.push(...kidsOut.filter((k) => k.role !== 'text')); return; }
        if (!kidsOut.length && viewport && !inView(n)) return;
        if (!act && (!r || r === 'none' || r === 'presentation' || r === 'generic' || !kidsOut.length && r !== 'img')) { for (const k of kidsOut) put(out, k); return; }
        if (r === 'img' && !name(n) && !act) return;
        count++;
        const o = { role: SHOW[r] || r || 'clickable', kids: kidsOut };
        if (act) o.ref = mark(n, take);
        if (field) { const v = n.type === 'password' ? (n.value ? '••••' : '') : n.value; if (v) kidsOut.push({ role: 'text', name: v.slice(0, 200) }); }
        if (tag === 'select') for (const p of n.selectedOptions) kidsOut.push({ role: 'text', name: clean(p.label) });
        const nm = name(n), inner = clean(kidsOut.filter((k) => k.role === 'text').map((k) => k.name).join(' '));
        if (nm && nm !== inner && !(NAMED.has(r) && clean(textOf(n)) === nm)) o.name = nm.slice(0, 120);
        const a = o.attrs = [];
        if (n.disabled || n.getAttribute('aria-disabled') === 'true') a.push('disabled');
        const on = (k, p) => { const v = n.getAttribute(`aria-${k}`) ?? (p && n[p] ? 'true' : null); if (v === 'true') a.push(k); };
        if (r === 'checkbox' || r === 'radio' || r === 'switch' || r.startsWith?.('menuitem')) on('checked', 'checked');
        on('selected'); if (n.hasAttribute('aria-expanded')) a.push(n.getAttribute('aria-expanded') === 'true' ? 'expanded' : 'collapsed');
        if (act && n === document.activeElement) a.push('focused');
        if (r === 'link' && n.href) a.push(`url=${n.href.length > 160 ? n.href.slice(0, 157) + '…' : n.href}`);
        if (tag === 'iframe') o.frame = o.ref;
        out.push(o);
      };
      const start = root ? one(root) : { e: document.body || document.documentElement };
      if (!start.e) return start;
      const tree = []; visit(start.e, tree, false);
      return { tree, used: next - from, cut, frameRoot: start.e.localName === 'iframe' ? mark(start.e, take) : 0 };
    },
  };
}
export const INSTALL = `(${install})()`;
