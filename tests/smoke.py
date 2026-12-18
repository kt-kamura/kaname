#!/usr/bin/env python3
"""拡張機能として実際に読み込んで確かめる。

  pip install playwright && playwright install chromium
  python3 tests/smoke.py
"""
import hashlib, http.server, json, pathlib, re, sys, tempfile, threading
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
EXT = ROOT / "extension"
BASE = "chrome-extension://fihpbnhllinghlnoopmhgabomfhcaeaj/"
HOME = BASE + "newtab.html"
RAW = "https://raw.githubusercontent.com/kt-kamura/kaname/main/app/"
failed = []


class Page(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200); self.send_header("Content-Type", "text/html"); self.end_headers(); self.wfile.write(b"<title>read</title>ok")

    def log_message(self, *_):
        pass


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Page)
threading.Thread(target=server.serve_forever, daemon=True).start()
LOCAL = f"http://127.0.0.1:{server.server_port}"


def check(name, ok, info=""):
    print("OK " if ok else "NG ", name, info if not ok else "")
    if not ok:
        failed.append(name)


def make_release(version, shell=1, break_hash=False, **edits):
    files = {n: (ROOT / "app" / n).read_text("utf-8") for n in json.loads((ROOT / "app/release.json").read_text())["files"]}
    for name, (a, b) in edits.items():
        key = name.replace("_", ".")
        assert a in files[key]
        files[key] = files[key].replace(a, b, 1)
    sums = {n: hashlib.sha256(t.encode()).hexdigest() for n, t in files.items()}
    if break_hash:
        sums["app.js"] = "0" * 64
    order = json.loads((ROOT / "app/release.json").read_text())["order"]
    return {**files, "release.json": json.dumps({"version": version, "shell": shell, "order": order, "files": sums})}


with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(
        tempfile.mkdtemp(), channel="chromium", headless=True, accept_downloads=True, has_touch=True, locale="ja-JP",
        # 画面サイズの偽装を使うと、枠の下のほうにタップが届かなくなるので、本物のウィンドウで試す
        no_viewport=True,
        args=["--window-size=500,924", f"--disable-extensions-except={EXT}", f"--load-extension={EXT}"])
    remote, visits = {}, []

    def serve(route):
        url = route.request.url
        if url.startswith(RAW):
            body = remote.get(url[len(RAW):].split("?")[0])
            return route.fulfill(status=200 if body else 404, body=body or "", content_type="text/plain; charset=utf-8")
        route.fulfill(body="<title>ページ</title>ok", content_type="text/html; charset=utf-8")

    ctx.route("http*://**", serve)
    ctx.on("request", lambda r: visits.append(r.url) if r.is_navigation_request() and r.url.startswith("http") else None)
    page = ctx.pages[0]
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    def home():
        page.goto(HOME)
        frame = next(f for f in page.frames if f.url.endswith("sandbox.html"))
        frame.wait_for_selector(".site", timeout=10000)
        frame.wait_for_timeout(150)
        return frame

    def after(action):
        visits.clear()
        action()
        page.wait_for_timeout(500)
        return visits[:1]

    f = home()
    check("起動", f.locator(".site").count() == 8)
    check("入れたばかりなら更新の知らせは出さない", f.inner_text("#msg") == "")
    f.locator("#welcome-skip").tap()

    # 開く・検索
    check("サイトを開く", after(lambda: f.locator(".site").nth(1).tap()) == ["https://mail.google.com/"])
    f = home()
    f.fill("#q", "you")
    check("補完", f.inner_text("#rest") == "Tube", f.inner_text("#rest"))
    check("補完したサイトをEnterで開く", after(lambda: f.press("#q", "Enter")) == ["https://www.youtube.com/"])
    f = home(); f.fill("#q", "you")
    check("候補の検索の行", after(lambda: f.locator("#suggest a").first.tap()) == ["https://www.google.com/search?q=you"])
    f = home(); f.fill("#q", "東京")
    check("検索ボタン", after(lambda: f.locator("#go").tap()) == ["https://www.google.com/search?q=%E6%9D%B1%E4%BA%AC"])

    # キーボードの出し入れのように、途中で高さが変わっても下まで押せる
    f = home()
    win = ctx.new_cdp_session(page)
    wid = win.send("Browser.getWindowForTarget")["windowId"]
    resize = lambda h: (win.send("Browser.setWindowBounds", {"windowId": wid, "bounds": {"height": h}}), page.wait_for_timeout(400))
    resize(560); f.fill("#q", "you")
    low = after(lambda: f.locator("#suggest a").first.tap())
    resize(924)
    check("高さが縮んでも押せる", low == ["https://www.google.com/search?q=you"], low)
    f = home(); resize(560); resize(924); f.fill("#q", "東京")
    check("高さが戻っても押せる", after(lambda: f.locator("#go").tap()) == ["https://www.google.com/search?q=%E6%9D%B1%E4%BA%AC"])

    # 設定が残る
    f = home()
    f.locator("#open-settings").tap(); f.locator("[data-tab=find]").tap()
    f.locator("#set-default button", has_text="Kagi").tap()
    f = home()
    check("設定が残る", f.evaluate("engine.name") == "Kagi")
    f.evaluate("state.defaultEngine='google';save()")

    # 長押しで検索先を切り替え
    f = home()
    box = f.locator("#engine").bounding_box()
    x, y = box["x"] + 26, box["y"] + 26
    cdp = ctx.new_cdp_session(page)
    touch = lambda t, yy=None: cdp.send("Input.dispatchTouchEvent", {"type": t, "touchPoints": [] if yy is None else [{"x": x, "y": yy}]})
    touch("touchStart", y); page.wait_for_timeout(350)
    for k in range(1, 11):
        touch("touchMove", y - 16 * k)
    touch("touchEnd"); page.wait_for_timeout(100)
    check("長押しで切り替え", f.evaluate("engine.name") == "Claude", f.evaluate("engine.name"))

    # 履歴・クリップボード・タブ
    page.evaluate("chrome.history.addUrl({url:'https://tent.example.jp/a'})")
    f = home(); f.focus("#q"); page.wait_for_timeout(400)
    check("履歴を読む", f.evaluate("!visited.error"))
    f.fill("#q", "tent.ex")
    check("履歴の候補", "tent.example.jp" in f.locator("#suggest b").all_inner_texts(), f.locator("#suggest b").all_inner_texts())
    f = home()
    page.evaluate("navigator.clipboard.writeText('夜行 バス')")
    check("コピーした文字で検索", after(lambda: f.locator("#paste").tap()) == ["https://www.google.com/search?q=%E5%A4%9C%E8%A1%8C%20%E3%83%90%E3%82%B9"])
    f = home()
    f.locator(".add").tap(); f.fill("#add-q", "めるかり"); f.locator(".pick").first.tap(); f.locator("#add-dialog [data-close]").tap()
    f = home()
    check("サイトを追加", "メルカリ" in f.evaluate("state.sites.map(s=>s.name)"))

    # フォルダ
    names = lambda: f.locator("#sites .name").all_inner_texts()
    f.locator("#open-settings").tap(); f.locator("[data-tab=site]").tap(); f.locator("#folder-new").tap()
    f.fill("#folder-name", "Google")
    for n in ("Gmail", "地図"):
        f.locator("#folder-sites label", has_text=n).locator("input").check()
    f.locator("#folder-form .primary").tap(); f.locator("#settings [data-close]").tap()
    check("フォルダ: 作る", names().count("Google") == 1 and "Gmail" not in names(), names())
    f.locator(".folder").tap(); page.wait_for_timeout(300)
    check("フォルダ: 開く", names() == ["Gmail", "地図", "追加", "Google"], names())
    f.locator(".site.add").tap(); f.fill("#add-q", "ほんやく"); f.locator(".pick", has_text="Google翻訳").tap(); f.locator("#add-dialog [data-close]").tap()
    check("フォルダ: 中に追加", "Google翻訳" in names(), names())
    f.locator(".site.back").tap()
    check("フォルダ: 閉じる", "Amazon" in names() and "Gmail" not in names(), names())
    f.locator(".folder").tap(); page.wait_for_timeout(300)
    check("フォルダ: 中のサイトを開く", after(lambda: f.locator(".site", has_text="Gmail").tap()) == ["https://mail.google.com/"])
    f = home(); f.fill("#q", "gma")
    check("フォルダ: 中のサイトも補完", f.inner_text("#rest") == "il", f.inner_text("#rest"))
    f.fill("#q", ""); f.evaluate("document.activeElement.blur()")
    def toggle(on):
        f.locator("#open-settings").tap(); f.locator("[data-tab=look]").tap()
        f.get_by_label("フォルダにまとめる").set_checked(on); f.locator("#settings [data-close]").tap()
    toggle(False); f = home()
    check("フォルダ: オフなら普通に並ぶ", "Gmail" in names() and f.locator(".folder").count() == 0, names())
    toggle(True)
    check("フォルダ: オンに戻すと元どおり", f.locator(".folder").count() == 1 and "Gmail" not in names(), names())

    # 指で並べ替える
    at = lambda name: (lambda b: (b["x"] + b["width"] / 2, b["y"] + b["height"] / 2))(f.locator(".site", has_text=re.compile(f"^{re.escape(name)}$")).bounding_box())
    def finger(start, *path, hold=0, rest=0, lift=True):
        send = lambda t, p=None: cdp.send("Input.dispatchTouchEvent", {"type": t, "touchPoints": [] if p is None else [{"x": p[0], "y": p[1]}]})
        cdp = ctx.new_cdp_session(page)
        send("touchStart", start); page.wait_for_timeout(hold or 30)
        x, y = start
        for tx, ty in path:
            for k in range(1, 11):
                send("touchMove", (x + (tx - x) * k / 10, y + (ty - y) * k / 10)); page.wait_for_timeout(12)
            x, y = tx, ty
        page.wait_for_timeout(rest)
        if lift:
            send("touchEnd"); page.wait_for_timeout(350)
        return lambda: (send("touchEnd"), page.wait_for_timeout(350))
    order = lambda: [n for n in f.evaluate("toSlots().map(x=>x.folder||x.items[0].name)")]
    url = page.url

    check("すべらせてフォルダの中を選ぶ", after(lambda: finger(at("Google"), (at("Google")[0] - 30, at("Google")[1] - 30), (400, 500), (lambda: (300, 300))(), rest=50)) == [], "何もない所")
    f.evaluate("hideFolder()"); page.wait_for_timeout(100)
    g = at("Google"); f.locator(".folder").tap(); page.wait_for_timeout(300); target = at("Gmail"); f.locator(".back").tap(); page.wait_for_timeout(100)
    check("すべらせて離すと開く", after(lambda: finger(g, (g[0] - 20, g[1] - 20), target, rest=80)) == ["https://mail.google.com/"])
    f = home()
    before = order()
    lift = finger(at("YouTube"), hold=600, lift=False)
    check("長押しで並べ替えモード", f.evaluate("arranging") and f.locator("#arrange-hint").is_visible())
    lift()
    check("長押しして離しても、開かずモードのまま", page.url == url and f.evaluate("arranging") and not f.evaluate("document.querySelector('dialog[open]')"))
    finger(at("Claude"))
    check("モードの中で押すと編集", f.evaluate("document.getElementById('site-dialog').open")); f.locator("#site-dialog [data-close]").tap()
    a, b = at("YouTube"), at("X")
    c = at(before[before.index("X") + 1])
    finger(a, ((b[0] + c[0]) / 2, (b[1] + c[1]) / 2))
    now = order()
    check("運んで並べ替え", now != before and sorted(now) == sorted(before) and abs(now.index("YouTube") - before.index("X")) <= 1, [before, now])
    finger(at("ニュース"), at("X"), rest=500)
    check("重ねるとフォルダ", "フォルダ" in order() and "X" not in order() and "ニュース" not in order(), order())
    finger(at("Amazon"), at("フォルダ"), rest=500)
    check("フォルダに重ねると中に入る", f.evaluate("inFolder('フォルダ').length") == 3)
    f.locator(".site.back").tap(); page.wait_for_timeout(150)
    check("完了で終わる", not f.evaluate("arranging") and f.locator(".site.add").is_visible())
    f.locator(".folder", has_text="フォルダ").tap(); page.wait_for_timeout(300)
    x = at("Amazon"); pv = at("フォルダ")
    finger(x, pv, hold=600, rest=100)
    check("フォルダの外に出す", f.evaluate("inFolder('フォルダ').length") == 2 and "Amazon" not in names(), names())
    finger(at("X"), at("フォルダ"), rest=100)
    check("残り1つでフォルダを解く", "フォルダ" not in order() and "X" in order() and "ニュース" in order(), order())
    f.evaluate("stopArrange()"); f = home()
    check("並びが残る", "フォルダ" not in order() and len(order()) == len(before), order())
    f.evaluate("state.layout='grid';save();renderSites()"); page.wait_for_timeout(100)
    before = order(); finger(at(before[0]), at(before[2]), (at(before[2])[0] + 40, at(before[2])[1]), hold=600)
    check("横並びでも並べ替え", order() != before and sorted(order()) == sorted(before), order())
    finger(at(order()[0]) if order()[0] != "Google" else at(order()[1]), at("メルカリ"), rest=500)
    check("横並びでも重ねてフォルダ", len(order()) == len(before) - 1, order())
    f.evaluate("stopArrange();state.layout='right';for(const s of state.sites)if(s.group!=='Google')delete s.group;save();renderSites()"); page.wait_for_timeout(100)
    f.evaluate("for(let i=0;i<9;i++)addSite('https://s'+i+'.example.com/','s'+i);renderSites()")
    f.evaluate("window.n=state.sites.length;localStorage.setItem('folders','off');renderSites()")
    check("フォルダ: 多すぎてもオフで全部出る", f.locator("a.site").count() == f.evaluate("n"))
    f.evaluate("localStorage.removeItem('folders');state.sites=state.sites.filter(s=>!/example/.test(s.url));save();renderSites()")

    # 保存と読み込み
    f.locator("#open-settings").tap(); f.locator("[data-tab=keep]").tap()
    with page.expect_download() as d:
        f.locator("#backup").tap()
    saved = tempfile.mktemp(".json"); d.value.save_as(saved)
    f.evaluate("state.sites=[];save()")
    f.set_input_files("#restore-file", saved); page.wait_for_timeout(300)
    check("設定の保存と読み込み", "メルカリ" in f.evaluate("state.sites.map(s=>s.name)") and f.locator(".folder").count() == 1)

    # 別の画面で追加
    pop = ctx.new_page()
    pop.add_init_script("chrome.tabs.query=async()=>[{url:'https://example.com/pop',title:'題名 | サイト'}]")
    pop.goto(BASE + "popup.html"); pop.wait_for_timeout(300); pop.click("#add"); pop.wait_for_timeout(300); pop.close()
    check("ブラウザのメニューから追加", "題名" in f.evaluate("state.sites.map(s=>s.name)"))

    # アプリを開いたとき
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    tabs = lambda: sw.evaluate("chrome.tabs.query({}).then(t=>t.map(x=>[x.active,(x.url||'').slice(0,60)]))")
    active = lambda: next(u for a, u in tabs() if a)
    idle = lambda: page.wait_for_timeout(2700)
    web = ctx.new_page(); web.goto(LOCAL + "/read"); web.bring_to_front(); idle()
    # 画面から離れて戻ったことにする（テスト用のブラウザでは、画面は隠れたことにならない）
    leave = lambda ms: sw.evaluate("""async ms => {
        const [tab] = await chrome.tabs.query({ active: true });
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, args: [ms], func: async ms => {
            let hidden = true;
            Object.defineProperty(document, 'hidden', { get: () => hidden, configurable: true });
            document.dispatchEvent(new Event('visibilitychange'));
            await new Promise(r => setTimeout(r, ms));
            hidden = false;
            document.dispatchEvent(new Event('visibilitychange'));
        } });
    }""", ms)
    n = len(tabs())
    reg = sw.evaluate("chrome.scripting.getRegisteredContentScripts().then(r=>r.map(x=>x.id))")
    check("開いたとき: 見張りが入っている", reg == ["wake"], reg)
    sw.evaluate("wake('試験', 4000)"); check("開いたとき: 短い間ならそのまま", active().startswith(LOCAL), tabs())
    sw.evaluate("lastSwitch=Date.now();wake('試験', 60000)"); check("開いたとき: タブの切り替えではそのまま", active().startswith(LOCAL))
    idle(); sw.evaluate("lastCreated=Date.now();wake('試験', 60000)"); check("開いたとき: リンクから開いたならそのまま", active().startswith(LOCAL))
    idle(); sw.evaluate("wake('試験', 60000)")
    check("開いたとき: 開いているKanameを出す", "newtab" in active() and len(tabs()) == n, tabs())
    sw.evaluate("chrome.storage.local.set({startup:{away:2}})")
    web.bring_to_front(); idle(); leave(2500); page.wait_for_timeout(1500)
    check("開いたとき: 離れて戻るとページ側の見張りが気づく", "newtab" in active(), sw.evaluate("chrome.storage.local.get('log').then(r=>r.log.slice(-3))"))
    sw.evaluate("chrome.storage.local.remove('startup')")
    f = home(); f.locator("#open-settings").tap(); f.locator("[data-tab=site]").tap()
    f.get_by_label("開くたびにKanameを出す").uncheck(); page.wait_for_timeout(200)
    web.bring_to_front(); idle(); sw.evaluate("wake('試験', 60000)")
    check("開いたとき: オフなら何もしない", active().startswith(LOCAL), tabs())
    page.bring_to_front(); f.get_by_label("開くたびにKanameを出す").check(); f.locator("#set-away").select_option("3"); page.wait_for_timeout(200)
    check("開いたとき: 設定が伝わる", sw.evaluate("settings()")["away"] == 3)
    check("開いたとき: 記録に見たページのURLを残さない", "127.0.0.1" not in " ".join(sw.evaluate("chrome.storage.local.get('log').then(r=>r.log)")))
    # 標準のホームの代わりに chrome://version を使う
    sw.evaluate("chrome.storage.local.set({startup:{urls:['chrome://version','chrome://newtab']}})")
    web.goto("chrome://version"); web.wait_for_timeout(1500)
    check("標準のホームをKanameに替える", web.url == HOME, web.url)
    web.goto("chrome://newtab"); web.wait_for_timeout(1500)
    check("Kanameが出ているなら替えない", sw.evaluate("chrome.storage.local.get('log').then(r=>r.log.filter(x=>x.includes('替えた')).length)") == 1)
    web.close(); page.bring_to_front(); sw.evaluate("chrome.storage.local.remove('startup')")

    # 隔離: 枠の中のコードは、拡張機能の権限にも通信にも直接は触れない
    check("隔離: 拡張機能のAPIがない", f.evaluate("typeof chrome.bookmarks === 'undefined' && typeof chrome.tabs.create === 'undefined'"))
    check("隔離: 直接は通信できない", f.evaluate("new Promise(r=>{const x=new XMLHttpRequest();x.onload=()=>r(false);x.onerror=()=>r(true);try{x.open('GET','https://example.com/');x.send()}catch{r(true)}})"))
    check("隔離: javascript: を開かない", after(lambda: f.evaluate("kaname.open('javascript:alert(1)')")) == [])
    f.evaluate("localStorage.setItem('kaname:1:code','x')"); page.wait_for_timeout(100)
    check("隔離: 本体の保存場所を書き換えられない", page.evaluate("localStorage.getItem('kaname:1:code')") != 'x')

    # 番号の大きい試作版が残っていても、今の版で動く
    page.evaluate("localStorage.setItem('kaname:code', JSON.stringify({version:'7.0.0',order:[],files:{}}))")
    f = home()
    now = json.loads((ROOT / "app/release.json").read_text())["version"]
    check("試作版の残りを使わない", f.evaluate("kaname.version") == now and "メルカリ" in f.evaluate("state.sites.map(s=>s.name)"))

    # 更新
    update = lambda: page.evaluate("""([raw, files]) => {
        window.realFetch ??= window.fetch;
        window.fetch = (u, o) => String(u).startsWith(raw) ? Promise.resolve(new Response(files[String(u).slice(raw.length)])) : realFetch(u, o);
        return checkUpdate(true).then(r => r, e => ({ error: String(e) }));
    }""", [RAW, remote])
    remote.update(make_release("99.0.0", break_hash=True)); r = update()
    check("更新: 中身が合わなければ使わない", "error" in r and '99.0.0' not in page.evaluate("localStorage.getItem('kaname:1:code')"), r)
    remote.update(make_release("99.0.0", shell=99))
    check("更新: 世代が違えば入れ直しを案内", update().get("needsInstall") is True)
    remote.update(make_release("99.0.0", index_html=('<div id="home">', '<div id="home" data-new="1">'))); update()
    f = home()
    check("更新: 次に開くと新しい版", f.evaluate("kaname.version") == "99.0.0" and f.locator("[data-new]").count() == 1)
    check("更新: 届いたことを知らせる", f.inner_text("#msg") == "99.0.0 に更新しました", f.inner_text("#msg"))
    f = home()
    check("更新: 知らせるのは一度だけ", f.inner_text("#msg") == "")
    check("更新: 登録したサイトは残る", "メルカリ" in f.evaluate("state.sites.map(s=>s.name)"))
    ctx.set_offline(True); f = home()
    check("電波がなくても開く", f.evaluate("kaname.version") == "99.0.0")
    ctx.set_offline(False)
    remote.update(make_release("99.0.1", app_js=("'use strict';", "'use strict'; throw new Error('壊れた版');"))); update()
    errors.clear()
    page.goto(HOME); page.wait_for_timeout(1500); f = home()
    check("更新: 壊れた版なら元に戻る", f.evaluate("kaname.version") != "99.0.1", f.evaluate("kaname.version"))
    errors.clear()
    home(); page.wait_for_timeout(200)
    check("エラーなし", not errors, errors)
    print("起動の目安", page.evaluate("performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd.toFixed()"), "ms")
    ctx.close()

print("\nすべて通りました" if not failed else f"\n失敗: {failed}")
sys.exit(bool(failed))
