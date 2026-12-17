# Implementation summary — 006 square canvas cells

**Date:** 2026-12-17  
**Spec:** `/docs/specs/006-square-canvas-spec.md` (Rev 1)  
**Branch:** `square-canvas-006`  
**PR:** https://github.com/sdnyco/senjafuda/pull/8  
**Preview:** https://senjafuda-git-square-canvas-006-sdnycos-projects.vercel.app

## What changed

Display-only fix so each canvas cell reads as a square with an equal gap in both directions. The plain-text canvas (and every file under `/data` except this README note) is unchanged, so this is not a new era.

### Behaviour

- `renderCanvasText` unchanged.
- `CanvasPre` wraps cell glyphs, row labels, column labels, and the header’s leading spaces in inline spans. Spaces and newlines stay as text nodes. `pre.textContent === renderCanvasText(...)`.
- **Column labels (fix):** pad spaces sit *inside* the label span; span width is `S + G·(w−1)/w`; digits are centered in the trailing `S` (`.canvas-col-label-text`). Two-digit labels no longer sit `G/2` left of their column.
- CSS custom properties on `.canvas-pre`: `--canvas-s` (22px desktop / 16px under 480px), `--canvas-g` (6px / 4px), `--canvas-w` from `indexWidth(frameSize)`.
- Pre `font-size = G / (0.6 × w)` so the existing space run between cell spans is the gap. Row pitch `line-height = S + G`.
- Quadrant glyphs fill `S × S` via font-size `S / 1.175` and `scaleX(1.175 / 0.6)`. `·`, `▢`, `?` unstretched at `≈ 0.9 × S`, centered. Assigned cell remains `?` only.
- Legend glyphs `· ▢ ?` use `var(--font-canvas)`; legend text unchanged (`textContent === canvasLegend(...)`).
- Shell stays `42rem` (not widened).

### Files

- `src/components/CanvasPre.tsx` — structured spans (`renderCanvasNodes`)
- `src/app/globals.css` — square-cell geometry + column-label pitch
- `src/components/CanvasPre.test.tsx` — text identity, pad-inside-span, legend
- `package.json` — include the new test in `pnpm test`
- `data/README.md` — dated display note
- `docs/specs/006-square-canvas-spec.md` — checked in with Rev 1
- `scripts/verify-006-preview.mjs` / `scripts/verify-006-screenshots.mjs` — Preview checks
- `scripts/preview-square-canvas.tsx` — local 15/17 fixture host for layout measurement

## Dependencies

None added (Playwright used ephemerally from `/tmp` for Preview screenshots only).

## Verification

### Unit (`pnpm test`)

- Text identity for 5×5 (`w = 1`), 15×15 and 17×17 (`w = 2`) via `renderToStaticMarkup` + strip tags.
- Column pad spaces are inside `.canvas-col-label` for both `0` and `10`.
- Legend `textContent` matches `canvasLegend`.

### Local layout (15×15 and 17×17)

Chromium: every column label centre x within **0px** of its cell centre x (tolerance 1px). Gaps `hGap = vGap = 6` (desktop).

### Preview (protection bypass from `.env.local`, not production)

Deployment: `https://senjafuda-git-square-canvas-006-sdnycos-projects.vercel.app`  
Results: `006-preview-results.json`, `006-preview-screenshots.json`.

| Check | Result |
|---|---|
| Home `pre` === `renderCanvasText(live cells)` | PASS |
| Draw `pre` === `renderCanvasText(…, assigned {1,0})` | PASS |
| Playwright JS disabled: `pre` text present / consistent | PASS (767 chars) |
| Column label centres vs cell centres (15×15) | PASS (`maxΔ = 0`) |
| `hGap` / `vGap` | PASS (6 / 6) |
| `/llms.txt` === production | PASS |

## Screenshots (Preview, deviceScaleFactor 2)

| | |
|---|---|
| Home 1280 (S=22 G=6) | ![preview-home-1280](./006-square-canvas-screenshots/preview-home-1280.png) |
| Home 375 (S=16 G=4) | ![preview-home-375](./006-square-canvas-screenshots/preview-home-375.png) |
| Draw with `?` 1280 | ![preview-draw-1280](./006-square-canvas-screenshots/preview-draw-1280.png) |
