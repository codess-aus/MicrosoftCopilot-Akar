"""Create web-sized images and gradient colours for every slide image.

Usage (from the repo root):
    pip install pillow
    python scripts/optimise_images.py

For each "N - name.png" in docs/assets this writes:
  docs/assets/hero/NN.webp    1600px wide, shown at the top of the page
  docs/assets/thumbs/NN.webp   480px wide, shown on the home page
and prints the two dominant colours to paste into the page front matter
as `gradient: ["#aaaaaa", "#bbbbbb"]`.
"""
import colorsys
import re
from pathlib import Path

from PIL import Image

ASSETS = Path("docs/assets")


def dominant_colours(img: Image.Image) -> tuple[str, str]:
    """Return (background, accent) hex colours for an image."""
    small = img.convert("RGB").resize((96, 54))
    # Quantise to a handful of colours so near-identical pixels group together.
    pal = small.quantize(colors=8, method=Image.Quantize.MEDIANCUT)
    palette = pal.getpalette()
    counts = sorted(pal.getcolors(), reverse=True)  # [(count, index), ...]
    total = sum(c for c, _ in counts)

    def rgb(i):
        return tuple(palette[i * 3 : i * 3 + 3])

    # Background: the most common colour (the navy panel on most slides).
    bg = rgb(counts[0][1])

    # Accent: favour colours that are both vivid and reasonably bright.
    def score(entry):
        count, i = entry
        h, s, v = colorsys.rgb_to_hsv(*(x / 255 for x in rgb(i)))
        return s * v * (count / total) ** 0.3

    accent = rgb(max(counts[1:], key=score)[1])
    return "#%02x%02x%02x" % bg, "#%02x%02x%02x" % accent


def main() -> None:
    (ASSETS / "hero").mkdir(exist_ok=True)
    (ASSETS / "thumbs").mkdir(exist_ok=True)
    for src in sorted(ASSETS.glob("*.png")):
        num = int(re.match(r"\d+", src.name).group())
        img = Image.open(src).convert("RGB")
        for folder, width, quality in (("hero", 1600, 82), ("thumbs", 480, 80)):
            height = round(img.height * width / img.width)
            img.resize((width, height), Image.Resampling.LANCZOS).save(
                ASSETS / folder / f"{num:02d}.webp", quality=quality, method=6
            )
        print(f"{num:02d} {src.name}: gradient: {list(dominant_colours(img))}")


if __name__ == "__main__":
    main()
