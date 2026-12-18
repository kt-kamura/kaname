#!/usr/bin/env python3
"""README用の画面写真 docs/*.png を撮り直す（線画アイコンで撮る）。"""
import pathlib, tempfile
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
EXT = ROOT / "extension"
HOME = "chrome-extension://fihpbnhllinghlnoopmhgabomfhcaeaj/newtab.html"

with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(
        tempfile.mkdtemp(), channel="chromium", headless=True, locale="ja-JP", has_touch=True,
        viewport={"width": 390, "height": 780}, device_scale_factor=2,
        args=[f"--disable-extensions-except={EXT}", f"--load-extension={EXT}"])
    page = ctx.pages[0]

    def home(setup=""):
        page.goto(HOME)
        f = next(x for x in page.frames if x.url.endswith("sandbox.html"))
        f.wait_for_selector(".site")
        f.evaluate("state.realIcons=false;state.history=false;" + setup + ";save();applyLook();renderSites();renderEngine();document.getElementById('welcome').hidden=true")
        page.wait_for_timeout(300)
        return f

    shot = lambda name: page.screenshot(path=ROOT / f"docs/{name}.png")
    home(); shot("home")
    f = home("state.sites=KNOWN.filter(k=>['YouTube','Gmail','Claude','Googleマップ','Yahoo!ニュース','X','Amazon','GitHub','Spotify','Wikipedia','note','食べログ','メルカリ'].includes(k[0])).map(k=>({name:k[0],url:k[1],icon:k[3]}))")
    shot("many")
    f = home(); f.fill("#q", "you"); page.wait_for_timeout(200); shot("suggest")
    f = home(); f.evaluate("hold={};openWheel('list');hold.index=2;drawWheel()"); page.wait_for_timeout(200); shot("wheel")
    f = home(); f.evaluate("document.getElementById('open-settings').click()"); page.wait_for_timeout(300); shot("settings")
    f = home(); f.evaluate("document.getElementById('settings').close?.();openAdd()"); page.wait_for_timeout(400)
    f.evaluate("openTabs=[];renderAdd()"); shot("add")
    ctx.close()
