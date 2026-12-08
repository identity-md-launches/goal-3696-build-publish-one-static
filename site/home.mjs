// appcaster home: "apps to play with" strip + one feed across all imd apps.
// Read-only. No wallet, no balances, no prices, no transactions.
// All chain text is written with text nodes, never as HTML.

import { mintImageSrc, fillMint, textCard, createMintLoader } from './mint-picture.mjs';

export { mintImageSrc };
export const ZERO = '0x0000000000000000000000000000000000000000';
export const HIDDEN = new Set(['Approval', 'ApprovalForAll', 'Transfer']);
const WEEK = 7 * 24 * 60 * 60;
const ADDR = /^0x[0-9a-fA-F]{40}$/;
const TX = /^0x[0-9a-fA-F]{64}$/;

export function shortAddr(a) {
  const s = String(a ?? '').toLowerCase();
  return ADDR.test(s) ? `${s.slice(0, 6)}…${s.slice(-4)}` : s;
}

// names: optional map address -> ENS name that was already checked both ways
// (reverse and forward agree). Anything else is shown shortened.
export function walletLabel(addr, names) {
  const a = String(addr ?? '').toLowerCase();
  const n = names && typeof names === 'object' ? names[a] : null;
  return typeof n === 'string' && /^[a-z0-9-]+(\.[a-z0-9-]+)*\.eth$/i.test(n) ? n : shortAddr(a);
}

// Only http(s) links (or relative paths for bundled images). Returns null otherwise.
export function safeUrl(u, { relative = false } = {}) {
  if (typeof u !== 'string') return null;
  const s = u.trim();
  if (!s || /[\s<>"'`\\]/.test(s)) return null;
  if (/^https?:\/\/[^/]/i.test(s)) return s;
  if (relative && !/^[a-z][a-z0-9+.-]*:/i.test(s) && !s.startsWith('//')) return s;
  return null;
}

export function txUrl(tx) {
  return typeof tx === 'string' && TX.test(tx) ? `https://etherscan.io/tx/${tx.toLowerCase()}` : null;
}

export function isAddress(a) { return typeof a === 'string' && ADDR.test(a); }

export function isMint(ev) {
  return ev?.event === 'Transfer' && String(ev?.args?.from ?? '').toLowerCase() === ZERO;
}

export function appName(apps, addr) {
  const a = apps?.[addr];
  return (a && typeof a.name === 'string' && a.name.trim()) ? a.name.trim() : shortAddr(addr);
}

function argValue(v, names) {
  if (v == null) return '';
  if (Array.isArray(v)) return v.map((x) => argValue(x, names)).join(', ');
  if (typeof v === 'object') return '';
  const s = String(v);
  return ADDR.test(s) ? walletLabel(s, names) : s;
}

// Fill "{field}" placeholders. Result is plain text; caller writes it as a text node.
export function fillTemplate(tpl, ev, apps, names) {
  const person = walletLabel(ev.person || ev.app, names);
  const app = appName(apps, ev.app);
  let missing = false;
  const out = String(tpl).replace(/\{([A-Za-z0-9_]+)\}/g, (_, k) => {
    if (k === 'person') return person;
    if (k === 'app') return app;
    if (k === 'id' || k === 'tokenId') { if (ev.tokenId != null) return String(ev.tokenId); }
    const args = ev.args || {};
    if (Object.prototype.hasOwnProperty.call(args, k)) return argValue(args[k], names);
    missing = true;
    return '';
  });
  return missing ? null : out;
}

export function describeEvent(ev, apps, names) {
  const app = appName(apps, ev.app);
  const person = walletLabel(ev.person || ev.app, names);
  if (isMint(ev)) {
    const id = ev.tokenId ?? ev.args?.tokenId ?? ev.args?.id;
    return id != null ? `${person} minted ${app} #${id}` : `${person} minted ${app}`;
  }
  const tpl = apps?.[ev.app]?.templates?.[ev.event];
  if (typeof tpl === 'string' && tpl) {
    const filled = fillTemplate(tpl, ev, apps, names);
    if (filled) return filled;
  }
  return `${person} · ${ev.event || 'event'} · ${app}`;
}

export function isWish(ev, apps) {
  const tpl = apps?.[ev.app]?.templates?.[ev.event];
  return /wish/i.test(String(ev.event || '')) || (typeof tpl === 'string' && /\bwish/i.test(tpl));
}

export function num(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && /^\d+$/.test(v)) return Number(v);
  return null;
}

// Visible events: drop approvals and non-mint transfers.
export function visibleEvents(events) {
  return (Array.isArray(events) ? events : []).filter((ev) =>
    ev && typeof ev === 'object' && isAddress(ev.app) && (!HIDDEN.has(ev.event) || isMint(ev)));
}

// Contracts grouped by launch: one group per launchNumber (an app without one is its own group).
// The group's lead contract is the one with a site, then a screenshot, then the earliest deployed.
export function launchGroups(apps) {
  const groups = new Map();
  for (const [k, a] of Object.entries(apps || {})) {
    if (!isAddress(k) || !a || typeof a !== 'object') continue;
    const addr = k.toLowerCase();
    const n = num(a.launchNumber);
    const key = n != null ? `launch:${n}` : `addr:${addr}`;
    if (!groups.has(key)) groups.set(key, { key, launchNumber: n, contracts: [] });
    groups.get(key).contracts.push(addr);
  }
  const score = (addr) => { const a = apps[addr] || apps[addr.toLowerCase()] || {}; return (safeUrl(a.siteUrl) ? 2 : 0) + (a.previewUrl ? 1 : 0); };
  for (const g of groups.values()) {
    const at = (addr) => (apps[addr] || {});
    g.contracts.sort((x, y) => (score(y) - score(x)) ||
      ((num(at(x).launchBlock) ?? Infinity) - (num(at(y).launchBlock) ?? Infinity)) || (x < y ? -1 : x > y ? 1 : 0));
    g.lead = g.contracts[0];
  }
  return [...groups.values()];
}

const pickApp = (apps, contracts, fn) => { for (const c of contracts) { const v = fn(apps[c] || {}); if (v != null && v !== '') return v; } return null; };

// One "new app" item per launch (not per contract) plus visible events, newest first.
export function buildFeed(apps, events) {
  const items = [];
  const byAddr = {};
  for (const [k, a] of Object.entries(apps || {})) if (isAddress(k) && a && typeof a === 'object') byAddr[k.toLowerCase()] = a;
  for (const g of launchGroups(byAddr)) {
    const a = byAddr[g.lead];
    const blocks = g.contracts.map((c) => num(byAddr[c].launchBlock)).filter((b) => b != null);
    const times = g.contracts.map((c) => num(byAddr[c].launchTime)).filter((t) => t != null);
    items.push({ kind: 'launch', app: g.lead, contracts: g.contracts,
      block: blocks.length ? Math.max(...blocks) : null, logIndex: -1,
      time: times.length ? Math.max(...times) : null,
      tx: (typeof a.launchTx === 'string' && TX.test(a.launchTx)) ? a.launchTx : pickApp(byAddr, g.contracts, (x) => (typeof x.launchTx === 'string' && TX.test(x.launchTx) ? x.launchTx : null)),
      launchNumber: g.launchNumber });
  }
  for (const ev of visibleEvents(events)) {
    items.push({ kind: 'event', ...ev, app: ev.app.toLowerCase(), block: num(ev.block),
      logIndex: num(ev.logIndex) ?? 0, time: num(ev.time) });
  }
  // Newest first by block (then log index); by time when a block is missing;
  // items with neither go last, in their original order.
  items.forEach((it, i) => { it.order = i; });
  items.sort((x, y) => {
    if (x.block != null && y.block != null) return (y.block - x.block) || (y.logIndex - x.logIndex) || (x.order - y.order);
    if (x.time != null && y.time != null) return (y.time - x.time) || (x.order - y.order);
    const kx = x.block != null || x.time != null; const ky = y.block != null || y.time != null;
    if (kx !== ky) return kx ? -1 : 1;
    return x.order - y.order;
  });
  return items;
}

// Apps to play with: one card per launch and site (contracts of one launch that share a site
// are one playable app). Ranked by visible events (approvals and plain transfers hidden) in the
// last 7 days across all of the card's contracts, then newest launch first.
export function rankApps(apps, events, now = Math.floor(Date.now() / 1000)) {
  const counts = {};
  for (const ev of visibleEvents(events)) {
    const t = num(ev.time);
    const a = ev.app.toLowerCase();
    if (t != null && t >= now - WEEK && t <= now + 3600) counts[a] = (counts[a] || 0) + 1;
  }
  const byAddr = {};
  for (const [k, a] of Object.entries(apps || {})) if (isAddress(k) && a && typeof a === 'object') byAddr[k.toLowerCase()] = a;
  const cards = [];
  for (const g of launchGroups(byAddr)) {
    const bySite = new Map();
    for (const c of g.contracts) {
      const site = safeUrl(byAddr[c].siteUrl);
      if (!site) continue;
      const key = site.replace(/\/+$/, '').toLowerCase();
      if (!bySite.has(key)) bySite.set(key, []);
      bySite.get(key).push(c);
    }
    // contracts of the launch without a site of their own count toward its first (lead) card
    const siteless = g.contracts.filter((c) => !safeUrl(byAddr[c].siteUrl));
    let first = true;
    for (const contracts of bySite.values()) {
      const lead = contracts[0];
      const counted = first ? [...contracts, ...siteless] : contracts;
      first = false;
      const app = { ...byAddr[lead] };
      if (!(typeof app.description === 'string' && app.description.trim())) {
        app.description = pickApp(byAddr, contracts, (x) => (typeof x.description === 'string' && x.description.trim() ? x.description : null));
      }
      if (!app.previewUrl) app.previewUrl = pickApp(byAddr, contracts, (x) => x.previewUrl || null);
      const recent = counted.reduce((n, c) => n + (counts[c] || 0), 0);
      cards.push({ addr: lead, app, recent, contracts });
    }
  }
  return cards.sort((x, y) => (y.recent - x.recent) ||
    ((num(y.app.launchNumber) ?? 0) - (num(x.app.launchNumber) ?? 0)) || (x.addr < y.addr ? -1 : x.addr > y.addr ? 1 : 0));
}

export function timeText(t, now = Math.floor(Date.now() / 1000)) {
  const s = num(t);
  if (s == null) return 'time unknown';
  const d = now - s;
  if (d < 0) return new Date(s * 1000).toISOString().slice(0, 10);
  if (d < 60) return 'just now';
  if (d < 3600) return `${Math.floor(d / 60)}m ago`;
  if (d < 86400) return `${Math.floor(d / 3600)}h ago`;
  if (d < 30 * 86400) return `${Math.floor(d / 86400)}d ago`;
  return new Date(s * 1000).toISOString().slice(0, 10);
}

// ---------- DOM ----------

export function h(doc, tag, attrs, ...kids) {
  const el = doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v; else el.setAttribute(k, String(v));
  }
  for (const k of kids) {
    if (k == null || k === false) continue;
    el.appendChild(typeof k === 'string' ? doc.createTextNode(k) : k);
  }
  return el;
}

export function link(doc, href, text, cls, external) {
  return h(doc, 'a', { href, class: cls, ...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {}) }, text);
}

export function img(doc, src, alt, cls) {
  return h(doc, 'img', { src, alt, class: cls, loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
}

export function previewOf(addr, app, media) {
  const m = media?.[`preview:${addr}`];
  return safeUrl(m?.src, { relative: true }) || safeUrl(app?.previewUrl, { relative: true });
}

export function nameTile(doc, name) {
  return h(doc, 'div', { class: 'tile', 'aria-hidden': 'true' }, h(doc, 'span', null, name));
}

function appCard(doc, { addr, app, recent, contracts }, media) {
  const name = appName({ [addr]: app }, addr);
  let src = previewOf(addr, app, media);
  for (const c of contracts || []) { if (src) break; src = previewOf(c, null, media); }
  const site = safeUrl(app.siteUrl);
  const line = typeof app.description === 'string' && app.description.trim() ? app.description.trim() : null;
  return h(doc, 'li', { class: 'card' },
    h(doc, 'a', { href: `#/app/${addr}`, class: 'shot' }, src ? img(doc, src, `screenshot of ${name}`) : nameTile(doc, name)),
    h(doc, 'div', { class: 'card-body' },
      link(doc, `#/app/${addr}`, name, 'name'),
      line ? h(doc, 'p', { class: 'line' }, line) : null,
      h(doc, 'div', { class: 'card-foot' },
        h(doc, 'span', { class: 'label' }, recent ? `${recent} this week` : 'quiet this week'),
        link(doc, site, 'open', 'btn', true))));
}

export function mintId(ev) {
  const id = ev?.tokenId ?? ev?.args?.tokenId ?? ev?.args?.id;
  return id != null && /^\d+$/.test(String(id)) ? String(id) : null;
}

// The loader start() sets up in the browser (live.mjs mintMedia, deduplicated, bounded).
let defaultLoader = null;
export function setMintLoader(l) { defaultLoader = l || null; }

// A mint's picture: the whole image (bundled, https or bounded data:image) or a square
// plain-text card, also when the image fails. Only an NFT mint (with a token id) gets one.
// Uncached ones show their label card at once and are looked up when they enter view.
// ctx: {loader?, eager?, onMedia?(key, m)}
export function mintPicture(doc, ev, apps, media, ctx = {}) {
  const id = mintId(ev);
  if (id == null) return null;
  const app = String(ev.app).toLowerCase();
  const key = `mint:${app}:${id}`;
  const label = `${appName(apps, app)} #${id}`;
  const m = media?.[key];
  if (m && typeof m === 'object') {
    const fig = doc.createElement('figure');
    fillMint(fig, m, { label, eager: Boolean(ctx.eager) });
    return fig;
  }
  const fig = textCard(doc, null, label);
  fig.className = 'pic textcard pending';
  const loader = ctx.loader === undefined ? defaultLoader : ctx.loader;
  if (loader && typeof loader.watch === 'function') {
    loader.watch(fig, app, id, (got) => {
      if (got && typeof got === 'object') {
        if (typeof ctx.onMedia === 'function') ctx.onMedia(key, got);
        fillMint(fig, got, { label });
      } else {
        fig.className = 'pic textcard';
      }
    });
  }
  return fig;
}

export function feedItem(doc, it, apps, media, names, now, ctx = {}) {
  const app = apps?.[it.app];
  const name = appName(apps, it.app);
  const site = safeUrl(app?.siteUrl);
  const tx = txUrl(it.tx);
  let pic = null; let sentence; let cls = 'item'; let contractLinks = [];
  if (it.kind === 'launch') {
    sentence = `new app: ${name}`;
    cls += ' launch';
    const src = previewOf(it.app, app, media);
    pic = h(doc, 'figure', { class: 'pic' }, src ? img(doc, src, `screenshot of ${name}`) : nameTile(doc, name));
    if (Array.isArray(it.contracts) && it.contracts.length > 1) {
      sentence += ` · ${it.contracts.length} contracts`;
      contractLinks = it.contracts.map((c) => link(doc, `#/app/${c}`, appName(apps, c), 'btn contract'));
    }
  } else {
    sentence = describeEvent(it, apps, names);
    if (isMint(it)) { cls += ' mint'; pic = mintPicture(doc, it, apps, media, ctx); }
    if (isWish(it, apps)) cls += ' wish';
  }
  const person = it.kind === 'event' ? (it.person || it.app) : null;
  return h(doc, 'li', { class: cls },
    h(doc, 'div', { class: 'meta' },
      link(doc, `#/app/${it.app}`, name, 'name'),
      h(doc, 'span', { class: 'label', title: it.block != null ? `block ${it.block}` : 'block unknown' }, timeText(it.time, now))),
    pic,
    h(doc, 'p', { class: 'sentence' }, sentence),
    h(doc, 'div', { class: 'links' },
      person && isAddress(person) ? link(doc, `#/profile/${person.toLowerCase()}`, walletLabel(person, names), 'btn') : null,
      link(doc, `#/app/${it.app}`, 'app', 'btn'),
      ...contractLinks,
      site ? link(doc, site, 'site', 'btn', true) : null,
      tx ? link(doc, tx, 'tx', 'btn', true) : null));
}

export function etherscanAddr(a) {
  return isAddress(a) ? `https://etherscan.io/address/${a.toLowerCase()}` : null;
}

// The status line every page shows; 'try again' once live data (or the snapshot) failed.
export function statusBar(doc, st, onRetry) {
  if (!st || !st.text) return null;
  const bar = h(doc, 'div', { class: `status ${st.state || ''}`, role: 'status' }, h(doc, 'span', null, String(st.text)));
  if (st.state === 'error' && typeof onRetry === 'function') {
    const b = h(doc, 'button', { type: 'button', class: 'btn retry' }, 'try again');
    b.addEventListener('click', () => onRetry());
    bar.appendChild(b);
  }
  return bar;
}

// written.json (contract -> {description, siteUrl, templates}) laid over apps.json.
// Only plain strings are taken; unknown contracts are ignored.
export function overlayWritten(apps, written) {
  const out = { ...(apps || {}) };
  if (!written || typeof written !== 'object' || Array.isArray(written)) return out;
  for (const [k, w] of Object.entries(written)) {
    const addr = String(k).toLowerCase();
    if (!isAddress(addr) || !out[addr] || !w || typeof w !== 'object') continue;
    const a = { ...out[addr] };
    if (typeof w.description === 'string' && w.description.trim()) a.description = w.description.trim();
    if (typeof w.siteUrl === 'string' && safeUrl(w.siteUrl)) a.siteUrl = w.siteUrl.trim();
    if (w.templates && typeof w.templates === 'object' && !Array.isArray(w.templates)) {
      const t = { ...(a.templates && typeof a.templates === 'object' ? a.templates : {}) };
      for (const [ev, tpl] of Object.entries(w.templates)) if (typeof tpl === 'string' && tpl.trim()) t[ev] = tpl;
      a.templates = t;
    }
    out[addr] = a;
  }
  return out;
}

// renderHome(root, {apps, events, media, names?, now?, status?, onRetry?, mintLoader?, onMedia?, eagerMints?})
// mintLoader: createMintLoader(...) for mints with no cached picture (default: the one start() set).
// status: {state: 'snapshot'|'live'|'loading'|'error', text}
export function renderHome(root, opts = {}) {
  const doc = root.ownerDocument;
  const apps = opts.apps && typeof opts.apps === 'object' ? opts.apps : {};
  const events = Array.isArray(opts.events) ? opts.events : [];
  const media = opts.media && typeof opts.media === 'object' ? opts.media : {};
  const names = opts.names || null;
  const now = opts.now ?? Math.floor(Date.now() / 1000);
  const limit = opts.limit ?? 200;

  const ranked = rankApps(apps, events, now);
  const strip = h(doc, 'section', { class: 'strip', 'aria-label': 'apps to play with' },
    h(doc, 'h2', { class: 'strip-title' }, 'apps to play with'));
  if (ranked.length) {
    const ul = h(doc, 'ul', { class: 'cards' });
    for (const r of ranked) ul.appendChild(appCard(doc, r, media));
    strip.appendChild(ul);
  } else {
    strip.appendChild(h(doc, 'p', { class: 'empty' }, 'no apps with a site yet'));
  }

  const feed = buildFeed(apps, events);
  const sec = h(doc, 'section', { class: 'feed', 'aria-label': 'feed' });
  const bar = statusBar(doc, opts.status, opts.onRetry);
  if (bar) sec.appendChild(bar);
  if (feed.length) {
    const ol = h(doc, 'ol', { class: 'items' });
    // The first few mint pictures load at once; later art is lazy (and looked up as it nears view).
    let mints = 0;
    const eagerMints = opts.eagerMints ?? 3;
    for (const it of feed.slice(0, limit)) {
      const nft = it.kind === 'event' && isMint(it) && mintId(it) != null;
      const ctx = { loader: opts.mintLoader, onMedia: opts.onMedia, eager: nft && mints < eagerMints };
      if (nft) mints++;
      ol.appendChild(feedItem(doc, it, apps, media, names, now, ctx));
    }
    sec.appendChild(ol);
    if (feed.length > limit) sec.appendChild(h(doc, 'p', { class: 'empty' }, `showing the newest ${limit} of ${feed.length}`));
  } else {
    sec.appendChild(h(doc, 'p', { class: 'empty' }, 'nothing in the feed yet'));
  }
  root.replaceChildren(strip, sec);
  return { apps: ranked.length, items: feed.length, launches: feed.filter((i) => i.kind === 'launch').length };
}

// ---------- startup (browser only) ----------

async function getJson(paths) {
  for (const p of paths) {
    try {
      const r = await fetch(p, { cache: 'no-cache' });
      if (r.ok) return await r.json();
    } catch { /* try next */ }
  }
  return null;
}

function mergeEvents(a, b) {
  const seen = new Map();
  for (const ev of [...a, ...b]) if (ev) seen.set(`${ev.block}:${ev.tx}:${ev.logIndex}:${ev.app}`, ev);
  return [...seen.values()];
}

// Integration points. Sibling modules register on window.appcaster in any load order:
//  - views.mjs sets appcaster.route(hash, root, state) -> true when it drew the page;
//  - live.mjs sets appcaster.live(state) -> {apps?, events?, media?, names?} for newer blocks.
// home.mjs never imports them, so a missing live.mjs (404) leaves the page working on the snapshot.
// A module that registers after start() is picked up through a setter (or at DOMContentLoaded,
// which fires only after every deferred module script has run).
export async function start(root, win = globalThis) {
  const ns = (win.appcaster && typeof win.appcaster === 'object') ? win.appcaster : (win.appcaster = {});
  const cur = () => ((win.appcaster && typeof win.appcaster === 'object') ? win.appcaster : ns);
  const state = { apps: {}, events: [], media: {}, names: null, status: { state: 'loading', text: 'loading snapshot…' } };
  let ready = false; let liveTried = false; let inflight = null;
  const draw = () => {
    const hash = String(win.location?.hash || '');
    const route = cur().route;
    if (hash && hash !== '#' && hash !== '#/' && typeof route === 'function') {
      try { if (route(hash, root, state) === true) return; } catch { /* fall back to home */ }
    }
    renderHome(root, { ...state, onRetry: refresh });
  };
  function refresh() {
    if (!inflight) inflight = doRefresh().finally(() => { inflight = null; });
    return inflight;
  }
  async function doRefresh() {
    if (!state.loaded) { await loadSnapshot(); draw(); }
    const live = cur().live;
    if (typeof live !== 'function') return;
    liveTried = true;
    state.status = { state: 'loading', text: `showing snapshot${state.snapTo != null ? ` to block ${state.snapTo}` : ''} · reading newer blocks…` };
    draw();
    try {
      const fresh = await live(state);
      if (fresh?.apps && typeof fresh.apps === 'object') state.apps = { ...state.apps, ...fresh.apps };
      if (state.written) state.apps = overlayWritten(state.apps, state.written);
      if (Array.isArray(fresh?.events)) state.events = mergeEvents(state.events, fresh.events);
      if (fresh?.media && typeof fresh.media === 'object') state.media = { ...state.media, ...fresh.media };
      if (fresh?.names && typeof fresh.names === 'object') state.names = { ...(state.names || {}), ...fresh.names };
      state.status = { state: 'live', text: 'live' };
    } catch {
      state.status = { state: 'error', text: `live data failed · showing the snapshot${state.snapTo != null ? ` to block ${state.snapTo}` : ''}` };
    }
    draw();
  }
  state.retry = refresh;
  // Uncached NFT mints: live.mjs mintMedia, looked up once each, a few at a time, as they enter view.
  // The snapshot is drawn first and never waits for this.
  if (!defaultLoader && win.document) {
    const loadLive = typeof win.appcaster?.loadLive === 'function' ? win.appcaster.loadLive : () => import('./live.mjs');
    setMintLoader(createMintLoader({
      concurrency: 3,
      Observer: win.IntersectionObserver,
      load: async (app, id) => {
        const mod = await loadLive();
        if (!mod || typeof mod.mintMedia !== 'function') return null;
        const f = typeof mod.timedFetch === 'function' ? mod.timedFetch(win.fetch?.bind(win) || globalThis.fetch, 20000) : undefined;
        const got = await mod.mintMedia(app, id, { fetch: f });
        if (got && typeof got === 'object') state.media[`mint:${String(app).toLowerCase()}:${id}`] = got;
        return got;
      },
    }));
  }
  // Pick up route/live when they are assigned after start().
  const hook = (name, onSet) => {
    const d = Object.getOwnPropertyDescriptor(ns, name);
    if (d && (!d.configurable || d.get || d.set)) return;
    let v = ns[name];
    Object.defineProperty(ns, name, { configurable: true, enumerable: true, get: () => v,
      set: (f) => { v = f; if (ready && typeof f === 'function') onSet(); } });
  };
  hook('route', () => draw());
  hook('live', () => { if (!liveTried) refresh(); });
  ns.state = state; ns.refresh = refresh; ns.renderHome = renderHome; ns.redraw = draw;

  async function loadSnapshot() {
    const [apps, snap, media, written] = await Promise.all([
      getJson(['./apps.json', './data/apps.json']),
      getJson(['./events.json', './data/events.json']),
      getJson(['./media.json', './data/media.json']),
      getJson(['./written.json']),
    ]);
    if (written && typeof written === 'object' && !Array.isArray(written)) state.written = written;
    if (apps && typeof apps === 'object' && !Array.isArray(apps)) state.apps = { ...apps, ...state.apps };
    state.apps = overlayWritten(state.apps, state.written);
    if (Array.isArray(snap?.events)) state.events = mergeEvents(snap.events, state.events);
    if (media && typeof media === 'object' && !Array.isArray(media)) state.media = { ...media, ...state.media };
    state.snapTo = num(snap?.toBlock);
    state.loaded = Boolean(apps || snap);
    state.status = state.loaded
      ? { state: 'snapshot', text: state.snapTo != null ? `snapshot to block ${state.snapTo}` : 'snapshot' }
      : { state: 'error', text: 'could not load the snapshot' };
  }
  const doc = win.document;
  const domReady = doc && doc.readyState === 'loading' && typeof doc.addEventListener === 'function'
    ? new Promise((r) => doc.addEventListener('DOMContentLoaded', r, { once: true })) : null;
  await loadSnapshot();
  if (domReady) await domReady;
  ready = true;
  if (cur() !== ns) { const o = cur(); o.state = state; o.refresh = refresh; o.redraw = draw; o.renderHome = renderHome; }
  draw();
  win.addEventListener?.('hashchange', () => { draw(); win.scrollTo?.(0, 0); });
  if (typeof cur().live === 'function') await refresh();
  return state;
}

if (typeof document !== 'undefined' && document.getElementById?.('home')) {
  start(document.getElementById('home'), window);
}
