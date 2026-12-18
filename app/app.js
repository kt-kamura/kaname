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
/* ---------- 指の動き ----------
   軽く押す      → サイトを開く / フォルダを開く
   すべらせる    → フォルダなら、開いてそのまま選ぶ
   押したまま待つ → 並べ替えモードに入り、そのまま運べる
   並べ替えモードでは、軽く押すと編集、動かすと移動、重ねるとフォルダ */
const HOLD = 450, SLOP = 10, ONTO = 26, DWELL = 90, REST = 150;
let press = null, arranging = false, skipClick = false, dirty = false;
const center = n => { const b = n.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; };
const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function attach(node, slot) {
  node.entry = slot;
  node.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !e.isPrimary) return;
    press = { node, slot, id: e.pointerId, touch: e.pointerType !== 'mouse', x: e.clientX, y: e.clientY, mode: 'wait' };
    if (!arranging) press.timer = setTimeout(() => {
      press.mode = 'held';
      press.x = press.lastX ?? press.x; press.y = press.lastY ?? press.y;
      startArrange();
      navigator.vibrate?.(15);
    }, HOLD);
  });
  node.addEventListener('click', e => {
    if (skipClick) { e.preventDefault(); e.stopPropagation(); return; }
    if (arranging) { e.preventDefault(); if (slot.folder) openFolderDialog(slot.folder); else openSite(state.sites.indexOf(slot.items[0])); return; }
    if (slot.folder) showFolder(slot.folder, node);
    else if (node.classList.contains('opening')) e.preventDefault();
    else opening(node);
  });
}
addEventListener('pointermove', e => {
  if (!press || e.pointerId !== press.id) return;
  const at = { x: e.clientX, y: e.clientY };
  press.lastX = at.x; press.lastY = at.y;
  if (press.mode === 'wait' || press.mode === 'held') {
    if (far(at, press) < SLOP) return;
    clearTimeout(press.timer);
    if (arranging) pickUp();
    else if (press.slot.folder && press.touch) { press.mode = 'slide'; showFolder(press.slot.folder, press.node, press.node); }
    else { press = null; return; }
  }
  if (press.mode === 'slide') aimAt(at);
  if (press.mode === 'carry') carryTo(at);
});
// 運んでいる間は、一覧をスクロールさせない
addEventListener('touchmove', e => { if (press && press.mode !== 'wait') e.preventDefault(); }, { passive: false });
for (const type of ['pointerup', 'pointercancel']) addEventListener(type, e => {
  if (!press || e.pointerId !== press.id) return;
  const p = press, ok = type === 'pointerup';
  clearTimeout(p.timer);
  if (p.mode !== 'wait') { skipClick = true; setTimeout(() => { skipClick = false; }, 80); }
  if (p.mode === 'slide') endSlide(ok);
  else if (p.mode === 'carry') putDown(ok);
  else if (ok && p.mode === 'wait' && !arranging && p.touch && !p.slot.folder) {
    // 指を離した瞬間に開く。クリックの判定（端末によっては最大0.3秒待つ）を待たない
    opening(p.node);
    kaname.open(p.node.href);
  }
  press = null;
  if (dirty) { dirty = false; renderSites(); }
});
$('sites').addEventListener('contextmenu', e => { e.preventDefault(); if (!press && !arranging && e.target.closest('.site')) startArrange(); });

/* フォルダからすべらせて選ぶ */
function aimAt(at) {
  const hit = document.elementFromPoint(at.x, at.y)?.closest('.site');
  if (hit === press.aim) return;
  press.aim?.classList.remove('aim');
  press.aim = hit && !hit.classList.contains('held') ? hit : null;
  press.aim?.classList.add('aim');
  if (press.aim) navigator.vibrate?.(6);
}
function endSlide(ok) {
  const { node, aim } = press;
  node.remove();
  aim?.classList.remove('aim');
  if (!ok || !aim) return; // 何もない所で離したら、開いたままにする
  if (aim.classList.contains('back')) hideFolder();
  else if (aim.classList.contains('add')) openAdd(openFolder);
  else { opening(aim); kaname.open(aim.href); }
}

/* 並べ替えモード */
function startArrange() {
  if (arranging) return;
  arranging = true;
  if (!press) renderSites(); else dressArrange();
  watchBack(stopArrange);
}
// 指が乗っている部品を作り直さずに、見た目だけモードに変える
function dressArrange() {
  $('sites').classList.add('arranging');
  $('sites').querySelector('.back')?.remove();
  const pivot = pivotNode();
  if (pivotAt) { pivot.style.left = `${pivotAt.x}px`; pivot.style.top = `${pivotAt.y}px`; }
  $('sites').append(pivot);
  showHint();
}
function showHint() {
  $('arrange-hint').hidden = !arranging;
  $('arrange-hint').textContent = openFolder !== null ? '動かして並べ替え。× まで運ぶとフォルダの外へ。押すと編集'
    : foldersOn() ? '動かして並べ替え。重ねるとフォルダ。押すと編集' : '動かして並べ替え。押すと編集';
}
function stopArrange() {
  if (!arranging) return;
  arranging = false;
  unwatchBack();
  $('arrange-hint').hidden = true;
  renderSites();
  if (openFolder !== null) watchBack(hideFolder);
}
function pickUp() {
  const nodes = [...$('sites').querySelectorAll('.site')].filter(n => n.entry);
  const box = $('sites').getBoundingClientRect();
  nodes.sort((a, b) => (+a.style.order || 0) - (+b.style.order || 0));
  Object.assign(press, { mode: 'carry', want: null, rest: press, over: null, seq: nodes, spots: nodes.map(center), box, fan: $('sites').classList.contains('fan') });
  const ghost = press.node.cloneNode(true);
  ghost.id = 'carry';
  ghost.removeAttribute('style'); ghost.removeAttribute('href');
  const size = press.node.getBoundingClientRect();
  ghost.style.width = `${press.node.offsetWidth || size.width}px`; ghost.style.height = `${press.node.offsetHeight || size.height}px`;
  ghost.style.position = 'fixed';
  const holder = el('div', { id: 'carry-box', className: $('sites').classList.contains('many') ? 'many' : '' }, ghost);
  $('home').append(holder);
  press.ghost = ghost;
  press.node.classList.add('gap');
}
function settle() {
  press.seq.forEach((n, i) => {
    if (press.fan) { n.style.left = `${press.spots[i].x - press.box.left}px`; n.style.top = `${press.spots[i].y - press.box.top}px`; }
    else n.style.order = i;
  });
}
function setOnto(target) {
  if (press.over === target) return;
  clearTimeout(press.dwell);
  press.over?.classList.remove('onto');
  press.over = target;
  if (!target) return;
  const mark = () => { if (press?.over !== target) return; target.classList.add('onto'); navigator.vibrate?.(10); };
  // 通り過ぎるたびに光らないよう、ひと呼吸おく
  if (target.classList.contains('back')) mark(); else press.dwell = setTimeout(mark, DWELL);
}
function carryTo(at) {
  press.ghost.style.left = `${at.x}px`; press.ghost.style.top = `${at.y}px`;
  const { seq, spots, node } = press, mine = seq.indexOf(node);
  const pivot = $('sites').querySelector('.back');
  const stay = () => { clearTimeout(press.shift); press.want = null; };
  if (openFolder !== null && pivot && far(at, center(pivot)) < 40) { stay(); setOnto(pivot); return; }
  let near = 0;
  spots.forEach((s, i) => { if (far(at, s) < far(at, spots[near])) near = i; });
  if (near === mine || far(at, spots[near]) > 80) { stay(); setOnto(null); return; }
  const canMerge = foldersOn() && openFolder === null && !press.slot.folder;
  if (canMerge && far(at, spots[near]) < ONTO) { stay(); setOnto(seq[near]); return; }
  setOnto(null);
  if (canMerge && far(at, spots[near]) < ONTO + 6) return; // 境目で行ったり来たりしないように
  // アイコンのどちら側にいるかで、前か後ろに入れる
  const before = near > 0 ? far(at, spots[near - 1]) : Infinity, after = near < spots.length - 1 ? far(at, spots[near + 1]) : Infinity;
  let to = before < after ? near : near + 1;
  if (!canMerge) to = near > mine ? near + 1 : near;
  if (to > mine) to--;
  // 通り過ぎただけでは、ほかのアイコンをよけさせない。指が止まってから動かす
  if (to !== press.want || far(at, press.rest) > 6) {
    clearTimeout(press.shift);
    press.want = to; press.rest = at;
    if (to !== mine) press.shift = setTimeout(() => { if (press?.mode === 'carry') { moveGap(); navigator.vibrate?.(6); } }, REST);
  }
}
function moveGap() {
  const { seq, node, want } = press;
  if (want === null) return;
  clearTimeout(press.shift);
  seq.splice(seq.indexOf(node), 1); seq.splice(want, 0, node);
  press.want = null;
  settle();
}
function putDown(ok) {
  const { seq, slot, over: onto, ghost, dwell, node } = press;
  clearTimeout(dwell); clearTimeout(press.shift);
  if (ok && !onto) moveGap();
  ghost.parentElement.remove();
  node.classList.remove('gap'); onto?.classList.remove('onto');
  dirty = true; // 指を離したあとに作り直す
  if (!ok) return;
  const site = slot.items[0];
  if (openFolder !== null) {
    const name = openFolder;
    const items = seq.map(n => n.entry.items[0]), slots = toSlots();
    slots.find(x => x.folder === name).items = items;
    state.sites = slots.flatMap(x => x.items);
    if (onto) {
      if (slots.length >= MAX_SITES) { arrangeSay(`ホームに並ぶのは${MAX_SITES}個までです`); save(); return; }
      delete site.group;
      // 出したものは、フォルダのすぐ後ろに置く。残りが1つならフォルダを解く
      const rest = items.filter(s => s !== site);
      if (rest.length === 1) delete rest[0].group;
      state.sites = slots.flatMap(x => x.folder === name ? [...rest, site] : x.items);
      if (rest.length < 2) openFolder = null;
    }
  } else if (onto) {
    const target = onto.entry;
    if (target.folder && target.items.length >= MAX_SITES) { arrangeSay(`1つのフォルダに入るのは${MAX_SITES}個までです`); return; }
    const name = target.folder || freshName(folderNameFor(target.items[0], site));
    const slots = seq.map(n => n.entry).filter(x => x !== slot);
    state.sites = slots.flatMap(x => x === target ? [...x.items, site] : x.items);
    for (const s of [...target.items, site]) s.group = name;
  } else state.sites = seq.flatMap(n => n.entry.items);
  save();
}
function arrangeSay(text) {
  $('arrange-hint').textContent = text;
  setTimeout(() => { if (arranging) showHint(); }, 3000);
}
// 重ねた2つから、フォルダの名前を付ける。あとから変えられる
function folderNameFor(a, b) {
  const both = t => t(a) && t(b);
  if (both(s => /(^|\.)google\.com$/.test(host(s.url)))) return 'Google';
  if (both(s => /(^|\.)yahoo\.co\.jp$/.test(host(s.url)))) return 'Yahoo!';
  const kinds = { 動画: ['play', 'tv'], 音楽: ['music'], ニュース: ['news'], 買い物: ['bag', 'card', 'gift'], AI: ['ai', 'bulb'], 読みもの: ['book', 'bookmark'], 開発: ['code'], 食事: ['food'], 移動: ['train', 'map', 'car', 'plane'] };
  for (const [name, icons] of Object.entries(kinds)) if (both(s => icons.includes(guessIcon(s.url)))) return name;
  return 'フォルダ';
}
function freshName(base, except = null) {
  const taken = new Set(state.sites.map(s => s.group).filter(g => g && g !== except));
  let name = base;
  for (let n = 2; taken.has(name); n++) name = `${base} ${n}`;
  return name;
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
function siteNode(s, seen) {
  const a = el('a', { className: 'site', href: s.url, draggable: false }, iconNode(s, seen), el('span', { className: 'name', textContent: s.name }));
  attach(a, { items: [s] });
  return a;
}
/* フォルダ: 押すと、中身が同じ弧の上に開く。戻るボタンは親指の付け根に置く */
let openFolder = null, openedFrom = null, closeWatcher = null, pivotAt = null;
// Androidの「戻る」でも閉じる（対応しているブラウザだけ）
function watchBack(run) {
  unwatchBack();
  try { const w = closeWatcher = new CloseWatcher(); w.onclose = () => { if (closeWatcher === w) { closeWatcher = null; run(); } }; } catch { closeWatcher = null; }
}
function unwatchBack() { const w = closeWatcher; closeWatcher = null; w?.destroy(); }
function pivotNode() {
  const inside = openFolder !== null;
  const b = el('button', { type: 'button', className: 'site back', ariaLabel: arranging && !inside ? '並べ替えを終わる' : `${openFolder}を閉じる` },
    el('span', { className: 'ico' }, svg(arranging && !inside ? UI.check : UI.close)), el('span', { className: 'name', textContent: arranging && !inside ? '完了' : openFolder }));
  b.addEventListener('click', () => { if (skipClick) return; if (openFolder !== null) hideFolder(); else stopArrange(); });
  return b;
}
function folderNode(slot) {
  const seen = new Set();
  const b = el('button', { type: 'button', className: 'site folder', ariaLabel: `フォルダ ${slot.folder}、${slot.items.length}個` },
    el('span', { className: 'box' }, ...slot.items.slice(0, 4).map(s => iconNode(s, seen))), el('span', { className: 'name', textContent: slot.folder }));
  attach(b, slot);
  return b;
}
function showFolder(name, from, keep = null) {
  const a = from?.getBoundingClientRect();
  openedFrom = a ? { x: a.left + a.width / 2, y: a.top + a.height / 2 } : null;
  openFolder = name;
  renderSites(keep);
  openedFrom = null;
  watchBack(arranging ? stopArrange : hideFolder);
}
function hideFolder() {
  if (openFolder === null) return;
  openFolder = null;
  if (!arranging) unwatchBack();
  renderSites();
}
function renderSites(keep = null) {
  // 指で運んでいる途中に作り直すと、つかんでいるものが消えてしまう
  if (press && !keep) { dirty = true; return; }
  const box = $('sites');
  document.body.classList.toggle('no-labels', !state.labels);
  const w = box.clientWidth, h = box.clientHeight;
  if (!w || !h) return;
  if (openFolder !== null && (!foldersOn() || !inFolder(openFolder).length)) openFolder = null;
  const slots = openFolder !== null ? inFolder(openFolder).map(s => ({ items: [s] })) : toSlots();
  const outer = Math.min(w - 90, 300, h - 90);
  const fan = state.layout !== 'grid' && outer >= 250 && slots.length <= MAX_SITES;
  const seen = new Set();
  const nodes = slots.map(slot => slot.folder ? folderNode(slot) : siteNode(slot.items[0], seen));
  if (nodes.length < MAX_SITES) {
    const add = el('button', { type: 'button', className: 'site add' }, el('span', { className: 'ico' }, svg(UI.plus)), el('span', { className: 'name', textContent: '追加' }));
    add.addEventListener('click', () => openAdd(openFolder));
    nodes.push(add);
  }
  const back = openFolder !== null || arranging ? pivotNode() : null;
  if (back && !fan) nodes.push(back);
  // 9個以上は弧を3本にして、少し小さく並べる
  const many = fan && nodes.length > 8;
  box.className = `${fan ? (many ? 'fan many' : 'fan') : 'grid'}${arranging ? ' arranging' : ''}`;
  showHint();
  const fill = (...all) => {
    for (const n of [...box.children]) if (n !== keep) n.remove();
    box.append(...all);
    keep?.classList.add('held');
    spread(nodes);
  };
  pivotAt = null;
  if (!fan) { fill(...nodes); return; }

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
  pivotAt = { x: cx, y: cy };
  if (back) { back.style.left = `${cx}px`; back.style.top = `${cy}px`; nodes.push(back); }
  fill(arcs, ...nodes);
}
// 開いたフォルダの場所から、中身が広がるように見せる
function spread(nodes) {
  if (!openedFrom || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (const n of nodes) {
    const to = n.getBoundingClientRect();
    const dx = openedFrom.x - to.left - to.width / 2, dy = openedFrom.y - to.top - to.height / 2;
    n.animate([{ translate: `${dx}px ${dy}px`, scale: .4, opacity: 0 }, { translate: '0 0', scale: 1, opacity: 1 }], { duration: 190, easing: 'cubic-bezier(.2, .8, .3, 1)' });
  }
}
$('sites').addEventListener('click', e => { if (skipClick || e.target.closest('.site')) return; if (arranging) stopArrange(); else hideFolder(); });
new ResizeObserver(() => renderSites()).observe($('sites'));
// 「ホームに追加」など、別の画面で変わったら反映する
addEventListener('storage', e => {
  if (e.key === 'home') { load(); applyLook(); renderSites(); renderEngine(); loadHistory(); }
  if (e.key === 'icons') { readIcons(); renderSites(); }
  if (e.key === 'folders') renderSites();
});

/* ---------- 追加 ---------- */
function pickRow(s, seen) {
  const at = findSite(s.url);
  const b = el('button', { type: 'button', className: 'pick' }, iconNode(s, seen, at >= 0), el('b', { textContent: s.name }), el('small', { textContent: host(s.url) }), svg(at >= 0 ? UI.check : UI.plus));
  b.setAttribute('aria-pressed', at >= 0);
  b.addEventListener('click', () => {
    if (at >= 0) { state.sites.splice(at, 1); save(); } else {
      const site = addSite(s.url, s.name, addTo);
      if (!site) { $('add-msg').textContent = addTo ? `1つのフォルダに入るのは${MAX_SITES}個までです。` : `ホームに並ぶのは${MAX_SITES}個までです。フォルダにまとめると、もっと増やせます。`; return; }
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
let addTo = null; // 追加先のフォルダ
async function openAdd(group = null) {
  addTo = group;
  $('add-title').textContent = group ? `「${group}」に追加` : 'サイトを追加';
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
  const slots = toSlots(), slot = slots.find(x => x.items.includes(s)), row = slot.folder ? slot.items : slots, at = row.indexOf(slot.folder ? s : slot);
  $('site-left').disabled = at <= 0;
  $('site-right').disabled = at >= row.length - 1;
  const names = [...new Set(state.sites.map(x => x.group).filter(Boolean))];
  $('site-group-row').hidden = !names.length;
  $('site-group').replaceChildren(...['', ...names].map(n => el('option', { value: n, textContent: n || 'なし', selected: n === (s.group || '') })));
  renderIconPicker();
  $('site-dialog').showModal();
}
function closeSite() { save(); renderSites(); if ($('settings').open) renderSettings(); $('site-dialog').close(); }
$('site-form').addEventListener('submit', e => {
  e.preventDefault();
  const url = toUrl($('site-url').value.trim());
  if (!url) { $('site-error').textContent = 'URLを確認してください（例: example.com）'; return; }
  state.sites[editing] = { name: $('site-name').value.trim() || knownOf(url)?.[0] || host(url), url, icon: chosen || guessIcon(url), line: chosen !== null, ...($('site-group').value && { group: $('site-group').value }) };
  closeSite();
});
// 見えている並びの中で1つ動かす。フォルダの中のものは、フォルダの中で動く
function moveIn(list, item, step) {
  const i = list.indexOf(item), to = Math.max(0, Math.min(list.length - 1, i + step));
  list.splice(to, 0, list.splice(i, 1)[0]);
}
function moveSite(step) {
  const s = state.sites[editing], slots = toSlots(), slot = slots.find(x => x.items.includes(s));
  if (slot.folder) moveIn(slot.items, s, step); else moveIn(slots, slot, step);
  state.sites = slots.flatMap(x => x.items);
  closeSite();
}
$('site-left').addEventListener('click', () => moveSite(-1));
$('site-right').addEventListener('click', () => moveSite(1));
$('site-delete').addEventListener('click', () => { state.sites.splice(editing, 1); closeSite(); });

/* ---------- フォルダの編集 ---------- */
let editingFolder = null; // null は新しく作るとき
function openFolderDialog(name) {
  editingFolder = name;
  $('folder-title').textContent = name === null ? 'フォルダを作る' : 'フォルダを編集';
  $('folder-name').value = name ?? '';
  $('folder-name').placeholder = 'フォルダ';
  $('folder-error').textContent = '';
  $('folder-move').hidden = name === null || !foldersOn();
  const seen = new Set();
  $('folder-sites').replaceChildren(...state.sites.map((s, i) => {
    const other = s.group && s.group !== name ? `（今は「${s.group}」）` : '';
    const box = el('input', { type: 'checkbox', value: i, checked: name !== null && s.group === name });
    return el('label', {}, box, iconNode(s, seen), `${s.name}${other}`);
  }));
  $('folder-dialog').showModal();
  $('folder-dialog').scrollTop = 0;
}
function closeFolderDialog() {
  save(); renderSites();
  if ($('settings').open) renderSettings();
  $('folder-dialog').close();
}
$('folder-form').addEventListener('submit', e => {
  e.preventDefault();
  const picked = [...$('folder-sites').querySelectorAll('input:checked')].map(b => state.sites[b.value]);
  if (!picked.length) { $('folder-error').textContent = '入れるサイトを選んでください'; return; }
  if (picked.length > MAX_SITES) { $('folder-error').textContent = `1つのフォルダに入るのは${MAX_SITES}個までです`; return; }
  const name = freshName($('folder-name').value.trim() || 'フォルダ', editingFolder);
  for (const s of state.sites) if (editingFolder !== null && s.group === editingFolder) delete s.group;
  for (const s of picked) s.group = name;
  // 新しく作ったのに表示がオフだと、何も変わらず分かりにくいのでオンにする
  if (editingFolder === null && !foldersOn()) localStorage.removeItem('folders');
  if (openFolder !== null) openFolder = openFolder === editingFolder ? name : null;
  closeFolderDialog();
});
$('folder-delete').addEventListener('click', () => {
  for (const s of inFolder(editingFolder)) delete s.group;
  openFolder = null;
  closeFolderDialog();
});
for (const [id, step] of [['folder-left', -1], ['folder-right', 1]]) $(id).addEventListener('click', () => {
  const slots = toSlots();
  moveIn(slots, slots.find(x => x.folder === editingFolder), step);
  state.sites = slots.flatMap(x => x.items);
  closeFolderDialog();
});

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
$('q').addEventListener('focus', () => { stopArrange(); hideFolder(); });
$('arrange-start').addEventListener('click', () => { $('settings').close(); startArrange(); });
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
    checkbox(foldersOn(), on => { if (on) localStorage.removeItem('folders'); else localStorage.setItem('folders', 'off'); renderSites(); }, 'フォルダにまとめる'),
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
  // アプリを開いたとき
  const can = kaname.shell >= 2, start = startup();
  $('startup-on').hidden = !can; $('startup-off').hidden = can;
  $('set-startup').replaceChildren(
    checkbox(start.home, on => { saveStartup({ home: on }); $('away-row').hidden = !on; }, '開くたびにKanameを出す'),
    checkbox(start.ntp, on => saveStartup({ ntp: on }), '標準のホームが出たらKanameに替える'));
  $('away-row').hidden = !start.home;
  $('set-away').replaceChildren(...[[3, '3秒以上'], [10, '10秒以上'], [60, '1分以上'], [600, '10分以上']].map(([v, t]) => el('option', { value: v, textContent: t, selected: start.away === v })));
  // サイト
  const seen3 = new Set();
  $('site-list').replaceChildren(...state.sites.map((s, i) => {
    const b = el('button', { type: 'button', className: 'pick' }, iconNode(s, seen3), el('b', { textContent: s.name }), el('small', { textContent: s.group ? `${s.group}・編集` : '編集' }));
    b.addEventListener('click', () => openSite(i));
    return b;
  }));
}
for (const b of document.querySelectorAll('[data-tab]')) b.addEventListener('click', () => { tab = b.dataset.tab; $('settings-msg').textContent = ''; renderSettings(); $('settings').scrollTop = 0; });
const startup = () => { let s = {}; try { s = JSON.parse(localStorage.getItem('startup')) || {}; } catch {} return { home: true, ntp: true, away: 10, ...s }; };
const saveStartup = change => { let s = {}; try { s = JSON.parse(localStorage.getItem('startup')) || {}; } catch {} localStorage.setItem('startup', JSON.stringify({ ...s, ...change })); };
$('set-away').addEventListener('change', () => saveStartup({ away: +$('set-away').value }));
$('startup-log').addEventListener('click', async () => {
  try {
    const lines = await kaname.startupLog();
    await navigator.clipboard.writeText([`Kaname ${kaname.version}`, navigator.userAgent, JSON.stringify(startup()), ...lines].join('\n'));
    $('settings-msg').textContent = `${lines.length}件の記録をコピーしました。見たページのURLは入っていません。`;
  } catch { $('settings-msg').textContent = '記録を読めませんでした'; }
});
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
$('add-open').addEventListener('click', () => openAdd());
$('folder-new').addEventListener('click', () => openFolderDialog(null));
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
