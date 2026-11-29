# Akar: Jakarta grows its ground back

The speaker track and hero images for **Akar**, published as a cinematic, scroll-driven
showcase that is responsive and accessible.

**Live site:** https://codess-aus.github.io/MicrosoftCopilot-Akar/

## The experience

- **Entry gate.** The page opens on a choice: *Enter with calming music* or *Enter in silence*.
  Browsers only allow sound after a click, and accessibility guidance (WCAG 1.4.2) says audio must
  be controllable, so the gate is both the permission and the control. Esc enters in silence.
- **Calming spa music.** Synthesised live with the Web Audio API, so there is no audio file to
  download and it never repeats exactly. A slow Cmaj9, Am9, Fmaj9, G6/9 loop carries a warm pad,
  kalimba plucks, a singing bowl, water drops and a soft ocean swell. It brightens as you scroll,
  and the visuals move with it.
- **Living hero.** Roots and fireflies on a canvas over the cover image. Tap or click the water to
  plant a root. A clock shows "seven seconds to midnight".
- **13 chapters.** One per slide: the hero image in a tilting frame, the speaker script lighting
  up word by word, counting numbers and a widget for the idea of the slide (layers, map, chart
  and more).
- **Play the 7-minute pitch.** A player that scrolls through every chapter on the speaker timings.
  Scrolling by hand pauses it, and Esc stops it.
- **Slide pages and references.** The full script for every slide, plus the evidence behind it.

## Controls

| Control | What it does |
| --- | --- |
| Music | Plays or pauses the spa music. The slider beside it sets the volume (hidden on narrow screens, where the device volume does the job). |
| Motion | Turns animation off. The pitch then jumps from chapter to chapter instead of scrolling. It starts off when the system asks for reduced motion. |
| Play the pitch | Starts the timed tour. |
| Dots on the right | Jump to a chapter (wide screens). |

## How it is built

- [MkDocs](https://www.mkdocs.org/) with the [Material](https://squidfunk.github.io/mkdocs-material/)
  theme. The slide pages use Material. The home page is its own template, `overrides/home.html`.
- `hooks/chapters.py` reads every page in `docs/slides/` (title, timing, hero image, alt text and
  script) and gives the home page its chapters, so the slides stay the single source of truth.
- `hooks/story.yml` holds what a slide cannot carry: each chapter's headline, pull quote, accent
  colours, big numbers and widget data.
- The CSS and JS URLs carry a content hash (`?v=`), so a new deploy never mixes with cached old files.
- Each slide page's gradient comes from its `gradient: ["#background", "#accent"]` front matter.

| Folder | Contents |
| --- | --- |
| `overrides/home.html`, `overrides/akar/` | The home page template and its partials (gate, hero, chapter, widgets, footer). |
| `docs/stylesheets/akar/` | `base` (tokens, type), `hero`, `story` (chapters and widgets), `ui` (gate, top bar, pitch bar, lightbox). |
| `docs/javascripts/akar/` | `main` (start up), `music`, `ticker` (the one animation loop), `motion`, `roots` (hero canvas), `scroll`, `widgets`, `tour`, `ui`. |
| `docs/assets/fonts/` | Plus Jakarta Sans (variable, SIL Open Font License), self-hosted so there is no third-party request. |
| `docs/slides/` | One page per slide: its hero image and speaker script. |

## Accessibility and motion

- Nothing plays on its own. Sound starts only from the gate choice and can be paused or turned down at any time.
- `prefers-reduced-motion` is honoured, and the Motion button flips it by hand.
- Everything works from the keyboard with visible focus rings. The gate traps focus while it is open and the page behind it is inert.
- Controls are at least 44 by 44 pixels on touch screens.
- The volume slider and the chart scrubber announce a text value ("80 percent", "Year 3: with Akar ..."), not just a number.
- Without JavaScript, or in a browser without import maps, the whole story is plain, readable HTML.
- Automated axe-core scans of the gate and the page (desktop and phone) report no violations.

## Run locally

```bash
# Create an isolated environment and install MkDocs with the Material theme
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt

# Live preview at http://127.0.0.1:8000, reloading on every save
mkdocs serve

# The same strict build the deploy workflow runs (fails on broken links or missing files)
mkdocs build --strict
```

## Add or change a slide

1. Put the slide image in `docs/assets/` named like `14 - name.png`.
2. Run `pip install pillow && python scripts/optimise_images.py`. It writes the web-sized
   images in `docs/assets/hero/` and `docs/assets/thumbs/` and prints suggested gradient colours.
3. Copy an existing page in `docs/slides/`, update it, and add it to `nav` in `mkdocs.yml`.
   Keep its `slide-meta` line, hero `<img>` and `figcaption` link in the same shape, because
   `hooks/chapters.py` reads them to build the home page.
4. Optional: add an entry for the slide's number in `hooks/story.yml` (headline, pull quote,
   colours, facts and a widget). Without one, the chapter uses the slide title and default colours.

## Deploy

Pushing to `main` runs `.github/workflows/deploy.yml`, which builds with `--strict` and publishes
to GitHub Pages. If a push leaves the run at `action_required` with no jobs, start it by hand:

```bash
gh workflow run deploy.yml --ref main
```

GitHub Pages caches HTML for about ten minutes, so a fresh deploy can take that long to show.

## Credits

- Type: [Plus Jakarta Sans](https://github.com/tokotype/PlusJakartaSans) by the Plus Jakarta Sans
  Project Authors, under the SIL Open Font License 1.1 (`docs/assets/fonts/OFL-PlusJakartaSans.txt`).
- Music: generated in the browser by `docs/javascripts/akar/music.js`.
