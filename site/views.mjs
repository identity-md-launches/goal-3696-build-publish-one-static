// appcaster views: #/app/<contract>, #/profile/<address>, #/people.
// Registers window.appcaster.route(hash, root, state) -> true when it drew the page.
// Reuses home.mjs's feed item, labels and links so every page shows the same
// pictures and sentences. Read-only; chain text goes in as text nodes only.

import {
  h, link, img, nameTile, previewOf, feedItem, statusBar, buildFeed, visibleEvents,
  appName, walletLabel, shortAddr, safeUrl, etherscanAddr, isAddress, isMint, num,
} from './home.mjs';

const LIMIT = 200;

export function parseRoute(hash) {
  const s = String(hash ?? '').replace(/^#/, '').replace(/[?].*$/, '').replace(/\/+$/, '');
  let m = s.match(/^\/app\/(0x[0-9a-fA-F]{40})$/);
  if (m) return { page: 'app', addr: m[1].toLowerCase() };
  m = s.match(/^\/profile\/(0x[0-9a-fA-F]{40})$/);
  if (m) return { page: 'profile', addr: m[1].toLowerCase() };
  if (s === '/people') return { page: 'people' };
  if (/^\/(app|profile)\//.test(s)) return { page: 'bad', what: s.startsWith('/app/') ? 'app' : 'wallet' };
  return null;
}

const lc = (a) => String(a ?? '').toLowerCase();
const personOf = (ev) => lc(isAddress(ev?.person) ? ev.person : ev?.app);

function ctx(state) {
  const s = state && typeof state === 'object' ? state : {};
  return {
    apps: s.apps && typeof s.apps === 'object' ? s.apps : {},
    events: Array.isArray(s.events) ? s.events : [],
    media: s.media && typeof s.media === 'object' ? s.media : {},
    names: s.names && typeof s.names === 'object' ? s.names : null,
    now: s.now ?? Math.floor(Date.now() / 1000),
    status: s.status,
    retry: typeof s.retry === 'function' ? s.retry : null,
  };
}

function itemsList(doc, items, c, emptyText) {
  if (!items.length) return h(doc, 'p', { class: 'empty' }, emptyText);
  const ol = h(doc, 'ol', { class: 'items' });
  for (const it of items.slice(0, LIMIT)) ol.appendChild(feedItem(doc, it, c.apps, c.media, c.names, c.now));
  if (items.length <= LIMIT) return ol;
  const wrap = h(doc, 'div', null, ol);
  wrap.appendChild(h(doc, 'p', { class: 'empty' }, `showing the newest ${LIMIT} of ${items.length}`));
  return wrap;
}

function page(doc, c, cls, label, ...parts) {
  const sec = h(doc, 'section', { class: `feed view ${cls}`, 'aria-label': label });
  const bar = statusBar(doc, c.status, c.retry);
  if (bar) sec.appendChild(bar);
  for (const p of parts) if (p) sec.appendChild(p);
  return sec;
}

function setTitle(doc, t) { try { if ('title' in doc) doc.title = `${t} · appcaster`; } catch { /* no title */ } }

// ---------- app ----------

export function renderApp(root, state, addr) {
  const doc = root.ownerDocument;
  const c = ctx(state);
  const app = c.apps[addr];
  if (!app) {
    setTitle(doc, shortAddr(addr));
    root.replaceChildren(page(doc, c, 'app-view', 'app',
      h(doc, 'div', { class: 'head' },
        h(doc, 'h1', { class: 'title' }, shortAddr(addr)),
        h(doc, 'p', { class: 'line' }, 'not an imd app in this snapshot.'),
        h(doc, 'div', { class: 'links' },
          link(doc, etherscanAddr(addr), 'contract', 'btn', true),
          link(doc, '#/', 'home', 'btn')))));
    return { found: false };
  }
  const name = appName(c.apps, addr);
  setTitle(doc, name);
  const src = previewOf(addr, app, c.media);
  const site = safeUrl(app.siteUrl);
  const source = safeUrl(app.sourceRepoUrl);
  const line = typeof app.description === 'string' && app.description.trim() ? app.description.trim() : null;
  const own = c.events.filter((e) => lc(e?.app) === addr);
  const feed = buildFeed({ [addr]: app }, own);
  const visible = feed.filter((i) => i.kind === 'event');
  const people = new Set(visible.map(personOf).filter((p) => p !== addr));
  const mints = visible.filter(isMint).length;
  const maker = isAddress(app.maker) ? lc(app.maker) : null;
  const facts = [
    num(app.launchNumber) != null ? `launch #${num(app.launchNumber)}` : null,
    `${visible.length} event${visible.length === 1 ? '' : 's'}`,
    mints ? `${mints} mint${mints === 1 ? '' : 's'}` : null,
    `${people.size} ${people.size === 1 ? 'person' : 'people'}`,
  ].filter(Boolean).join(' · ');
  const head = h(doc, 'div', { class: 'head app-head' },
    h(doc, 'figure', { class: 'shot-lg' }, src ? img(doc, src, `screenshot of ${name}`) : nameTile(doc, name)),
    h(doc, 'div', { class: 'head-body' },
      h(doc, 'h1', { class: 'title' }, name),
      line ? h(doc, 'p', { class: 'line' }, line) : h(doc, 'p', { class: 'line muted' }, 'no description yet'),
      h(doc, 'p', { class: 'label' }, facts),
      maker ? h(doc, 'p', { class: 'label' }, 'made by ', link(doc, `#/profile/${maker}`, walletLabel(maker, c.names), 'name')) : null,
      h(doc, 'div', { class: 'links' },
        site ? link(doc, site, 'open', 'btn primary', true) : null,
        link(doc, etherscanAddr(addr), 'contract', 'btn', true),
        source ? link(doc, source, 'source', 'btn', true) : null)));
  root.replaceChildren(page(doc, c, 'app-view', name, head,
    h(doc, 'h2', { class: 'section-title' }, 'feed'),
    itemsList(doc, feed, c, 'nothing here yet')));
  return { found: true, items: feed.length };
}

// ---------- profile ----------

export function profileData(state, addr) {
  const c = ctx(state);
  const made = Object.entries(c.apps)
    .filter(([a, app]) => isAddress(a) && app && lc(app.maker) === addr)
    .map(([a]) => lc(a));
  const did = visibleEvents(c.events).filter((e) => personOf(e) === addr);
  const byApp = new Map();
  for (const a of made) byApp.set(a, { app: a, made: true, events: [] });
  for (const e of did) {
    const a = lc(e.app);
    if (!byApp.has(a)) byApp.set(a, { app: a, made: false, events: [] });
    byApp.get(a).events.push(e);
  }
  const groups = [...byApp.values()].map((g) => {
    const apps = c.apps[g.app] ? { [g.app]: c.apps[g.app] } : {};
    const feed = buildFeed(g.made ? apps : {}, g.events);
    return { ...g, feed, latest: feed[0]?.block ?? -1 };
  }).sort((x, y) => (y.events.length - x.events.length) || (y.latest - x.latest));
  return { made, did, groups };
}

export function renderProfile(root, state, addr) {
  const doc = root.ownerDocument;
  const c = ctx(state);
  const label = walletLabel(addr, c.names);
  setTitle(doc, label);
  const { made, did, groups } = profileData(state, addr);
  const mints = did.filter(isMint).length;
  const facts = [
    made.length ? `made ${made.length} app${made.length === 1 ? '' : 's'}` : null,
    `${did.length} event${did.length === 1 ? '' : 's'}`,
    mints ? `${mints} mint${mints === 1 ? '' : 's'}` : null,
    `${groups.length} app${groups.length === 1 ? '' : 's'}`,
  ].filter(Boolean).join(' · ');
  const head = h(doc, 'div', { class: 'head profile-head' },
    h(doc, 'div', { class: 'head-body' },
      h(doc, 'h1', { class: 'title' }, label),
      label !== shortAddr(addr) ? h(doc, 'p', { class: 'label' }, shortAddr(addr)) : null,
      h(doc, 'p', { class: 'label' }, facts),
      h(doc, 'div', { class: 'links' }, link(doc, etherscanAddr(addr), 'wallet', 'btn', true))));
  const parts = [head];
  if (!groups.length) parts.push(h(doc, 'p', { class: 'empty' }, 'nothing made or done in this snapshot'));
  for (const g of groups) {
    const name = appName(c.apps, g.app);
    const n = g.events.length;
    parts.push(h(doc, 'section', { class: 'group', 'aria-label': name },
      h(doc, 'h2', { class: 'section-title' },
        link(doc, `#/app/${g.app}`, name, 'name'),
        h(doc, 'span', { class: 'label' }, [g.made ? 'made it' : null, n ? `${n} event${n === 1 ? '' : 's'}` : null].filter(Boolean).join(' · '))),
      itemsList(doc, g.feed, c, 'nothing yet')));
  }
  root.replaceChildren(page(doc, c, 'profile-view', label, ...parts));
  return { groups: groups.length, events: did.length, made: made.length };
}

// ---------- people ----------

// Wallets ranked by visible events. App contracts never count as people.
export function rankPeople(state) {
  const c = ctx(state);
  const appSet = new Set(Object.keys(c.apps).map(lc));
  const map = new Map();
  for (const e of visibleEvents(c.events)) {
    const p = personOf(e);
    if (!isAddress(p) || appSet.has(p) || p === lc(e.app)) continue;
    const r = map.get(p) || { addr: p, count: 0, mints: 0, apps: new Map(), last: null };
    r.count++;
    if (isMint(e)) r.mints++;
    const a = lc(e.app);
    r.apps.set(a, (r.apps.get(a) || 0) + 1);
    const b = num(e.block);
    if (b != null && (r.last == null || b > r.last.block)) r.last = { block: b, time: num(e.time) };
    map.set(p, r);
  }
  return [...map.values()].sort((x, y) => (y.count - x.count) || ((y.last?.block ?? -1) - (x.last?.block ?? -1)) || (x.addr < y.addr ? -1 : 1));
}

export function renderPeople(root, state) {
  const doc = root.ownerDocument;
  const c = ctx(state);
  setTitle(doc, 'people');
  const ranked = rankPeople(state);
  const head = h(doc, 'div', { class: 'head' },
    h(doc, 'div', { class: 'head-body' },
      h(doc, 'h1', { class: 'title' }, 'people'),
      h(doc, 'p', { class: 'label' }, `${ranked.length} wallet${ranked.length === 1 ? '' : 's'} · ranked by events`)));
  let list;
  if (!ranked.length) list = h(doc, 'p', { class: 'empty' }, 'no one yet');
  else {
    list = h(doc, 'ol', { class: 'people' });
    ranked.slice(0, LIMIT).forEach((r, i) => {
      const top = [...r.apps.entries()].sort((x, y) => y[1] - x[1]).slice(0, 3);
      const appsLine = h(doc, 'p', { class: 'apps-line' });
      top.forEach(([a, n], j) => {
        if (j) appsLine.appendChild(doc.createTextNode(' · '));
        appsLine.appendChild(link(doc, `#/app/${a}`, appName(c.apps, a), 'name'));
        appsLine.appendChild(doc.createTextNode(` ${n}`));
      });
      if (r.apps.size > 3) appsLine.appendChild(doc.createTextNode(` · +${r.apps.size - 3} more`));
      list.appendChild(h(doc, 'li', { class: 'person' },
        h(doc, 'span', { class: 'rank label' }, String(i + 1)),
        h(doc, 'div', { class: 'person-body' },
          link(doc, `#/profile/${r.addr}`, walletLabel(r.addr, c.names), 'name'),
          appsLine),
        h(doc, 'span', { class: 'count label' }, `${r.count} event${r.count === 1 ? '' : 's'}${r.mints ? ` · ${r.mints} mint${r.mints === 1 ? '' : 's'}` : ''}`)));
    });
  }
  const parts = [head, list];
  if (ranked.length > LIMIT) parts.push(h(doc, 'p', { class: 'empty' }, `showing the top ${LIMIT} of ${ranked.length}`));
  root.replaceChildren(page(doc, c, 'people-view', 'people', ...parts));
  return { people: ranked.length };
}

// ---------- router ----------

export function route(hash, root, state) {
  const r = parseRoute(hash);
  if (!r || !root) return false;
  const doc = root.ownerDocument;
  if (r.page === 'app') renderApp(root, state, r.addr);
  else if (r.page === 'profile') renderProfile(root, state, r.addr);
  else if (r.page === 'people') renderPeople(root, state);
  else {
    const c = ctx(state);
    setTitle(doc, 'not found');
    root.replaceChildren(page(doc, c, 'bad-view', 'not found',
      h(doc, 'p', { class: 'empty' }, `that is not a valid ${r.what} address`),
      h(doc, 'div', { class: 'links pad' }, link(doc, '#/', 'home', 'btn'))));
  }
  return true;
}

// Register on window.appcaster in any load order; redraw if home already started.
export function register(win = globalThis) {
  if (!win) return null;
  const ns = (win.appcaster && typeof win.appcaster === 'object') ? win.appcaster : (win.appcaster = {});
  ns.route = route;
  ns.views = { renderApp, renderProfile, renderPeople, rankPeople, profileData, parseRoute };
  if (typeof ns.redraw === 'function') { try { ns.redraw(); } catch { /* home redraws on its own */ } }
  return ns;
}

if (typeof window !== 'undefined') register(window);
