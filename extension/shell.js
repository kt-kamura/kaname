'use strict';
/* 拡張機能の権限を持つ外側。やるのは3つだけ:
   1. 保存してある本体を、隔離された枠（sandbox.html）で動かす
   2. 枠の中からの頼みごとを、決まったものだけ引き受ける
   3. 裏で新しい本体を取っておき、次に開いたときに切り替える */
const SOURCE = 'https://raw.githubusercontent.com/kt-kamura/kaname/main/app/';
const SHELL = 2;                 // この外側が対応できる本体の世代。app/release.json の shell と比べる
const CHECK_EVERY = 10 * 60e3;   // 更新を見に行く間隔
const frame = document.getElementById('frame');
const post = (msg, transfer) => frame.contentWindow.postMessage(msg, '*', transfer);
const own = key => key.startsWith('kaname:'); // 本体のコードなど、枠の中に渡さないもの

const read = key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };

/* ---------- どの版を動かすか ---------- */
// 1.0.0 より前の試作版（7.0.0 など番号の大きいもの）が残っていても使わない
for (const k of ['code', 'bad', 'checked']) localStorage.removeItem(`kaname:${k}`);
function newer(a, b) { // a が b より新しいか
  const [x, y] = [a, b].map(v => String(v).split('.').map(Number));
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}
async function bundled() {
  const get = name => fetch(`app/${name}`).then(r => r.text());
  const release = JSON.parse(await get('release.json'));
  const names = Object.keys(release.files);
  const texts = await Promise.all(names.map(get));
  return { version: release.version, order: release.order, files: Object.fromEntries(names.map((n, i) => [n, texts[i]])) };
}
let running = null;
async function choose() {
  const saved = read('kaname:1:code'), bad = read('kaname:1:bad');
  const mine = chrome.runtime.getManifest().version;
  // 入れ直したZIPのほうが新しければそちらを使う。起動に失敗した版は使わない
  if (saved && saved.version !== bad && !newer(mine, saved.version)) return { ...saved, downloaded: true };
  return bundled();
}

/* ---------- 起動 ---------- */
let state = 'loading', watchdog;
const picked = choose();
async function boot() {
  running = await picked;
  const data = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!own(k)) data[k] = localStorage.getItem(k);
  }
  state = 'booting';
  if (running.downloaded) watchdog = setTimeout(() => { if (!document.hidden) giveUp('timeout'); }, 8000);
  const startup = localStorage.getItem('startup');
  if (startup !== null) shareStartup(startup);
  post({ type: 'boot', files: running.files, order: running.order, version: running.version, data, base: chrome.runtime.getURL(''), shell: SHELL });
}
// 取ってきた版が起動できなければ印を付け、ZIPに入っている版に戻す
function giveUp(why) {
  console.error('Kaname:', running.version, why);
  if (state !== 'booting' || !running.downloaded) return;
  state = 'failed';
  if (write('kaname:1:bad', running.version)) location.reload();
}

/* ---------- 更新 ---------- */
const hex = async text => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(b => b.toString(16).padStart(2, '0')).join('');
async function checkUpdate(force = false) {
  if (!force && Date.now() - (read('kaname:1:checked') || 0) < CHECK_EVERY) return null;
  const get = async name => {
    const r = await fetch(SOURCE + name, { cache: 'no-cache', credentials: 'omit' });
    if (!r.ok) throw new Error(`${name}: ${r.status}`);
    return r.text();
  };
  const release = JSON.parse(await get('release.json'));
  write('kaname:1:checked', Date.now());
  const version = release.version;
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('bad version');
  if (release.shell > SHELL) return { version, needsInstall: true };
  if (!newer(version, running.version) || version === read('kaname:1:bad') || read('kaname:1:code')?.version === version) return { version };
  const files = {};
  for (const [name, sum] of Object.entries(release.files)) {
    files[name] = await get(name);
    // 配信の途中で新旧が混ざったものを使わない
    if (await hex(files[name]) !== sum) throw new Error(`${name}: 内容が一致しません`);
  }
  if (!write('kaname:1:code', { version, order: release.order, files })) throw new Error('full');
  return { version };
}

/* アプリを開いたときの設定は、裏で動く background.js にも渡す */
async function shareStartup(text) {
  let value = {};
  try { value = JSON.parse(text) || {}; } catch {}
  await chrome.storage.local.set({ startup: value });
  chrome.runtime.sendMessage({ type: 'startup' }).catch(() => {});
}
const iAmHere = () => chrome.runtime.sendMessage({ type: 'here' }).catch(() => {});
iAmHere();
document.addEventListener('visibilitychange', () => { if (!document.hidden) iAmHere(); });

/* ---------- 頼みごと ---------- */
const isWeb = url => { try { return /^https?:$/.test(new URL(url).protocol); } catch { return false; } };
const methods = {
  async fetch(url) {
    if (!isWeb(url)) throw new Error('bad url');
    const r = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(8000) });
    const body = await r.arrayBuffer();
    if (body.byteLength > 5e6) throw new Error('too large');
    return { status: r.status < 200 ? 500 : r.status, url: r.url, type: r.headers.get('content-type') || '', body: [204, 205, 304].includes(r.status) ? null : body };
  },
  async history({ startTime, maxResults }) {
    const items = await chrome.history.search({ text: '', startTime: +startTime || 0, maxResults: Math.min(+maxResults || 100, 5000) });
    return items.map(({ url, title, visitCount, typedCount, lastVisitTime }) => ({ url, title, visitCount, typedCount, lastVisitTime }));
  },
  tabs: async () => (await chrome.tabs.query({})).map(({ url, title }) => ({ url, title })),
  clipRead: () => navigator.clipboard.readText(),
  clipWrite: text => navigator.clipboard.writeText(text),
  checkUpdate: () => checkUpdate(true),
  startupLog: async () => (await chrome.storage.local.get('log')).log || [],
};
addEventListener('message', async e => {
  if (e.source !== frame.contentWindow) return;
  const m = e.data;
  if (m.type === 'hello') boot();
  else if (m.type === 'open') {
    if (!isWeb(m.url)) return;
    if (m.newTab) chrome.tabs.create({ url: m.url, active: false }); else location.href = m.url;
  } else if (m.type === 'set') {
    if (typeof m.key !== 'string' || own(m.key)) return;
    if (m.key === 'startup') shareStartup(m.value);
    try { if (m.value === null) localStorage.removeItem(m.key); else localStorage.setItem(m.key, m.value); } catch (err) { console.error(err); }
  } else if (m.type === 'save') {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([m.text], { type: 'application/json' }));
    a.download = String(m.name);
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60e3);
  } else if (m.type === 'ready') {
    state = 'ready';
    clearTimeout(watchdog);
    // ZIPに入っている版も保存しておき、次からの起動を速くする
    if (!running.downloaded && running.version !== read('kaname:1:bad')) write('kaname:1:code', { version: running.version, order: running.order, files: running.files });
    setTimeout(() => checkUpdate().catch(err => console.warn('Kaname: 更新を確認できませんでした', err)), 3000);
  } else if (m.type === 'failed') giveUp(m.message);
  else if (m.type === 'call' && Object.hasOwn(methods, m.method)) {
    try { post({ type: 'reply', id: m.id, value: await methods[m.method](...m.args) }); }
    catch (err) { post({ type: 'reply', id: m.id, error: String(err?.message || err || 'error') }); }
  }
});
// 「Kanameに追加」など、別の画面で変わったことを中に伝える
addEventListener('storage', e => { if (e.key && !own(e.key)) post({ type: 'storage', key: e.key, value: e.newValue }); });
addEventListener('focus', () => post({ type: 'focus' }));

/* キーボードが画面に重なる端末では、その分だけ枠を縮めて検索バーを上に出す */
function fit() {
  const vv = visualViewport;
  if (vv.scale > 1.01) return;
  const covered = innerHeight - vv.height - vv.offsetTop;
  frame.style.height = covered > 60 ? `${vv.height + vv.offsetTop}px` : '';
}
visualViewport.addEventListener('resize', fit);
visualViewport.addEventListener('scroll', fit);
