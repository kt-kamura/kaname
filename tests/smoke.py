#!/usr/bin/env python3
"""拡張機能として実際に読み込んで確かめる。

  pip install playwright && playwright install chromium
  python3 tests/smoke.py
"""
import hashlib, json, pathlib, sys, tempfile
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
EXT = ROOT / "extension"
BASE = "chrome-extension://fihpbnhllinghlnoopmhgabomfhcaeaj/"
HOME = BASE + "newtab.html"
RAW = "https://raw.githubusercontent.com/kt-kamura/kaname/main/app/"
failed = []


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

    # 保存と読み込み
    f.locator("#open-settings").tap(); f.locator("[data-tab=keep]").tap()
    with page.expect_download() as d:
        f.locator("#backup").tap()
    saved = tempfile.mktemp(".json"); d.value.save_as(saved)
    f.evaluate("state.sites=[];save()")
    f.set_input_files("#restore-file", saved); page.wait_for_timeout(300)
    check("設定の保存と読み込み", "メルカリ" in f.evaluate("state.sites.map(s=>s.name)"))

    # 別の画面で追加
    pop = ctx.new_page()
    pop.add_init_script("chrome.tabs.query=async()=>[{url:'https://example.com/pop',title:'題名 | サイト'}]")
    pop.goto(BASE + "popup.html"); pop.wait_for_timeout(300); pop.click("#add"); pop.wait_for_timeout(300); pop.close()
    check("ブラウザのメニューから追加", "題名" in f.evaluate("state.sites.map(s=>s.name)"))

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
