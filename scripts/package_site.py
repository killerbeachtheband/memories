"""Package only browser assets, keeping automation code out of the deployed site."""
from pathlib import Path
import shutil
import hashlib
import re
import json
from image_assets import optimize_cover


def minify_css(css):
    """Conservative CSS minification for the deployed copy only.

    The source stylesheet accumulates override layers with long comments
    (about a fifth of its bytes). Strip comments and collapse whitespace
    outside strings; keep single spaces where CSS needs them (descendant
    selectors, calc() operators, media-query keywords).
    """
    out = []
    strings = []
    i, n = 0, len(css)
    while i < n:
        ch = css[i]
        if ch in "\"'":
            j = i + 1
            while j < n and css[j] != ch:
                j += 2 if css[j] == "\\" else 1
            strings.append(css[i:j + 1])
            out.append(f"\x00{len(strings) - 1}\x00")
            i = j + 1
        elif css.startswith("/*", i):
            end = css.find("*/", i + 2)
            i = n if end < 0 else end + 2
            out.append(" ")
        elif ch.isspace():
            j = i
            while j < n and css[j].isspace():
                j += 1
            out.append(" ")
            i = j
        else:
            out.append(ch)
            i += 1
    css = "".join(out)
    css = re.sub(r"\s*([{}:;,>])\s*", r"\1", css)
    css = css.replace(";}", "}")
    css = re.sub(r"\x00(\d+)\x00", lambda m: strings[int(m[1])], css)
    return css.strip()


def read_archive(path):
    raw = path.read_text(encoding="utf-8")
    return json.loads(raw[raw.index("{"):].strip().removesuffix(";"))

root = Path(__file__).resolve().parents[1]
dest = root / "_site"
if dest.exists():
    if dest.is_symlink() or dest.resolve().parent != root.resolve():
        raise ValueError("Refusing to clean an output directory outside the repository")
    shutil.rmtree(dest)
dest.mkdir(exist_ok=True)
for name in ("index.html", "floating.css", "reference-tokens.css", "archive.js", "paper.js", "section-scroll.js", "detail-transition.js", "collection-snap.js", "floating.js", "data.js", "killer-beach-logo.png", ".nojekyll"):
    out = dest / name
    out.parent.mkdir(parents=True, exist_ok=True)
    if name.endswith(".css"):
        out.write_text(minify_css((root / name).read_text(encoding="utf-8")), encoding="utf-8")
    else:
        shutil.copyfile(root / name, out)
archive = read_archive(root / "data.js")
original_bytes = published_bytes = 0
for entry in archive["entries"]:
    if entry.get("cover"):
        try:
            relative, before, after, width, height = optimize_cover(root, dest, entry["cover"])
        except FileNotFoundError:
            # A cover path without its file must not break the whole publish;
            # the entry falls back to its typographic cover on the site.
            entry["cover"] = None
            entry.pop("coverWidth", None)
            entry.pop("coverHeight", None)
            continue
        entry["cover"] = relative
        if width and height:
            entry["coverWidth"] = width
            entry["coverHeight"] = height
        else:
            entry.pop("coverWidth", None)
            entry.pop("coverHeight", None)
        original_bytes += before
        published_bytes += after
(dest / "data.js").write_text("const ARCHIVE = " + json.dumps(archive, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
html = (dest / "index.html").read_text(encoding="utf-8")
def version(match):
    path = match[2]
    digest = hashlib.sha256((dest / path).read_bytes()).hexdigest()[:12]
    return f'{match[1]}="{path}?v={digest}"'
html = re.sub(r'(src|href)="([^"?]+\.(?:js|css))(?:\?[^"]*)?"', version, html)
(dest / "index.html").write_text(html, encoding="utf-8")
# Validate the packaged artifact rather than trusting the asset-copy list.
for reference in re.findall(r'(?:src|href)="([^"<>]+)"', html):
    if reference.startswith(("#", "https:", "http:", "data:")):
        continue
    relative = reference.split("?", 1)[0].split("#", 1)[0]
    if relative and not (dest / relative).is_file():
        raise ValueError(f"Packaged HTML references a missing asset: {relative}")

print(f"Packaged the site in _site/. Cover image bytes: {original_bytes} -> {published_bytes} ({1-published_bytes/max(1,original_bytes):.1%} smaller).")
