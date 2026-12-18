<p align="center"><img src="icon.svg" width="88" alt="Suminagashi icon" /></p>

<h1 align="center">Suminagashi</h1>

<p align="center"><b>A tray of water for floating ink, right under your thumb.</b><br/>
Tap to drop ink, drag to swirl it into feathers, then lift a print to keep. Touch-first, zero dependencies, built for iPhone Safari first.</p>

<p align="center"><a href="https://ammario711.github.io/suminagashi/"><b>▶ Open the tray</b></a></p>

<p align="center"><img src="docs/preview.png" width="320" alt="Suminagashi on an iPhone-sized screen: rings of indigo, vermilion, ochre, white and black ink drawn out into petal shapes on a washi-paper tray, with the ink and tool panel at the bottom" /></p>

---

## Why

Suminagashi (墨流し, "floating ink") is a Japanese form of paper marbling. Ink is dropped onto water, where it spreads into rings; a breath, a brush or a comb pulls the rings into soft feathered shapes; then a sheet of paper is laid on the surface and lifted, taking the pattern with it. No two prints come out the same.

This is a small toy version of that tray. Every drop you add pushes the ink already on the water outward, so a drop landing in the middle of an earlier one turns it into a ring. Dragging a finger acts like a stylus and draws the ink out into the long, pointed feathers marbling is known for.

## What's in v0

- **Tap to drop ink.** Each new drop pushes earlier ink outward. Drops have a little random variation in size and outline, and a faint ripple marks where the ink landed (plus a short vibration where the browser supports it).
- **Drag to swirl.** Dragging moves ink along your path, most strongly near your finger and less the farther away it is, which pulls rings into feathers and curls. One drag counts as one undo step.
- **Six inks.** Sumi (black), ai (indigo), shu (vermilion), yamabuki (ochre), gofun (shell white) and tokiwa (green). A thin rim in a slightly deeper shade keeps neighbouring drops of the same ink readable as separate rings.
- **Drop size.** A size button cycles S, M and L.
- **Comb.** Turn on Comb and drag across the tray to pull a rake of parallel tines through the ink, which combs rings into chevrons.
- **Pattern.** Cycles through three starting patterns made from fixed sequences of drops, strokes and combs: concentric rings, ring clusters drawn out into petals, and ring clusters combed into chevrons. Each pattern is one undo step.
- **Undo** and **Clear** the water. Clearing can be undone.
- **Lift print.** Renders the tray, without the controls, to a PNG whose long side is 2400 px. It opens the share sheet where the browser can share files, and otherwise downloads the image.
- **Washi-paper tray.** A warm paper background with fibres and grain, drawn once per resize.
- **iPhone-first.** Safe-area aware, 44pt-tall touch targets, no page bounce or pinch-zoom, works in portrait and landscape, and can be added to the Home Screen. Mouse and trackpad work too.
- Your ink and drop size are remembered in `localStorage`.

## Run it locally

No build step and no dependencies. It's plain ES modules + Canvas 2D.

```bash
git clone https://github.com/Ammario711/suminagashi.git
cd suminagashi
python3 -m http.server 8080    # or: npm start
# open http://localhost:8080 (on your phone: http://<your-computer-ip>:8080)
```

Run the unit tests for the marbling model (Node 18+):

```bash
npm test    # node --test
```

## How it works

| File | What it does |
| --- | --- |
| `src/marble.js` | Pure mathematical-marbling model: drops, stylus strokes, combs, boundary refinement, undo and clear. No DOM, unit tested. |
| `src/app.js` | Washi-paper background, ink rendering, pointer input, controls, inspiration patterns, prints and sharing, persistence. |
| `test/marble.test.js` | `node --test` suite: drop areas, rings, outward pushes, finite points, stroke falloff, refinement, point budget, determinism, undo and clear, combs. |
| `tools/cdp.mjs` | Small helper that drives headless Chrome over the DevTools protocol, used to script touch input and take the preview screenshot. Not loaded by the app. |

**The model.** Each drop of ink is a polygon that approximates a circle. The ink is never moved as pixels; instead every operation moves the boundary points of the drops already on the water, and the polygons are filled in the order they were dropped.

A new drop of radius `r` centred at `C` moves every existing boundary point `P` to

`P' = C + (P − C) · √(1 + r² / |P − C|²)`

This pushes ink away from the new drop and preserves area: the ink already there is squeezed into a thinner band around the newcomer, which is why drops inside drops become rings.

A stylus stroke from `A` to `B` moves each point parallel to the stroke by

`|B − A| · z / (z + d)`

where `d` is the point's distance from the stroke and `z` sets how far the pull reaches. Points on the stroke travel with the finger; points far away barely move, so the boundary stretches into a feather. Long strokes are applied as a series of short segments.

A comb is a rake of parallel strokes. It uses a different falloff, `λ · e^(−d / L)`, where `d` is the distance to a tine, summed over all the tines, so the ink near the tines is carried along and the ink between tines lags behind.

**Keeping curves smooth.** Strokes stretch polygon edges, so before a move the model inserts points along edges that are longer than a set length. To keep dragging responsive, the total number of boundary points is kept under a budget: if refining would add too many, longer edges are allowed.

**Drawing.** Polygons are drawn with midpoint quadratic curves so corners don't show, over the paper background.

**Credits.** The model follows the mathematical marbling constructions described by Aubrey Jaffer, for example in "Mathematical Marbling" (IEEE Computer Graphics and Applications, 2017). This is an independent, simplified implementation for a toy, not Jaffer's code.

## Ideas for next versions

- Save and reload a tray, so a pattern can be continued later
- Redo, and a gallery of your lifted prints
- Two-finger gestures, such as twisting the ink around a point
- Curved combs and adjustable tine spacing
- Export as SVG, since every boundary is already a polygon

## License

[MIT](LICENSE) © 2026 Ammar Arshad
