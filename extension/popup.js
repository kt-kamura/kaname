'use strict';
(async () => {
  let tab;
  try { [tab] = await chrome.tabs.query({ active: true, currentWindow: true }); } catch {}
  if (!tab?.url || !/^https?:/.test(tab.url)) {
    $('note').textContent = 'このページは追加できません。追加したいサイトを開いてから押してください。';
    $('add').hidden = true; $('name').parentElement.hidden = true;
    return;
  }
  const url = tab.url, k = knownOf(url);
  $('page').append(iconNode({ url, icon: guessIcon(url), name: tab.title || host(url) }), el('small', { textContent: host(url) }));
  $('name').value = (k && k[1] === url && k[0]) || (tab.title || host(url)).split(/\s*[|｜–—]\s*|\s+-\s+/)[0].slice(0, 24);
  const done = text => { $('note').textContent = text; $('add').disabled = true; };
  if (findSite(url) >= 0) return done('もう登録してあります');
  $('add').addEventListener('click', () => {
    load();
    if (findSite(url) >= 0) return done('もう登録してあります');
    const site = addSite(url, $('name').value);
    if (!site) return done(`登録は${MAX_SITES}個までです。ホームで1つ消してから追加してください。`);
    site.name = $('name').value.trim() || site.name;
    save();
    done('ホームに追加しました');
  });
})();
