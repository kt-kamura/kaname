'use strict';
/* 隔離された枠の中。拡張機能の権限も通信も使えないので、必要なことは外側（shell.js）に頼む */
(() => {
  const waiting = new Map();
  let nextId = 1, stored = new Map(), started = false;
  const send = msg => parent.postMessage(msg, '*');
  const call = (method, ...args) => new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    send({ type: 'call', id, method, args });
  });
  const define = (name, value, on = window) => Object.defineProperty(on, name, { value, configurable: true });

  // 本体のコードが普段どおりに書けるよう、同じ名前の代わりを置く
  define('localStorage', {
    getItem: k => stored.get(k) ?? null,
    setItem(k, v) {
      v = String(v);
      let size = v.length;
      for (const [key, value] of stored) if (key !== k) size += value.length;
      if (size > 4.5e6) throw new DOMException('保存できる量を超えました', 'QuotaExceededError');
      stored.set(k, v);
      send({ type: 'set', key: k, value: v });
    },
    removeItem(k) { stored.delete(k); send({ type: 'set', key: k, value: null }); },
  });
  define('fetch', async url => {
    const r = await call('fetch', String(url));
    const res = new Response(r.body, { status: r.status, headers: { 'content-type': r.type } });
    return define('url', r.url, res);
  });
  define('clipboard', { readText: () => call('clipRead'), writeText: text => call('clipWrite', String(text)) }, navigator);

  addEventListener('message', e => {
    if (e.source !== parent) return;
    const m = e.data;
    if (m.type === 'reply') {
      const w = waiting.get(m.id);
      waiting.delete(m.id);
      if (w) m.error ? w.reject(new Error(m.error)) : w.resolve(m.value);
    } else if (m.type === 'storage') {
      if (m.value === null) stored.delete(m.key); else stored.set(m.key, m.value);
      dispatchEvent(Object.assign(new Event('storage'), { key: m.key, newValue: m.value }));
    } else if (m.type === 'focus') dispatchEvent(new Event('focus'));
    else if (m.type === 'boot' && !started) { started = true; boot(m); }
  });

  function boot({ files, order, version, data, base, shell }) {
    stored = new Map(Object.entries(data));
    define('chrome', {
      history: { search: q => call('history', q) },
      tabs: { query: () => call('tabs') },
      runtime: { getURL: p => base + p },
    });
    define('kaname', {
      version, shell,
      open: (url, newTab = false) => send({ type: 'open', url: String(url), newTab }),
      saveFile: (name, text) => send({ type: 'save', name, text }),
      startupLog: () => call('startupLog'),
      checkUpdate: () => call('checkUpdate'),
      ready: () => send({ type: 'ready' }),
    });
    const failed = e => send({ type: 'failed', message: String(e.message || e) });
    addEventListener('error', failed);
    const style = document.createElement('style');
    style.textContent = files['style.css'];
    document.head.append(style);
    document.body.innerHTML = files['index.html'];
    for (const name of order) {
      const script = document.createElement('script');
      script.textContent = `${files[name]}\n//# sourceURL=${name}`;
      document.body.append(script);
    }
    removeEventListener('error', failed);
  }
  send({ type: 'hello' });
})();
