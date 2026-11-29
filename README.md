# Akar: Jakarta grows its ground back

The speaker track and hero images for **Akar**, published as a responsive,
accessible cinematic showcase.

**Live site:** https://codess-aus.github.io/MicrosoftCopilot-Akar/

## How it works

- Built with [MkDocs](https://www.mkdocs.org/) and the
  [Material](https://squidfunk.github.io/mkdocs-material/) theme.
- Published to GitHub Pages by `.github/workflows/deploy.yml` on every push to `main`.
- Each slide has a page in `docs/slides/` with its hero image and speaker track.
- The home page tells the story with animated concept visuals and links to the full slide gallery. Ambient sound is optional and starts only when a visitor turns it on. Visitors can pause animation, and motion respects reduced-motion preferences.
- Previous and next links sit at the bottom of every slide page.
- Extra evidence lives in `docs/references.md`.
- Each page's gradient comes from its `gradient: ["#background", "#accent"]` front matter.

## Run locally

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
mkdocs serve
```

## Add or change a slide

1. Put the slide image in `docs/assets/` named like `14 - name.png`.
2. Run `pip install pillow && python scripts/optimise_images.py`. It writes the web-sized
   images in `docs/assets/hero/` and `docs/assets/thumbs/` and prints suggested gradient colours.
3. Copy an existing page in `docs/slides/`, update it, and add it to `nav` in `mkdocs.yml`
   and to the slide list in `overrides/home.html`.

The custom landing page lives in `overrides/home.html`, with its styles in
`docs/stylesheets/home.css` and optional ambient sound in `docs/javascripts/home.js`.
