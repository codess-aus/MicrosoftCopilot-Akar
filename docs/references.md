---
title: References
description: Sources and further reading that back up the Akar speaker track.
gradient: ["#111b25", "#2a9d8f"]
---

# References and resources

The speaker track is deliberately short. This page holds the fuller evidence behind it,
and it is the place to add more as the project grows. Each entry says which slide it
supports and what it does (and does not) show.

!!! note "How the numbers should be read"
    Sari is an illustrative resident. The headline problem figures come from the
    ComSSA 99 AR brief. The prototype map on slide 8 and the ten year model on slide 9
    use illustrative data, so they are not guarantees.

## Research behind the idea

The core idea is microbially induced calcite precipitation (MICP): bacteria help
form calcite that cements loose soil into a stone-like material.

### Field trial of MICP for ground stabilisation

Zeng, C., Veenis, Y., Hall, C. A., Young, E. S., van der Star, W. R. L., Zheng, J.-J.
and others (2021). *Experimental and numerical analysis of a field trial application of
microbially induced calcite precipitation for ground stabilization.* Journal of
Geotechnical and Geoenvironmental Engineering (ASCE), 147(7), 05021003.
[DOI 10.1061/(ASCE)GT.1943-5606.0002545](https://doi.org/10.1061/(ASCE)GT.1943-5606.0002545)

- **Supports:** slides 4 and 5, "a 2021 field trial used microbes to cement loose ground".
- **What it shows:** locally enriched bacteria were injected, followed by a solution of
  urea and calcium chloride, to stabilise ground in the field.
- **Limit to be upfront about:** this stabilises loose ground. Doing it in Jakarta's clay at
  city scale is the 99 AR leap, as slides 5 and 13 say.

### Steering bacteria with electric fields

Lv, C., Tang, C.-S., Zhang, J.-Z. and others (2025). *Study on the electrokinetic effect of
the microbially induced calcium carbonate precipitation process using integrated
electric-microfluidics.* Science China Technological Sciences.
[DOI 10.1007/s11431-024-2854-3](https://link.springer.com/article/10.1007/s11431-024-2854-3)

- **Supports:** slides 4 and 13, "guided by gentle electric fields".
- **What it shows:** in a lab microfluidic chip, an applied direct current electric field
  moved bacteria towards the anode and changed where calcium carbonate formed.
- **Limit to be upfront about:** this is lab scale, not a field result.

### Watching the stone grow

Saneiyan, S., Ntarlagiannis, D. and Colwell, F. (2021). *Complex conductivity signatures of
microbial induced calcite precipitation, field and laboratory scales.* Geophysical Journal
International, 224(3), 1811 to 1824.
[DOI 10.1093/gji/ggaa510](https://doi.org/10.1093/gji/ggaa510)

- **Supports:** slide 13, "crews can see the roots grow".
- **What it shows:** spectral induced polarisation, an electrical sensing method used from
  the surface, tracked MICP progress at both laboratory and field scale.

## Engineering precedent

### Holding Big Ben level

University of Cambridge Engineering Department, *Enginuity*, issue 9:
[The Jubilee Line Extension](https://www-g.eng.cam.ac.uk/enginuity/issue9/article13.html).

- **Supports:** slides 5 and 7.
- **What it shows:** during Jubilee Line Extension tunnelling, engineers used
  compensation grouting, injecting grout through a network of tubes, to control ground
  movement beneath historic buildings near Big Ben over about 28 months. Without the
  grouting, the tower's movement was calculated to have gone well over 100 mm.
- **Why it matters here:** it is the most proven part of the plan, controlled injection
  under a structure to hold or lift it a millimetre at a time.

## Monitoring from space

### European Ground Motion Service

[Copernicus European Ground Motion Service (EGMS)](https://egms.land.copernicus.eu/)

- **Supports:** slide 5, "Europe already maps ground motion from radar satellites".
- **What it shows:** Europe-wide ground motion measured by radar satellites, the same
  family of technique the "Read" step relies on.

## Context

| Source | Used for | Slides |
| --- | --- | --- |
| ComSSA 99 AR brief, Domain II (Sink City) | Problem statement, constraints such as keeping water access and the sinking figures | 2, 3, 6 |
| [Bulletin of the Atomic Scientists, Doomsday Clock](https://thebulletin.org/doomsday-clock/) | The seven seconds to midnight framing | 1, 12 |
| PAM Jaya Kartu Air Sehat tariff model | Subsidised water tariffs for low-income families | 10 |

## Still to source

These claims appear in the talk without a full citation yet. Adding them here would
strengthen the Q&A.

- Microbial ground treatment cost range of about 25 to 500 US dollars per cubic metre (slide 13).
- Current limits of microbial treatment in fine-grained soils such as clay (slide 13).
- Rates of land subsidence in North Jakarta and the number of people relying on groundwater (slide 2).

## Add more

To add an entry, edit `docs/references.md` and copy this pattern under the relevant heading:

```markdown
### Title of the source

Author (year). *Title.* Publisher or journal. [Link text](https://example.org)

- **Supports:** which slide or claim.
- **What it shows:** one or two plain sentences.
- **Limit to be upfront about:** optional caveat.
```

Longer pieces, such as a methods note for the slide 9 model, can go on their own page.
Add a file under `docs/` and list it in `nav` in `mkdocs.yml`.
