'use strict';
// 閲覧履歴を候補に使う。読むのは端末の中だけで、どこにも送らない・保存しない
const OFTEN = 4; // 検索バーの中に補完してよいとみなす、開いた回数
let visited = { sites: [], pages: [], hosts: new Map(), error: false };
const isHidden = h => state.hidden.some(x => h === x || h.endsWith('.' + x));

function isSearchPage(u) {
  return /^\/(search|s|results|do\/search|sp\/search)\/?$/.test(u.pathname) || (u.pathname === '/' && /[?&]q=/.test(u.search));
}
async function loadHistory() {
  const next = { sites: [], pages: [], hosts: new Map(), error: false };
  if (state.history) {
    try {
      const now = Date.now();
      const items = await chrome.history.search({ text: '', startTime: now - 90 * 864e5, maxResults: 5000 });
      const groups = new Map();
      for (const it of items) {
        if (!/^https?:/.test(it.url)) continue;
        const u = new URL(it.url);
        if (isSearchPage(u)) continue;
        const days = (now - it.lastVisitTime) / 864e5, visits = it.visitCount || 1;
        // 回数が多く、最近見たものほど重い
        const weight = (visits + 2 * (it.typedCount || 0)) * (days < 4 ? 1 : days < 14 ? .7 : days < 31 ? .5 : .3);
        const h = host(it.url), page = { url: it.url, title: it.title || '', host: h, visits, weight, key: fold(`${it.title || ''} ${h}${u.pathname}`) };
        if (page.title && (u.pathname !== '/' || u.search)) next.pages.push(page);
        const g = groups.get(h) || { host: h, visits: 0, weight: 0, top: page, root: null };
        g.visits += visits; g.weight += weight;
        if (weight > g.top.weight) g.top = page;
        if (u.pathname === '/' && !u.search && !u.hash) g.root = page;
        groups.set(h, g);
      }
      for (const g of groups.values()) {
        const to = g.root || g.top;
        const name = (to.title.split(/\s*[|｜–—]\s*|\s+-\s+/)[0] || g.host).slice(0, 24);
        // トップページを開いたことがなければ、一番よく見るページへ。名前は紛らわしいのでドメインにする
        next.sites.push({ past: true, name: g.root ? name : g.host, url: to.url, icon: 'globe', host: g.host, visits: g.visits, weight: g.weight });
      }
      for (const s of [...state.sites.map(s => s.url), ...KNOWN.map(k => k[1])]) {
        const g = groups.get(host(s));
        if (g) next.hosts.set(s, g);
      }
      next.pages.sort((a, b) => b.weight - a.weight);
    } catch { next.error = true; }
  }
  visited = next;
}
// タイトルやURLに、打った言葉がすべて入っているページ
function findPages(text, skip, max = 3) {
  const words = fold(text.trim()).split(/\s+/).filter(Boolean);
  if (!words.length || words.join('').length < 2) return [];
  const out = [], titles = new Set();
  for (const p of visited.pages) {
    if (skip.has(p.url) || titles.has(p.title) || isHidden(p.host) || !words.every(w => p.key.includes(w))) continue;
    titles.add(p.title);
    out.push(p);
    if (out.length === max) break;
  }
  return out;
}
