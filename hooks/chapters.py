"""MkDocs hook: turns the slide pages into "chapters" for the home page.

The slide pages in docs/slides/ stay the single source of truth for titles,
timings, hero images, alt text and script copy. Anything editorial that the
slides do not carry (headlines, pull quotes, colours, widget data) lives in
hooks/story.yml next to this file.

Adding a slide therefore means adding one Markdown file and, optionally, one
entry in story.yml. The home page picks it up on the next build.
"""

from __future__ import annotations

import hashlib
import html
import re
from pathlib import Path

import yaml
from mkdocs.exceptions import PluginError

HOOKS_DIR = Path(__file__).resolve().parent

# Patterns for the exact markup the slide pages use (see docs/slides/01-cover.md).
META_RE = re.compile(r'<p class="slide-meta"><span>Slide (\d+) of (\d+)</span><span>(.*?)</span></p>')
TIMING_RE = re.compile(r"Timing (\d+):(\d{2})\D+(\d+):(\d{2})")
IMG_RE = re.compile(r'<img src="([^"]+)" alt="([^"]*)" width="(\d+)" height="(\d+)"')
FULL_RE = re.compile(r'<figcaption><a href="([^"]+)"')
CRIB_RE = re.compile(r"^- \*\*(.+?):\*\* (.+)$", re.MULTILINE)


def _clock(seconds: int) -> str:
    """Format seconds as m:ss, for example 65 becomes 1:05."""
    return f"{seconds // 60}:{seconds % 60:02d}"


def _doc_path(src: str) -> str:
    """Turn a slide-relative path (../../assets/x.webp) into a docs-relative one (assets/x.webp)."""
    return re.sub(r"^(\.\./)+", "", src)


def _parse_slide(page) -> dict:
    """Read one slide page and return the facts the home page needs."""
    md = page.markdown
    name = page.file.src_uri

    meta = META_RE.search(md)
    img = IMG_RE.search(md)
    full = FULL_RE.search(md)
    if not (meta and img and full):
        raise PluginError(f"{name}: expected the slide-meta line, hero <img> and figcaption link used by the other slides.")

    number = int(meta.group(1))
    timing = TIMING_RE.search(meta.group(3))
    hero = _doc_path(img.group(1))

    chapter = {
        "n": number,
        "nn": f"{number:02d}",
        "title": page.meta.get("title") or page.title,
        "url": page.url,
        "img": hero,
        "thumb": hero.replace("/hero/", "/thumbs/"),
        "full": _doc_path(full.group(1)),
        "alt": html.unescape(img.group(2)),
        "w": int(img.group(3)),
        "h": int(img.group(4)),
        "timing": None,
        "script": "",
        "words": [],
        "crib": [],
    }

    if timing:
        start = int(timing.group(1)) * 60 + int(timing.group(2))
        end = int(timing.group(3)) * 60 + int(timing.group(4))
        chapter["timing"] = {"start": start, "end": end, "label": f"{_clock(start)} to {_clock(end)}"}

    # Everything after the figure is the speaker script (one paragraph, or the CRIB list on the Q&A slide).
    body = md.split("</figure>", 1)[1].strip()
    chapter["crib"] = [{"label": a, "text": b} for a, b in CRIB_RE.findall(body)]
    if not chapter["crib"]:
        chapter["script"] = re.split(r"\n\s*\n", body)[0].strip()
        chapter["words"] = chapter["script"].split()
    return chapter


def _build_id(config) -> str:
    """Short content hash of the home page assets, used for cache busting on GitHub Pages."""
    digest = hashlib.sha1()
    docs = Path(config["docs_dir"])
    for folder in ("stylesheets/akar", "javascripts/akar"):
        for path in sorted((docs / folder).glob("*")):
            digest.update(path.name.encode())
            digest.update(path.read_bytes())
    digest.update((HOOKS_DIR / "story.yml").read_bytes())
    return digest.hexdigest()[:10]


def on_page_context(context, page, config, nav):
    """Add the `akar` template variable to the home page only."""
    if page.file.src_uri != "index.md":
        return context

    story = yaml.safe_load((HOOKS_DIR / "story.yml").read_text(encoding="utf-8"))
    editorial = {item["n"]: item for item in story["chapters"]}

    slides = [p for p in nav.pages if p.file.src_uri.startswith("slides/")]
    chapters = []
    for slide in slides:
        chapter = _parse_slide(slide)
        chapter.update(editorial.get(chapter["n"], {}))
        chapter.setdefault("colors", ["#19f0c8", "#ffb020"])
        chapter.setdefault("headline", chapter["title"])
        chapters.append(chapter)

    # The tour plays chapters that have timings; the Q&A appendix is not presented.
    presented = [c for c in chapters if c["timing"]]
    context["akar"] = {
        "chapters": chapters,
        "total_seconds": presented[-1]["timing"]["end"] if presented else 0,
        "total_label": _clock(presented[-1]["timing"]["end"]) if presented else "0:00",
        "build": _build_id(config),
    }
    return context
