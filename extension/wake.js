// 画面から離れていた時間だけを知らせる。ページの中身は読まない
(() => {
  let since = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { since = Date.now(); return; }
    const away = since ? Date.now() - since : 0;
    since = 0;
    if (away >= 2000) try { chrome.runtime.sendMessage({ type: 'wake', away }).catch(() => {}); } catch {}
  });
})();
