'use strict';
/* アプリを開いたときの動き
   1. しばらく離れてから戻ったら（または起動したら）、Kanameのタブを出す
   2. ブラウザ標準のホームが出たら、Kanameに替える
   どう動くかは設定（startup）で決まる。初期値も本体の更新だけで変えられる */
const HOME = chrome.runtime.getURL('newtab.html');
const DEFAULTS = {
  home: true, away: 10, ntp: true, script: true, wait: 350,
  urls: ['chrome://newtab', 'chrome-native://newtab', 'chrome://new-tab-page', 'chrome://new-tab-page-third-party'],
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const isWeb = url => /^https?:/.test(url || '');
const settings = async () => ({ ...DEFAULTS, ...(await chrome.storage.local.get('startup')).startup });
// 起動直後に上書きされる前に、前回最後に見ていたページを読んでおく
const before = chrome.storage.local.get('last').then(r => r.last).catch(() => undefined);
let lastSwitch = 0, lastCreated = 0, busy = false;
const here = new Set();

/* うまく動かないときに調べるための記録。見たページのURLは残さず「web」とだけ書く */
let writing = Promise.resolve();
function log(what) {
  writing = writing.then(async () => {
    const { log: old = [] } = await chrome.storage.local.get('log');
    await chrome.storage.local.set({ log: [...old, `${new Date().toISOString().slice(5, 19)} ${what}`].slice(-40) });
  }).catch(() => {});
  return writing;
}
const show = url => (isWeb(url) ? 'web' : url ? url.slice(0, 60) : '(なし)');

async function ours() {
  const ids = new Set(here);
  try { for (const c of await chrome.runtime.getContexts({ contextTypes: ['TAB'] })) if (c.documentUrl?.startsWith(HOME)) ids.add(c.tabId); } catch {}
  return ids;
}
async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab || (await chrome.tabs.query({ active: true }))[0];
}
async function goHome(why) {
  if (busy) return;
  busy = true;
  try {
    const tab = await activeTab(), mine = await ours();
    if (tab?.incognito) return log(`${why}: シークレットなので何もしない`);
    if (tab && (mine.has(tab.id) || tab.url?.startsWith(HOME))) return log(`${why}: もうKaname`);
    // すでに開いているKanameがあれば、それを出す（タブを増やさない）
    for (const id of mine) {
      const t = await chrome.tabs.get(id).catch(() => null);
      if (t && !t.incognito && (!tab || t.windowId === tab.windowId)) { await chrome.tabs.update(id, { active: true }); return log(`${why}: 開いていたKanameへ`); }
      if (!t) here.delete(id);
    }
    await chrome.tabs.create({ url: HOME, active: true });
    return log(`${why}: 新しくKanameを開いた`);
  } catch (e) { return log(`${why}: 失敗 ${e.message}`); } finally { setTimeout(() => { busy = false; }, 1000); }
}

/* ---------- 戻ってきたとき ---------- */
async function wake(why, away) {
  const s = await settings();
  if (!s.home) return;
  if (away < s.away * 1000) return log(`${why}: ${Math.round(away / 1000)}秒なのでそのまま`);
  await sleep(s.wait);
  // タブを切り替えただけ、ほかのアプリからリンクを開いただけなら、そのまま見せる
  if (Date.now() - lastSwitch < 1500) return log(`${why}: タブの切り替え`);
  if (Date.now() - lastCreated < 2500) return log(`${why}: 新しいタブ・リンク`);
  return goHome(`${why} ${Math.round(away / 1000)}秒`);
}
chrome.windows?.onFocusChanged?.addListener(async id => {
  if (id === chrome.windows.WINDOW_ID_NONE) { await chrome.storage.session.set({ lost: Date.now() }); return; }
  const { lost } = await chrome.storage.session.get('lost');
  if (!lost) return;
  await chrome.storage.session.remove('lost');
  wake('窓', Date.now() - lost);
});
chrome.runtime.onMessage.addListener((m, sender) => {
  if (m?.type === 'here' && sender.tab) here.add(sender.tab.id);
  if (m?.type === 'wake' && sender.tab?.active) wake('ページ', +m.away || 0);
  if (m?.type === 'startup') prepare();
});
chrome.runtime.onStartup.addListener(async () => {
  const s = await settings();
  await prepare();
  if (!s.home) return;
  const last = await before;
  await sleep(700);
  const tab = await activeTab().catch(() => null);
  // 前回と違うページなら、ほかのアプリからリンクで開かれたとみなす
  if (tab && isWeb(tab.url) && last && tab.url !== last) return log('起動: リンクから');
  goHome('起動');
});

/* ---------- 標準のホームが出たとき ---------- */
const replaced = new Map();
async function checkNtp(id) {
  const s = await settings();
  if (!s.ntp) return;
  const isNtp = t => { const u = (t.url || t.pendingUrl || '').replace(/\/+$/, ''); return s.urls.includes(u); };
  let tab = await chrome.tabs.get(id).catch(() => null);
  if (!tab || tab.incognito || !isNtp(tab)) return;
  // Kanameが新しいタブとして出ているときも、URLは同じに見える。本当に標準のホームかを確かめる
  await sleep(s.wait);
  if ((await ours()).has(id)) return;
  tab = await chrome.tabs.get(id).catch(() => null);
  if (!tab || !isNtp(tab) || Date.now() - (replaced.get(id) || 0) < 5000) return;
  replaced.set(id, Date.now());
  await chrome.tabs.update(id, { url: HOME }).then(() => log(`標準のホームを替えた ${show(tab.url)}`), e => log(`替えられない ${show(tab.url)} ${e.message}`));
}
const remember = tab => { if (tab?.active && !tab.incognito && tab.url) chrome.storage.local.set({ last: tab.url }); };
chrome.tabs.onCreated.addListener(tab => { lastCreated = Date.now(); checkNtp(tab.id); });
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  lastSwitch = Date.now();
  checkNtp(tabId);
  remember(await chrome.tabs.get(tabId).catch(() => null));
});
chrome.tabs.onUpdated.addListener((id, change, tab) => {
  if (change.url || change.status === 'complete') { checkNtp(id); remember(tab); }
  if (change.url && !change.url.startsWith(HOME) && !DEFAULTS.urls.some(u => change.url.startsWith(u))) here.delete(id);
});
chrome.tabs.onRemoved.addListener(id => { here.delete(id); replaced.delete(id); });

/* ページ側の見張り（wake.js）は、使う設定のときだけ入れる */
async function prepare() {
  const s = await settings();
  try {
    await chrome.scripting.unregisterContentScripts({ ids: ['wake'] }).catch(() => {});
    if (s.home && s.script) await chrome.scripting.registerContentScripts([{ id: 'wake', js: ['wake.js'], matches: ['https://*/*', 'http://*/*'], runAt: 'document_start' }]);
  } catch (e) { log(`見張りを入れられない ${e.message}`); }
}
chrome.runtime.onInstalled.addListener(prepare);
