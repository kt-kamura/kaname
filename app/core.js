'use strict';
// ホームと「ホームに追加」の両方で使う部分
const $ = id => document.getElementById(id);
const MAX_SITES = 16;  // 1つの画面（ホームか、フォルダの中）に並ぶ数
const MAX_TOTAL = 64;
const known = name => { const k = KNOWN.find(k => k[0] === name); return { name: k[0], url: k[1], icon: k[3] }; };
const state = {
  sites: ['YouTube', 'Gmail', 'Claude', 'Googleマップ', 'Yahoo!ニュース', 'X', 'Amazon'].map(known)
    .map(s => ({ ...s, name: { 'Googleマップ': '地図', 'Yahoo!ニュース': 'ニュース' }[s.name] || s.name })),
  engines: ['google', 'youtube', 'claude', 'chatgpt', 'maps', 'images'],
  layout: 'right',
  defaultEngine: 'google',
  custom: [],      // 自分で足した検索エンジン
  labels: true,    // アイコンの下に名前を出すか
  realIcons: true, // サイト本来のアイコンを使うか
  wheel: 'list',   // 検索先の長押し: list=一覧 / drum=ドラム
  clock: false,
  history: true,   // 閲覧履歴を候補に使うか
  hidden: [],      // 候補に出さないサイト（ドメイン）
  bg: '#000000',
  dim: 40,         // 背景画像の暗さ（%）
};
function load() {
  try {
    const old = JSON.parse(localStorage.getItem('home') || '{}');
    if (!('wheel' in old)) {
      // 前の版からの引き継ぎ: 名前とサイト本来のアイコンを既定で出す
      delete old.labels; delete old.realIcons;
      for (const t of old.sites || []) {
        if (t.icon === 'chat' && /^https:\/\/x\.com\//.test(t.url)) t.icon = 'hash';
        if (t.icon === KNOWN_OLD_ICON[t.url]) t.icon = guessIcon(t.url);
      }
    }
    for (const key of Object.keys(state)) if (key in old) state[key] = old[key];
  } catch {}
}
const KNOWN_OLD_ICON = { 'https://calendar.google.com/': 'file', 'https://drive.google.com/': 'file', 'https://translate.google.com/': 'book', 'https://www.instagram.com/': 'photo' };
const save = () => { try { localStorage.setItem('home', JSON.stringify(state)); return true; } catch { return false; } };

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
const NS = 'http://www.w3.org/2000/svg';
function svg(d) {
  const s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  p.setAttribute('d', d); s.append(p);
  return s;
}
const host = url => new URL(url).hostname.replace(/^www\./, '');
function toUrl(text) {
  if (/\s/.test(text)) return null;
  const raw = /^https?:\/\//i.test(text) ? text : /^[^/?#:@]+\.[^/?#:@.\d][^/?#:@.]+(:\d+)?([/?#].*)?$/.test(text) ? `https://${text}` : null;
  if (!raw) return null;
  try { return new URL(raw).href; } catch { return null; }
}
const knownOf = url => KNOWN.find(k => k[1] === url) || KNOWN.find(k => host(k[1]) === host(url) && new URL(k[1]).pathname === '/');
const guessIcon = url => knownOf(url)?.[3] || 'globe';

/* ---------- サイト本来のアイコン（初回だけ取りに行き、端末に保存） ---------- */
let iconCache = {};
const readIcons = () => { try { iconCache = JSON.parse(localStorage.getItem('icons') || '{}'); } catch { iconCache = {}; } };
readIcons();
const pending = new Map(), pages = new Map();

async function get(url, ms = 8000) {
  const res = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(ms) });
  if (!res.ok) throw new Error(res.status);
  return res;
}
// ページを読んで、名前とアイコンの候補を拾う
function readPage(url) {
  if (!pages.has(url)) pages.set(url, (async () => {
    try {
      const res = await get(url);
      if (host(res.url) !== host(url)) return { links: [] }; // ログイン画面などに飛ばされた
      const doc = new DOMParser().parseFromString((await res.text()).slice(0, 600000), 'text/html');
      const meta = q => doc.querySelector(q)?.content?.trim();
      const title = doc.title.trim().split(/\s*[|｜–—:：]\s*|\s+-\s+/)[0];
      const name = meta('meta[property="og:site_name"]') || meta('meta[name="application-name"]') || title;
      const links = [...doc.querySelectorAll('link[rel~="icon"],link[rel~="apple-touch-icon"],link[rel~="apple-touch-icon-precomposed"]')].flatMap(l => {
        const href = l.getAttribute('href');
        if (!href) return [];
        const size = parseInt(l.getAttribute('sizes')) || (l.rel.includes('apple') ? 180 : /svg/.test(l.type + href) ? 150 : 32);
        return [{ href: new URL(href, res.url).href, size }];
      }).sort((a, b) => Math.abs(a.size - 180) - Math.abs(b.size - 180)).map(l => l.href);
      return { name: name?.slice(0, 24), links };
    } catch { return { links: [] }; }
  })());
  return pages.get(url);
}
async function decodeIcon(url) {
  const blob = url.startsWith('data:') ? await (await fetch(url)).blob() : await (await get(url, 6000)).blob();
  if (/html|json/.test(blob.type) || !blob.size) throw new Error('not an image');
  const src = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    const w = img.naturalWidth || 96, h = img.naturalHeight || 96;
    if (w < 16) throw new Error('too small');
    const k = 96 / Math.max(w, h);
    const canvas = el('canvas', { width: 96, height: 96 }), ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, (96 - w * k) / 2, (96 - h * k) / 2, w * k, h * k);
    const px = ctx.getImageData(0, 0, 96, 96).data;
    let light = 0, solid = 0;
    for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 128) { light += px[i] * .3 + px[i + 1] * .59 + px[i + 2] * .11; solid++; }
    if (!solid) throw new Error('blank');
    // 透明な地に暗い絵のものは、黒背景で見えないので白い台に載せる
    return { d: canvas.toDataURL(), p: solid < 96 * 96 * .85 && light / solid < 80 };
  } finally { URL.revokeObjectURL(src); }
}
function fetchIcon(url) {
  if (!pending.has(url)) pending.set(url, (async () => {
    const origin = new URL(url).origin;
    const { links } = await readPage(url);
    let icon = { t: Date.now() };
    for (const href of [...links.slice(0, 3), `${origin}/apple-touch-icon.png`, `${origin}/favicon.ico`]) {
      try { icon = await decodeIcon(href); break; } catch {}
    }
    readIcons();
    iconCache[url] = icon;
    try { localStorage.setItem('icons', JSON.stringify(iconCache)); } catch {}
    pending.delete(url);
    return icon;
  })());
  return pending.get(url);
}
function iconImg(icon) {
  return el('img', { className: icon.p ? 'real plate' : 'real', src: icon.d, alt: '', draggable: false });
}
function letterIcon(name) {
  const s = svg('');
  const c = document.createElementNS(NS, 'circle'), t = document.createElementNS(NS, 'text');
  for (const [k, v] of [['cx', 12], ['cy', 12], ['r', 10]]) c.setAttribute(k, v);
  for (const [k, v] of [['x', 12], ['y', 16], ['text-anchor', 'middle'], ['font-size', 11], ['stroke', 'none'], ['fill', 'currentColor']]) t.setAttribute(k, v);
  t.textContent = [...name][0]?.toUpperCase() || '?';
  s.append(c, t);
  return s;
}
/* 同じ一覧の中で同じ絵が2つ出ないよう、2つ目からは線画にする。seen は一覧ごとに1つ渡す */
function iconNode({ url, icon, name, line }, seen = new Set(), canFetch = true) {
  const box = el('span', { className: 'ico' }, icon && icon !== 'globe' && ICONS[icon] ? svg(ICONS[icon]) : letterIcon(name));
  if (!state.realIcons || line || !url) return box;
  const show = got => { if (got.d && !seen.has(got.d)) { seen.add(got.d); box.replaceChildren(iconImg(got)); } };
  const have = iconCache[url];
  if (have?.d) show(have);
  else if (canFetch && !(have && Date.now() - have.t < 864e5)) fetchIcon(url).then(show);
  return box;
}

/* ---------- 登録 ---------- */
const findSite = url => state.sites.findIndex(s => s.url === url);
/* フォルダ: サイトは1列のまま持ち、group が同じものをまとめて見せる。
   オンオフは別に保存する（古い「Kanameに追加」の画面が設定を書き直しても消えないように） */
const foldersOn = () => { try { return localStorage.getItem('folders') !== 'off'; } catch { return true; } };
function toSlots() {
  const slots = [], byName = new Map();
  for (const s of state.sites) {
    if (!s.group || !foldersOn()) { slots.push({ items: [s] }); continue; }
    let f = byName.get(s.group);
    if (!f) { f = { folder: s.group, items: [] }; byName.set(s.group, f); slots.push(f); }
    f.items.push(s);
  }
  return slots;
}
const inFolder = name => state.sites.filter(s => s.group === name);
function addSite(url, name, group) {
  if (state.sites.length >= MAX_TOTAL || (group ? inFolder(group) : toSlots()).length >= MAX_SITES) return null;
  const k = knownOf(url);
  const site = { url, name: (k && k[1] === url ? k[0] : name?.trim().slice(0, 24)) || k?.[0] || host(url), icon: guessIcon(url) };
  if (group) site.group = group;
  state.sites.push(site);
  save();
  return site;
}
load();
