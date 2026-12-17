# Implementation summary — 006 square canvas cells

**Date:** 2026-12-17  
**Spec:** `/docs/specs/006-square-canvas-spec.md` (Rev 1)  
**Branch:** `square-canvas-006`

## What changed

Display-only fix so each canvas cell reads as a square with an equal gap in both directions. The plain-text canvas (and every file under `/data` except this README note) is unchanged, so this is not a new era.

### Behaviour

- `renderCanvasText` unchanged.
- `CanvasPre` wraps cell glyphs, row labels, column labels, and the header’s leading spaces in inline spans. Spaces and newlines stay as text nodes. `pre.textContent === renderCanvasText(...)`.
- CSS custom properties on `.canvas-pre`: `--canvas-s` (22px desktop / 16px under 480px), `--canvas-g` (6px / 4px), `--canvas-w` from `indexWidth(frameSize)`.
- Pre `font-size = G / (0.6 × w)` so the existing space run between cell spans is the gap. Row pitch `line-height = S + G`.
- Quadrant glyphs: fill an `S × S` box via font-size `S / 1.175` and `scaleX(1.175 / 0.6)`. `·`, `▢`, `?` unstretched at `≈ 0.9 × S`, centered. Assigned cell remains `?` only.
- Label column: shared width for row labels and header spacer; row labels right-aligned; column labels centered over cells; muted smaller type.
- Shell stays `42rem` (not widened).

### Files

- `src/components/CanvasPre.tsx` — structured spans (`renderCanvasNodes`)
- `src/app/globals.css` — square-cell geometry
- `src/components/CanvasPre.test.tsx` — text-identity tests
- `package.json` — include the new test in `pnpm test`
- `data/README.md` — dated display note
- `docs/specs/006-square-canvas-spec.md` — checked in with Rev 1

## Dependencies

None added.

## Verification

1. **Unit tests:** `pnpm test` — text identity for 5×5 (`w = 1`), 15×15 and 17×17 (`w = 2`) via `renderToStaticMarkup` + strip tags / decode entities. Fixture covers all 15 quadrants, `·`, `▢`, `?`, and two-digit labels.
2. **Preview (after deploy):** Playwright, JS disabled — `document.querySelector('pre').textContent === renderCanvasText(...)` on `/` and a draw step; `/llms.txt` unchanged.
3. **Screenshots (Preview, deviceScaleFactor 2):** home at 1280px and 375px; draw step with `?`. Gaps equal within 1 device px. Attach below once Preview is up.
4. No `/data` changes except the README note; no migrations.

## Screenshots

Local fixture (JuliaMono Canvas, same CSS as production), deviceScaleFactor 2:

| | |
|---|---|
| Desktop (~1280 logical CSS, S=22 G=6) | ![home-1280](./006-square-canvas-screenshots/home-1280.png) |
| Phone (375×812, S=16 G=4) | ![home-375](./006-square-canvas-screenshots/home-375.png) |

Measured in Chromium: cells 22×22 with hGap=vGap=6 (desktop); cells 16×16 with hGap=vGap=4 (phone). Full block `█` glyph box ≈ 22×22 after scale. Re-check on Preview with JS disabled for the text-identity assertion.
