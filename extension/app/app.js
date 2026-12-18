'use strict';
const LAYOUTS = { right: '扇（右手）', left: '扇（左手）', grid: '横並び' };
const WHEELS = { list: '一覧', drum: 'ドラム' };
const WHEEL_HINT = {
  list: '検索先が上に並びます。指を離さず上へすべらせ、使いたいところで離します。',
  drum: '中央に大きく出た検索先が選ばれます。指を離さず上下に動かすと回ります。',
};
const COLORS = ['#000000', '#17191c', '#0b1626', '#0c1f1a', '#26110f', '#1e1430', '#d9dee2', '#f4f1ea'];

/* ---------- 見た目 ---------- */
let wall = null;
function applyLook() {
  try { wall = localStorage.getItem('wall'); } catch {}
  const [r, g, b] = [1, 3, 5].map(i => parseInt(state.bg.slice(i, i + 2), 16));
  const light = !wall && r * .3 + g * .59 + b * .11 > 140;
  document.documentElement.style.setProperty('--bg', state.bg);
  document.body.classList.toggle('has-wall', !!wall);
  $('home').classList.toggle('light', light);
  $('wall').hidden = !wall;
  $('wall').style.backgroundImage = wall ? `url("${wall}")` : '';
  $('wall').style.setProperty('--dim', `${state.dim}%`);
  $('clock').hidden = !state.clock || typing;
}
function tick() {
  const now = new Date();
  $('time').textContent = `${now.getHours()}:${String(now.getMinutes()).padStart(2, '0')}`;
  $('date').textContent = now.toLocaleDateString('ja-JP', { month: 'long', day: 'numeric', weekday: 'long' });
  setTimeout(tick, 60000 - (Date.now() % 60000) + 50);
}

/* ---------- サイト ---------- */
function onHold(node, run) {
  let timer, held = false;
  const cancel = () => clearTimeout(timer);
  const fire = () => { held = true; cancel(); run(); };
  node.addEventListener('pointerdown', () => { held = false; cancel(); timer = setTimeout(fire, 500); });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) node.addEventListener(type, cancel);
  node.addEventListener('contextmenu', e => { e.preventDefault(); if (!held) fire(); });
  node.addEventListener('click', e => { if (held) { e.preventDefault(); held = false; } });
}
/* 指を離した瞬間に開く。クリックの判定（端末によっては最大0.3秒待つ）を待たない */
function quickTap(a) {
  let from = null;
  a.addEventListener('pointerdown', e => { from = e.pointerType === 'touch' && e.isPrimary ? { x: e.clientX, y: e.clientY, t: e.timeStamp } : null; });
  a.addEventListener('pointercancel', () => { from = null; });
  a.addEventListener('pointerup', e => {
    if (!from || e.timeStamp - from.t > 450 || Math.hypot(e.clientX - from.x, e.clientY - from.y) > 12) return;
    from = null;
    opening(a);
    kaname.open(a.href);
  });
  a.addEventListener('click', e => {
    if (e.defaultPrevented) return;
    if (a.classList.contains('opening')) e.preventDefault(); else opening(a);
  });
}
// 押したことがすぐ分かるように、押したものだけ残して他を薄くする
let openTimer;
function opening(a) {
  stopOpening();
  a.classList.add('opening');
  $('sites').classList.add('busy');
  $('search').classList.add('leaving');
  openTimer = setTimeout(stopOpening, 8000); // アプリが開いた・通信できないときは元に戻す
}
function stopOpening() {
  clearTimeout(openTimer);
  for (const n of document.querySelectorAll('.opening')) n.classList.remove('opening');
  $('sites').classList.remove('busy');
  $('search').classList.remove('leaving');
}
// アカウント選択やアプリの確認を閉じて戻ったら、光ったままにしない。
// 戻った合図が来ない端末でも、画面のどこかに触れれば元に戻る
document.addEventListener('visibilitychange', () => { if (!document.hidden) stopOpening(); });
addEventListener('focus', stopOpening);
document.addEventListener('pointerdown', stopOpening, true);
function siteNode(s, i, seen) {
  const a = el('a', { className: 'site', href: s.url, draggable: false }, iconNode(s, seen), el('span', { className: 'name', textContent: s.name }));
  onHold(a, () => openSite(i));
  quickTap(a);
  return a;
}
function renderSites() {
  const box = $('sites');
  document.body.classList.toggle('no-labels', !state.labels);
  const w = box.clientWidth, h = box.clientHeight;
  if (!w || !h) return;
  const outer = Math.min(w - 90, 300, h - 90);
  const fan = state.layout !== 'grid' && outer >= 250;
  const seen = new Set();
  const nodes = state.sites.map((s, i) => siteNode(s, i, seen));
  if (nodes.length < MAX_SITES) {
    const add = el('button', { type: 'button', className: 'site add' }, el('span', { className: 'ico' }, svg(UI.plus)), el('span', { className: 'name', textContent: '追加' }));
    add.addEventListener('click', openAdd);
    nodes.push(add);
  }
  // 9個以上は弧を3本にして、少し小さく並べる
  const many = fan && nodes.length > 8;
  box.className = fan ? (many ? 'fan many' : 'fan') : 'grid';
  if (!fan) { box.replaceChildren(...nodes); return; }

  // 親指の付け根あたりを中心に、内側から順に並べる。弧の線はアイコンの所だけ抜く
  const left = state.layout === 'left';
  const cx = left ? 46 : w - 46, cy = h - 44, dir = left ? 1 : -1;
  const make = (tag, attrs, ...kids) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    n.append(...kids);
    return n;
  };
  const mask = make('mask', { id: 'gaps', maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: w, height: h }, make('rect', { width: w, height: h, fill: '#fff' }));
  const arcs = make('svg', { class: 'arc' }, mask);
  const mid = 3 + Math.min(5, Math.max(3, Math.round((nodes.length - 3) * .42)));
  const rings = many
    ? [[outer * .37, nodes.slice(0, 3)], [outer * .685, nodes.slice(3, mid)], [outer, nodes.slice(mid)]]
    : [[outer * .53, nodes.slice(0, 3)], [outer, nodes.slice(3)]];
  for (const [r, group] of rings) {
    if (!group.length) continue;
    arcs.append(make('circle', { cx, cy, r, mask: 'url(#gaps)' }));
    const margin = [0, 45, 20][group.length] ?? 2;
    group.forEach((node, k) => {
      const t = (group.length === 1 ? 45 : margin + (90 - 2 * margin) * k / (group.length - 1)) * Math.PI / 180;
      const x = cx + dir * r * Math.sin(t), y = cy - r * Math.cos(t);
      node.style.left = `${x}px`; node.style.top = `${y}px`;
      mask.append(make('circle', { cx: x, cy: y, r: many ? 34 : 39, fill: '#000', stroke: 'none' }));
    });
  }
  box.replaceChildren(arcs, ...nodes);
}
new ResizeObserver(renderSites).observe($('sites'));
// 「ホームに追加」など、別の画面で変わったら反映する
addEventListener('storage', e => {
  if (e.key === 'home') { load(); applyLook(); renderSites(); renderEngine(); loadHistory(); }
  if (e.key === 'icons') { readIcons(); renderSites(); }
});

/* ---------- 追加 ---------- */
function pickRow(s, seen) {
  const at = findSite(s.url);
  const b = el('button', { type: 'button', className: 'pick' }, iconNode(s, seen, at >= 0), el('b', { textContent: s.name }), el('small', { textContent: host(s.url) }), svg(at >= 0 ? UI.check : UI.plus));
  b.setAttribute('aria-pressed', at >= 0);
  b.addEventListener('click', () => {
    if (at >= 0) { state.sites.splice(at, 1); save(); } else {
      const site = addSite(s.url, s.name);
      if (!site) { $('add-msg').textContent = `登録は${MAX_SITES}個までです。チェックの付いたものを押すと外せます。`; return; }
      $('add-msg').textContent = '';
      // URLで足したものは、ページから名前を拾う
      if (s.typed) readPage(s.url).then(p => { if (p.name && site.name === host(s.url) && state.sites.includes(site)) { site.name = p.name; save(); renderSites(); renderAdd(); } });
    }
    renderSites(); renderAdd();
  });
  return b;
}
let openTabs = [];
function renderAdd() {
  const text = $('add-q').value.trim(), url = toUrl(text), seen = new Set(), out = [];
  const section = (title, list) => { if (list.length) out.push(el('h3', { textContent: title }), ...list.map(s => pickRow(s, seen))); };
  const toSite = k => ({ name: k[0], url: k[1], icon: k[3] });
  if (url) section('このURLを追加', [{ ...(state.sites[findSite(url)] || { name: knownOf(url)?.[0] || host(url), icon: guessIcon(url) }), url, typed: true }]);
  if (text) {
    const found = findSites(text, 20);
    section('見つかったサイト', found);
    if (!found.length && !url) out.push(el('p', { className: 'hint', textContent: '見つかりませんでした。URLを入れると追加できます。' }));
  } else {
    section('開いているタブ', openTabs);
    section('よく使われるサイト', KNOWN.map(toSite));
  }
  const top = $('add-dialog').scrollTop;
  $('add-list').replaceChildren(...out);
  $('add-dialog').scrollTop = top;
}
async function openAdd() {
  $('settings').close();
  $('add-q').value = ''; $('add-msg').textContent = ''; openTabs = [];
  renderAdd();
  $('add-dialog').showModal();
  $('add-dialog').scrollTop = 0;
  try {
    const tabs = await chrome.tabs.query({});
    const urls = new Set();
    openTabs = tabs.filter(t => /^https?:/.test(t.url || '') && !urls.has(t.url) && urls.add(t.url)).slice(0, 8)
      .map(t => ({ url: t.url, name: (t.title || host(t.url)).split(/\s*[|｜–—]\s*|\s+-\s+/)[0].slice(0, 24), icon: guessIcon(t.url) }));
    renderAdd();
  } catch {}
}
$('add-q').addEventListener('input', renderAdd);
$('add-paste').addEventListener('click', async () => {
  try { $('add-q').value = (await navigator.clipboard.readText()).trim(); renderAdd(); }
  catch { $('add-msg').textContent = '読み取れませんでした。入力欄を長押しして貼り付けてください。'; }
});

/* ---------- 編集 ---------- */
let editing = -1, chosen = null; // chosen: null=サイト本来のもの
function renderIconPicker() {
  const s = state.sites[editing];
  const auto = el('button', { type: 'button', ariaLabel: 'サイト本来のアイコン' }, iconNode({ ...s, icon: guessIcon(s.url), line: false }));
  auto.setAttribute('aria-pressed', chosen === null);
  auto.addEventListener('click', () => { chosen = null; renderIconPicker(); });
  const top = $('site-icons').scrollTop;
  $('site-icons').replaceChildren(auto, ...Object.entries(ICONS).map(([id, d]) => {
    const b = el('button', { type: 'button', ariaLabel: id }, svg(d));
    b.setAttribute('aria-pressed', id === chosen);
    b.addEventListener('click', () => { chosen = id; renderIconPicker(); });
    return b;
  }));
  $('site-icons').scrollTop = top;
}
function openSite(i) {
  if ($('site-dialog').open) return;
  editing = i;
  const s = state.sites[i];
  chosen = s.line ? s.icon : null;
  $('site-url').value = s.url;
  $('site-name').value = s.name;
  $('site-error').textContent = '';
  $('site-left').disabled = i <= 0;
  $('site-right').disabled = i >= state.sites.length - 1;
  renderIconPicker();
  $('site-dialog').showModal();
}
function closeSite() { save(); renderSites(); if ($('settings').open) renderSettings(); $('site-dialog').close(); }
$('site-form').addEventListener('submit', e => {
  e.preventDefault();
  const url = toUrl($('site-url').value.trim());
  if (!url) { $('site-error').textContent = 'URLを確認してください（例: example.com）'; return; }
  state.sites[editing] = { name: $('site-name').value.trim() || knownOf(url)?.[0] || host(url), url, icon: chosen || guessIcon(url), line: chosen !== null };
  closeSite();
});
function moveSite(step) {
  const [s] = state.sites.splice(editing, 1);
  state.sites.splice(editing + step, 0, s);
  closeSite();
}
$('site-left').addEventListener('click', () => moveSite(-1));
$('site-right').addEventListener('click', () => moveSite(1));
$('site-delete').addEventListener('click', () => { state.sites.splice(editing, 1); closeSite(); });

/* ---------- 検索 ---------- */
let engine, typing = false, best = null;
const allEngines = () => [...ENGINES, ...state.custom];
const defaultEngine = () => allEngines().find(e => e.id === state.defaultEngine) || ENGINES[0];
const activeEngines = () => {
  const first = defaultEngine();
  return [first, ...allEngines().filter(e => e !== first && state.engines.includes(e.id))];
};
const engineIcon = (e, seen, canFetch = true) => iconNode({ ...e, url: e.page ?? new URL(e.url).origin + '/' }, seen, canFetch);

function leave(url) {
  $('search').classList.add('leaving');
  kaname.open(url);
}
const searchUrl = (text, e = engine) => e.url.replace('%s', () => encodeURIComponent(text));
function go(text, literal = false) {
  text = text.trim();
  if (!text) { $('q').focus(); return; }
  if (!literal && best) { leave(best.url); return; }
  const looksLikeFile = /^[^/:]+\.(js|ts|py|json|txt|html|css|java|exe|apk|zip|pdf)$/i.test(text);
  leave((engine === defaultEngine() && !looksLikeFile && toUrl(text)) || searchUrl(text));
}
let hintTimer;
function renderEngine(named = false) {
  const list = activeEngines();
  if (!list.includes(engine)) engine = list[0];
  $('engine').ariaLabel = `検索先: ${engine.name}。長押しで切り替え`;
  clearTimeout(hintTimer);
  $('q').placeholder = engine === list[0] ? '' : `${engine.name}で検索`;
  if (named && engine === list[0]) {
    $('q').placeholder = engine.name;
    hintTimer = setTimeout(() => { $('q').placeholder = ''; }, 1500);
  }
  update();
}

/* 左のアイコン: 長押し→上下で選んで離す / タップ→一覧を開いて選ぶ */
const ROW = 48;
let hold = null, wheelSeen;
function wheelRow(e, on) {
  const b = el('button', { type: 'button', className: on ? 'on' : '' }, engineIcon(e, wheelSeen), e.name);
  b.addEventListener('mousedown', ev => ev.preventDefault());
  b.addEventListener('click', () => { engine = e; closeWheel(); renderEngine(true); });
  return b;
}
function drawWheel() {
  const list = hold.list, n = list.length;
  wheelSeen = new Set();
  // 重複の判定が並び順で変わらないよう、先に一覧の順で確定させる
  const icons = new Map(list.map(e => [e, engineIcon(e, wheelSeen)]));
  const row = (e, on) => { const b = wheelRow(e, on); b.replaceChild(icons.get(e).cloneNode(true), b.firstChild); return b; };
  if (hold.kind === 'drum') $('wheel').replaceChildren(...[2, 1, 0, -1, -2].map(d => { const i = ((hold.index + d) % n + n) % n; return row(list[i], d === 0); }));
  else $('wheel').replaceChildren(...list.map((e, i) => row(e, i === hold.index)).reverse());
}
function openWheel(kind) {
  const list = activeEngines(), bar = $('search').getBoundingClientRect(), w = $('wheel');
  hold = { ...hold, kind, list, index: list.indexOf(engine), from: list.indexOf(engine), open: true };
  w.className = kind;
  w.style.left = `${bar.left}px`;
  w.style.bottom = `${innerHeight - bar.top + 8}px`;
  w.style.maxHeight = `${bar.top - 16}px`;
  w.hidden = false;
  $('engine').setAttribute('aria-expanded', 'true');
  drawWheel();
  w.scrollTop = w.scrollHeight;
  navigator.vibrate?.(12);
}
function closeWheel() {
  $('wheel').hidden = true;
  $('engine').setAttribute('aria-expanded', 'false');
  clearTimeout(hold?.timer);
  hold = null;
}
$('engine').addEventListener('pointerdown', e => {
  if (hold?.stay) { closeWheel(); hold = { ignore: true }; return; }
  $('engine').setPointerCapture(e.pointerId);
  hold = { y: e.clientY, timer: setTimeout(() => openWheel(state.wheel), 220) };
});
$('engine').addEventListener('pointermove', e => {
  if (!hold || hold.ignore || hold.stay) return;
  const up = hold.y - e.clientY;
  if (!hold.open) { if (Math.abs(up) > 12) { clearTimeout(hold.timer); openWheel(state.wheel); } else return; }
  const n = hold.list.length;
  let index;
  if (hold.kind === 'drum') index = ((hold.from + Math.round(up / 34)) % n + n) % n;
  else {
    // 指の高さにある行をそのまま選ぶ。行が画面より多いときは端で送る
    const box = $('wheel').getBoundingClientRect();
    if (e.clientY < box.top + 24) $('wheel').scrollTop -= ROW / 4;
    if (e.clientY > box.bottom - 24) $('wheel').scrollTop += ROW / 4;
    const fromBottom = $('wheel').scrollHeight - $('wheel').scrollTop - (e.clientY - box.top);
    if (!hold.moved && Math.abs(up) < 12) return;
    hold.moved = true;
    index = Math.max(0, Math.min(n - 1, Math.floor((fromBottom - 4) / ROW)));
  }
  if (index === hold.index) return;
  hold.index = index;
  const top = $('wheel').scrollTop;
  drawWheel();
  $('wheel').scrollTop = top;
  navigator.vibrate?.(6);
});
$('engine').addEventListener('pointerup', () => {
  if (!hold || hold.ignore) { hold = null; return; }
  clearTimeout(hold.timer);
  if (!hold.open) { openWheel('list'); $('wheel').classList.add('open'); hold.stay = true; return; }
  engine = hold.list[hold.index];
  closeWheel(); renderEngine(true);
});
$('engine').addEventListener('pointercancel', closeWheel);
$('engine').addEventListener('contextmenu', e => e.preventDefault());
$('engine').addEventListener('click', e => { if (e.detail === 0) { openWheel('list'); $('wheel').classList.add('open'); hold.stay = true; $('wheel').querySelector('.on').focus(); } });
document.addEventListener('pointerdown', e => { if (hold?.stay && !e.target.closest('#wheel, #engine')) closeWheel(); }, true);
addEventListener('keydown', e => { if (e.key === 'Escape') closeWheel(); });

for (const id of ['engine', 'paste', 'go']) $(id).addEventListener('mousedown', e => e.preventDefault()); // キーボードを閉じない
$('search').addEventListener('submit', e => { e.preventDefault(); if (!$('search').classList.contains('leaving')) go($('q').value); });
// 指が触れた瞬間に動き出す（離すのを待たない）
$('go').addEventListener('pointerdown', e => { if (e.button === 0) go($('q').value); });

let msgTimer;
function say(text) {
  $('msg').textContent = text;
  clearTimeout(msgTimer);
  msgTimer = setTimeout(() => { $('msg').textContent = ''; }, 5000);
}
$('paste').addEventListener('click', async () => {
  let text;
  try { text = (await navigator.clipboard.readText()).replace(/\s+/g, ' ').trim(); }
  catch { say('コピーした文字を読み取れませんでした。検索バーを長押しして貼り付けてください。'); return; }
  if (!text) { say('コピーした文字がありません。'); return; }
  go(text.slice(0, 1500), true);
});

/* ---------- 候補 ---------- */
const fold = s => s.normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 96));
// main: 名前・ドメイン・読み。extra: 「天気」のような一般語（候補には出すが、勝手に確定はしない）
function keysOf(name, url, yomi = '') {
  const [first, ...extra] = yomi.split(' ').filter(Boolean);
  return { main: [name, host(url), ...(first || '').split('|')].filter(Boolean).map(fold), extra: extra.map(fold) };
}
function findSites(text, max = 6) {
  let key = fold(text.trim());
  // 変換途中の「よt」は「よ」として探す
  if (/^[ぁ-ゖー]+[a-z]+$/.test(key)) key = key.replace(/[a-z]+$/, '');
  if (!key) return [];
  const mine = state.sites.map(s => ({ ...s, mine: true, keys: keysOf(s.name, s.url, KNOWN.find(k => k[1] === s.url)?.[2]) }));
  const urls = new Set(mine.map(s => s.url));
  const rest = KNOWN.filter(k => !urls.has(k[1])).map(([name, url, yomi, icon]) => ({ name, url, icon, keys: keysOf(name, url, yomi) }));
  const listed = [...mine, ...rest], hosts = new Set(listed.map(s => host(s.url)));
  const past = visited.sites.filter(v => !hosts.has(v.host)).map(v => ({ ...v, keys: keysOf(v.name, v.url) }));
  // 小さいほど上。登録したサイト → よく開くサイト → 定番サイト の順。同点なら履歴でよく使うほうを先に
  const score = s => {
    const often = s.visits >= OFTEN;
    if (s.keys.main.some(k => k.startsWith(key))) {
      if (s.mine) return 0;
      // 履歴のサイトは、題名の一致では補完しない（「山」を検索したいのにブログが開く、を防ぐ）
      if (s.past) return often && fold(s.host).startsWith(key) ? .5 : 2.5;
      return often ? .5 : 1;
    }
    if (s.keys.extra.some(k => k.startsWith(key))) return s.mine ? 2 : 3;
    return key.length > 1 && [...s.keys.main, ...s.keys.extra].some(k => k.includes(key)) ? (s.mine ? 4 : 5) : 9;
  };
  return [...listed.map(s => ({ ...s, visits: visited.hosts.get(s.url)?.visits || 0, weight: visited.hosts.get(s.url)?.weight || 0 })), ...past]
    .filter(s => s.mine || !isHidden(host(s.url)))
    .map(s => ({ ...s, score: score(s) })).filter(s => s.score < 9)
    .sort((a, b) => a.score - b.score || b.weight - a.weight).slice(0, max);
}
function update() {
  const text = $('q').value, trimmed = text.trim();
  typing = !!text || document.activeElement === $('q');
  $('sites').hidden = typing;
  $('suggest').hidden = !typing;
  $('open-settings').hidden = typing;
  $('clock').hidden = !state.clock || typing;
  $('paste').hidden = !!text;
  $('go').hidden = !text;

  const found = findSites(text);
  // 一番の候補は検索バーの中に出す。空白を打つか、検索先を変えているときは普通の検索
  best = engine === defaultEngine() && trimmed && !/\s$/.test(text) && found[0]?.score < (trimmed.length > 1 ? 2 : 1) ? found[0] : null;
  $('typed').textContent = text;
  let rest = '';
  if (best) {
    const tail = [best.name, host(best.url)].find(k => k.toLowerCase().startsWith(text.toLowerCase()));
    rest = tail ? tail.slice(text.length) : `  ${best.name}`;
  }
  $('rest').textContent = rest;
  const seen = new Set();
  $('engine').replaceChildren(best ? iconNode(best, seen, !!best.mine) : engineIcon(engine));
  $('go').ariaLabel = best ? `${best.name}を開く` : '検索';

  const row = (href, icon, name, note, hide, page) => {
    const a = el('a', { href, draggable: false, className: page ? 'page' : '' }, icon, el('b', { textContent: name }), el('small', { textContent: note }));
    a.addEventListener('mousedown', e => e.preventDefault());
    if (hide) onHold(a, () => hideHost(host(href)));
    a.addEventListener('click', e => { if (!e.defaultPrevented) $('search').classList.add('leaving'); });
    return a;
  };
  $('suggest').replaceChildren(
    ...(best ? [row(searchUrl(trimmed), engineIcon(engine, seen), `「${trimmed}」を検索`, engine.name)] : []),
    ...found.filter(s => s !== best).map(s => row(s.url, iconNode(s, seen, !!s.mine), s.name, host(s.url), !s.mine)),
    ...findPages(text, new Set(found.map(s => s.url))).map(p => row(p.url, iconNode({ url: p.url, icon: guessIcon(p.url), name: p.host }, new Set(), false), p.title, p.host, true, true)));
}
function hideHost(h) {
  if (!state.hidden.includes(h)) state.hidden.push(h);
  save(); update();
  say(`${h} を候補から外しました。設定の「検索」で戻せます。`);
}
for (const type of ['input', 'focus', 'blur']) $('q').addEventListener(type, update);
$('suggest').addEventListener('click', e => { if (e.target === $('suggest')) { $('q').value = ''; $('q').blur(); update(); } });
addEventListener('pageshow', e => { if (e.persisted) { wantHistory(); stopOpening(); $('q').value = ''; $('q').blur(); update(); } });

/* ---------- キーボード ---------- */
let tallest = 0, kbShown = false;
function onViewport() {
  const vv = window.visualViewport;
  if (!vv || vv.scale > 1.01) return;
  // 画面に重なるキーボードなら、その分だけ検索バーを持ち上げる
  const covered = Math.max(0, innerHeight - vv.height - vv.offsetTop);
  document.documentElement.style.setProperty('--kb', `${covered > 60 ? covered : 0}px`);
  tallest = Math.max(tallest, vv.height);
  const shown = tallest - vv.height > 150;
  // 戻るボタンでキーボードだけ閉じたときは、サイト一覧に戻す
  if (kbShown && !shown && !$('q').value) $('q').blur();
  kbShown = shown;
}
window.visualViewport?.addEventListener('resize', onViewport);
window.visualViewport?.addEventListener('scroll', onViewport);
screen.orientation?.addEventListener('change', () => { tallest = 0; kbShown = false; });

/* ---------- 設定 ---------- */
let tab = 'look';
function choose(box, options, current, pick) {
  $(box).replaceChildren(...options.map(([value, ...content]) => {
    const b = el('button', { type: 'button' }, ...content);
    b.setAttribute('aria-pressed', value === current);
    b.addEventListener('click', () => { pick(value); save(); renderSettings(); });
    return b;
  }));
}
function checkbox(checked, change, ...content) {
  const box = el('input', { type: 'checkbox', checked });
  box.addEventListener('change', () => { change(box.checked); save(); });
  return el('label', {}, box, ...content);
}
function renderSettings() {
  for (const b of document.querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', b.dataset.tab === tab);
  for (const p of document.querySelectorAll('[data-panel]')) p.hidden = p.dataset.panel !== tab;
  // 見た目
  const custom = !COLORS.includes(state.bg);
  const input = el('input', { type: 'color', value: state.bg, ariaLabel: '好きな色を選ぶ' });
  input.addEventListener('input', () => { state.bg = input.value; applyLook(); });
  input.addEventListener('change', () => { save(); renderSettings(); });
  const free = el('label', {}, input);
  free.setAttribute('aria-pressed', custom);
  $('set-bg').replaceChildren(...COLORS.map((c, i) => {
    const b = el('button', { type: 'button', ariaLabel: i ? `色 ${c}` : '完全な黒' });
    b.style.setProperty('--c', c);
    b.setAttribute('aria-pressed', state.bg === c);
    b.addEventListener('click', () => { state.bg = c; save(); applyLook(); renderSettings(); });
    return b;
  }), free);
  $('dim-row').hidden = $('wall-clear').hidden = !wall;
  $('dim').value = state.dim;
  choose('set-layout', Object.entries(LAYOUTS), state.layout, id => { state.layout = id; renderSites(); });
  $('set-show').replaceChildren(
    checkbox(state.clock, on => { state.clock = on; applyLook(); }, '時計と日付'),
    checkbox(state.labels, on => { state.labels = on; renderSites(); }, 'サイトの名前'),
    checkbox(state.realIcons, on => { state.realIcons = on; renderSites(); renderEngine(); }, 'サイト本来のアイコン'));
  // 検索
  const seen = new Set();
  choose('set-default', [...ENGINES.filter(e => e.web), ...state.custom].map(e => [e.id, engineIcon(e, seen, false), e.name]), defaultEngine().id, id => {
    state.defaultEngine = id; engine = defaultEngine(); renderEngine();
  });
  choose('set-wheel', Object.entries(WHEELS), state.wheel, id => { state.wheel = id; });
  $('wheel-hint').textContent = WHEEL_HINT[state.wheel];
  $('set-history').replaceChildren(checkbox(state.history, async on => { state.history = on; await loadHistory(); update(); renderSettings(); }, '閲覧履歴から候補を出す'));
  $('history-state').textContent = !state.history ? '登録したサイトと定番サイトだけを候補に出します。'
    : visited.error ? 'このブラウザでは履歴を読めませんでした。登録したサイトと定番サイトだけを候補に出します。'
    : `過去90日の${visited.pages.length}ページを使っています。履歴はこの端末の外に送りません。`;
  $('hidden-list').replaceChildren(...state.hidden.map(h => {
    const back = el('button', { type: 'button', textContent: '戻す', ariaLabel: `${h}を候補に戻す` });
    back.addEventListener('click', () => { state.hidden = state.hidden.filter(x => x !== h); save(); renderSettings(); });
    return el('div', { className: 'custom-row' }, el('span', { textContent: h }), back);
  }));
  const seen2 = new Set();
  $('set-engines').replaceChildren(...allEngines().filter(e => e !== defaultEngine()).map(e => checkbox(state.engines.includes(e.id), on => {
    state.engines = on ? [...state.engines, e.id] : state.engines.filter(id => id !== e.id);
    renderEngine();
  }, engineIcon(e, seen2, false), e.name)));
  $('custom-list').replaceChildren(...state.custom.map(e => {
    const del = el('button', { type: 'button', textContent: '削除', ariaLabel: `${e.name}を削除` });
    del.addEventListener('click', () => {
      state.custom = state.custom.filter(c => c !== e);
      state.engines = state.engines.filter(id => id !== e.id);
      if (state.defaultEngine === e.id) state.defaultEngine = 'google';
      save(); renderEngine(); renderSettings();
    });
    return el('div', { className: 'custom-row' }, el('span', { textContent: e.name }), del);
  }));
  // サイト
  const seen3 = new Set();
  $('site-list').replaceChildren(...state.sites.map((s, i) => {
    const b = el('button', { type: 'button', className: 'pick' }, iconNode(s, seen3), el('b', { textContent: s.name }), el('small', { textContent: '編集' }));
    b.addEventListener('click', () => openSite(i));
    return b;
  }));
}
for (const b of document.querySelectorAll('[data-tab]')) b.addEventListener('click', () => { tab = b.dataset.tab; $('settings-msg').textContent = ''; renderSettings(); $('settings').scrollTop = 0; });
$('hidden-form').addEventListener('submit', e => {
  e.preventDefault();
  const url = toUrl($('hidden-host').value.trim());
  $('hidden-error').textContent = url ? '' : 'ドメインを確認してください（例: example.com）';
  if (!url) return;
  if (!state.hidden.includes(host(url))) state.hidden.push(host(url));
  $('hidden-host').value = '';
  save(); renderSettings();
});
$('custom-form').addEventListener('submit', e => {
  e.preventDefault();
  const url = $('custom-url').value.trim();
  let ok = false;
  try { ok = /^https?:$/.test(new URL(url).protocol) && new URL(url).origin === new URL(url.replace('%s', 'a')).origin && url.includes('%s'); } catch {}
  if (!ok) { $('custom-error').textContent = 'https:// で始まり、%s を含むURLを入れてください'; return; }
  const item = { id: `custom-${Date.now()}`, name: $('custom-name').value.trim() || host(url), icon: 'globe', url };
  state.custom.push(item);
  state.defaultEngine = item.id;
  engine = item;
  $('custom-error').textContent = '';
  $('custom-form').reset();
  save(); renderEngine(); renderSettings();
});
$('open-settings').addEventListener('click', async () => {
  if (!historyAsked) { historyAsked = true; await loadHistory(); }
  $('settings-msg').textContent = ''; renderSettings(); $('settings').showModal(); $('settings').scrollTop = 0; });
$('add-open').addEventListener('click', openAdd);
$('icons-reload').addEventListener('click', () => {
  iconCache = {}; pages.clear();
  try { localStorage.removeItem('icons'); } catch {}
  renderSites(); renderEngine(); renderSettings();
  $('settings-msg').textContent = 'アイコンを取り直しています';
});
$('wall-pick').addEventListener('click', () => $('wall-file').click());
$('wall-clear').addEventListener('click', () => { localStorage.removeItem('wall'); applyLook(); renderSettings(); });
$('dim').addEventListener('input', () => { state.dim = +$('dim').value; applyLook(); });
$('dim').addEventListener('change', save);
$('wall-file').addEventListener('change', async () => {
  const file = $('wall-file').files[0];
  $('wall-file').value = '';
  if (!file) return;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1920 / Math.max(bmp.width, bmp.height));
    const canvas = el('canvas', { width: Math.round(bmp.width * scale), height: Math.round(bmp.height * scale) });
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
    localStorage.setItem('wall', canvas.toDataURL('image/jpeg', 0.8));
    $('settings-msg').textContent = '';
    applyLook(); renderSettings();
  } catch { $('settings-msg').textContent = 'この画像は使えませんでした。別の画像を選んでください。'; }
});
$('copy-url').addEventListener('click', async () => {
  const url = chrome.runtime.getURL('newtab.html');
  try { await navigator.clipboard.writeText(url); $('settings-msg').textContent = 'URLをコピーしました'; }
  catch { $('settings-msg').textContent = url; }
});
for (const d of document.querySelectorAll('dialog')) {
  d.addEventListener('click', e => {
    const outside = e.target === d && e.clientY < d.getBoundingClientRect().top;
    if (outside || e.target.closest('[data-close]')) d.close();
  });
}

$('open-settings').append(svg(UI.settings));
$('paste').append(svg(UI.paste));
$('go').append(svg(UI.go));
engine = defaultEngine();
onViewport(); applyLook(); tick(); renderEngine(); renderSites();

// 履歴は重いので、開いた直後には読まない。検索バーに触れたときか、しばらく何もないときに読む
let historyAsked = false;
function wantHistory() {
  historyAsked = true;
  loadHistory().then(() => { if (typing) update(); });
}
$('q').addEventListener('focus', () => { if (!historyAsked) wantHistory(); });
setTimeout(() => requestIdleCallback(() => { if (!historyAsked) wantHistory(); }), 2500);

/* 本体は隔離された枠の中で動くので、リンクは外側に頼んで開く */
document.addEventListener('click', e => {
  const a = e.target.closest?.('a[href]');
  if (!a || e.defaultPrevented) return;
  e.preventDefault();
  kaname.open(a.href, e.ctrlKey || e.metaKey);
});
document.addEventListener('auxclick', e => {
  const a = e.target.closest?.('a[href]');
  if (a && e.button === 1) { e.preventDefault(); kaname.open(a.href, true); }
});
