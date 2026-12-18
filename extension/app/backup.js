'use strict';
// 設定の保存と読み込み
const isWeb = u => { try { return /^https?:$/.test(new URL(u).protocol); } catch { return false; } };
const isImg = d => typeof d === 'string' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(d);

function pack(full) {
  const out = { app: 'kaname', home: state, folders: foldersOn(), startup: startup() };
  if (full) { readIcons(); out.icons = iconCache; out.wall = wall || null; }
  return JSON.stringify(out);
}
// 壊れたファイルや別のファイルで今の設定を消さないよう、確かめてから入れ替える
function unpack(text) {
  const data = JSON.parse(text), h = data.home;
  if (!['kaname', 'my-home'].includes(data.app) || !h || !Array.isArray(h.sites)) throw new Error('not a backup');
  const next = {}, strs = a => Array.isArray(a) ? a.filter(x => typeof x === 'string') : [];
  next.sites = h.sites.filter(s => s && isWeb(s.url) && typeof s.name === 'string').slice(0, MAX_TOTAL)
    .map(s => ({ name: s.name, url: s.url, icon: String(s.icon || 'globe'), line: !!s.line, ...(typeof s.group === 'string' && s.group && { group: s.group.slice(0, 24) }) }));
  next.custom = (Array.isArray(h.custom) ? h.custom : []).filter(e => e && isWeb(e.url) && e.url.includes('%s') && typeof e.name === 'string' && typeof e.id === 'string')
    .map(e => ({ id: e.id, name: e.name, icon: 'globe', url: e.url }));
  next.engines = strs(h.engines); next.hidden = strs(h.hidden);
  if (h.layout in LAYOUTS) next.layout = h.layout;
  if (h.wheel in WHEELS) next.wheel = h.wheel;
  if (typeof h.defaultEngine === 'string') next.defaultEngine = h.defaultEngine;
  if (/^#[0-9a-f]{6}$/i.test(h.bg)) next.bg = h.bg;
  if (h.dim >= 0 && h.dim <= 85) next.dim = +h.dim;
  for (const k of ['labels', 'realIcons', 'clock', 'history']) if (typeof h[k] === 'boolean') next[k] = h[k];
  Object.assign(state, next);
  if (!save()) throw new Error('full');
  try {
    if (data.folders === false) localStorage.setItem('folders', 'off'); else localStorage.removeItem('folders');
    const st = data.startup;
    if (st && typeof st === 'object') saveStartup({ home: st.home !== false, ntp: st.ntp !== false, away: [3, 10, 60, 600].includes(st.away) ? st.away : 10 });
    if (data.icons) localStorage.setItem('icons', JSON.stringify(Object.fromEntries(Object.entries(data.icons).filter(([u, i]) => isWeb(u) && i && isImg(i.d)))));
    if ('wall' in data) { if (isImg(data.wall)) localStorage.setItem('wall', data.wall); else localStorage.removeItem('wall'); }
  } catch {}
  readIcons();
  engine = defaultEngine();
  $('welcome').hidden = true;
  applyLook(); renderSites(); renderEngine(); wantHistory();
  if ($('settings').open) renderSettings();
}
function tell(text) { if ($('settings').open) $('settings-msg').textContent = text; else say(text); }
function tryUnpack(text) {
  try { unpack(text); tell('前の設定を読み込みました'); }
  catch { tell('読み込めませんでした。このホームで保存したものか確かめてください。今の設定はそのままです。'); }
}
$('backup').addEventListener('click', () => {
  const d = new Date(), day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('');
  kaname.saveFile(`kaname-settings-${day}.json`, pack(true));
  tell('保存を始めました。ダウンロードに kaname-settings のファイルがあるか確かめてください。');
});
$('backup-copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(pack(false)); tell('コピーしました。メモアプリなどに貼っておいてください。'); }
  catch { tell('コピーできませんでした。ファイルに保存するほうを使ってください。'); }
});
$('restore-paste').addEventListener('click', async () => {
  let text;
  try { text = await navigator.clipboard.readText(); } catch { tell('コピーした文字を読み取れませんでした。'); return; }
  tryUnpack(text);
});
for (const id of ['restore', 'welcome-load']) $(id).addEventListener('click', () => $('restore-file').click());
$('restore-file').addEventListener('change', async () => {
  const file = $('restore-file').files[0];
  $('restore-file').value = '';
  if (file) tryUnpack(await file.text());
});
// 入れたばかりのときだけ、読み込むかどうかを聞く
try { $('welcome').hidden = localStorage.getItem('home') !== null; } catch {}
$('welcome-skip').addEventListener('click', () => { save(); $('welcome').hidden = true; });
$('q').addEventListener('focus', () => { $('welcome').hidden = true; });

/* ---------- 更新 ---------- */
const showVersion = (text = '') => { $('version').textContent = `今の版: ${kaname.version}${text ? `。${text}` : ''}`; };
showVersion();
$('check-update').addEventListener('click', async () => {
  $('check-update').disabled = true;
  showVersion('確認しています');
  const r = await kaname.checkUpdate().catch(() => ({ error: true }));
  $('check-update').disabled = false;
  showVersion(r.error ? '確認できませんでした。通信を確かめてください'
    : r.needsInstall ? '新しい版は、拡張機能のZIPの入れ直しが必要です'
    : r.version === kaname.version ? '最新です' : `${r.version} を用意しました。次に新しいタブを開くと切り替わります`);
});
// 更新が届いて最初に開いたときだけ知らせる（入れたばかりのときは出さない）
if (localStorage.getItem('version') !== kaname.version) {
  if (localStorage.getItem('home') !== null) say(`${kaname.version} に更新しました`);
  try { localStorage.setItem('version', kaname.version); } catch {}
}
kaname.ready();
