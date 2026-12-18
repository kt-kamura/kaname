#!/usr/bin/env python3
"""app/ を変えたあとに実行する。

  python3 tools/build.py 1.0.1

app/release.json（版と各ファイルのハッシュ）を作り、extension/app/ に写して、
dist/kaname.zip を作り直す。push すると、入れてある Kaname が自動で新しくなる。
"""
import hashlib, json, pathlib, re, shutil, sys, zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
APP, EXT, DIST = ROOT / "app", ROOT / "extension", ROOT / "dist"
ORDER = ["data.js", "core.js", "history.js", "app.js", "backup.js"]
# app/ が動くのに必要な外側の世代（extension/shell.js の SHELL）。
# 古い外側でも動くうちは上げない。上げると、古い外側には入れ直しの案内だけが出る
NEEDS_SHELL = 1

old = json.loads((APP / "release.json").read_text("utf-8")) if (APP / "release.json").exists() else {"version": "0.0.0"}
version = sys.argv[1] if len(sys.argv) > 1 else old["version"]
if not re.fullmatch(r"\d+\.\d+\.\d+", version):
    sys.exit("版は 1.0.1 のような形にしてください")

files = {n: hashlib.sha256((APP / n).read_bytes()).hexdigest() for n in ["index.html", "style.css", *ORDER]}
if files != old.get("files") and version == old["version"]:
    sys.exit(f"中身が変わっています。{old['version']} より新しい版を指定してください")
release = {"version": version, "shell": NEEDS_SHELL, "order": ORDER, "files": files}
(APP / "release.json").write_text(json.dumps(release, indent=2) + "\n", "utf-8")

manifest = EXT / "manifest.json"
data = json.loads(manifest.read_text("utf-8"))
data["version"] = version
manifest.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", "utf-8")

shutil.rmtree(EXT / "app", ignore_errors=True)
shutil.copytree(APP, EXT / "app")
DIST.mkdir(exist_ok=True)
with zipfile.ZipFile(DIST / "kaname.zip", "w", zipfile.ZIP_DEFLATED) as z:
    for f in sorted(EXT.rglob("*")):
        if f.is_file():
            # 時刻を固定して、中身が同じなら同じZIPになるようにする
            info = zipfile.ZipInfo(str(f.relative_to(EXT)), (2026, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(info, f.read_bytes())
print(f"{version} を作りました: dist/kaname.zip")
