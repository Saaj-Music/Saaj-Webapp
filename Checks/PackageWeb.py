"""Collect only the static browser distribution. Run from any directory."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
from html.parser import HTMLParser
from urllib.parse import urlsplit
import re

root = Path(__file__).resolve().parents[1]
archive = root / "dist" / "Saaj-Web.zip"
archive.parent.mkdir(parents=True, exist_ok=True)
assets = {p.relative_to(root).as_posix() for folder in (root, root / "assets", root / "vendor")
          for p in (folder.glob("*") if folder == root else folder.rglob("*"))
          if p.is_file() and not p.is_symlink() and not any(
              name.startswith(".") or name in ("node_modules", "__pycache__") for name in p.relative_to(root).parts)
          and (p.relative_to(root).parts[0] in ("assets", "vendor")
               or (p.parent == root and p.suffix in (".css", ".js", ".html", ".webmanifest")))}
assert {"index.html", "terms.html", "privacy.html", "credits.html", "assets/yaman.wav"} <= assets
assert {"vendor/basic-pitch/" + f for f in ("LICENSE.txt", "pitch.wasm", "pitch-scalar.wasm")} <= assets

class CheckLinks(HTMLParser):
    def handle_starttag(self, tag, attrs):
        for name, value in attrs:
            if name not in ("src", "href") or not value:
                continue
            parts = urlsplit(value)
            if not parts.scheme and parts.path not in ("", "./"):
                assert parts.path.removeprefix("./") in assets, value

for name in assets:
    file = root / name
    if file.suffix == ".html":
        CheckLinks().feed(file.read_text())
    if file.suffix == ".js":
        for target in re.findall(r"""['"](\.[./][^'"\s]+\.js)['"]""", file.read_text()):
            ref = (file.parent / target).resolve().relative_to(root).as_posix()
            assert ref in assets, ref

with ZipFile(archive, "w", ZIP_DEFLATED) as bundle:
    for name in sorted(assets):
        bundle.write(root / name, name)
with ZipFile(archive) as bundle:
    assert not bundle.testzip()
print(f"{len(assets)} files verified in {archive.name}")
