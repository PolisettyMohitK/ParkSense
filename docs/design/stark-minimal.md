# Stark Minimal

ParkSense's design language: dark-first, holographic-on-top, one focal point per
screen. This document is the contract — tokens, components, the HoloLot API and
the engineering rules that keep it from drifting.

**Single source of truth:** `design-tokens/tokens.json`. Every colour, radius,
spacing step, motion duration, easing curve, elevation and 3D scene constant is
declared there and regenerated into both apps:

```bash
cd frontend && npm run tokens   # writes frontend/src/theme/tokens.generated.ts,
                                #        frontend/src/index.css,
                                #        mobile/src/theme/tokens.generated.ts
```

Nothing hardcodes a hex value. The generator **fails the build** if any
body-text / status pair drops below WCAG AA, so contrast cannot regress quietly.

---

## 1. Principles

| Rule | In practice |
| --- | --- |
| One focal point per screen | Explore's map, a place's parking plan, the booking pass, the gate's verdict. Max one primary button visible. |
| Dark-first, light-capable | Dark is the signature ("Workshop"); light is the same system on paper ("Blueprint"). Follows the system setting with the existing manual override. |
| Hologram is an accent, not a theme | Cyan appears only on live/interactive states, the 3D view, focus rings, the active nav indicator and data highlights. Never a large fill, never body text. |
| Hairlines over boxes | 1 px translucent strokes, spacing and type hierarchy. Few cards, no heavy shadows, no nested cards. |
| Status is semantic and sacred | free = green, occupied = red, reserved = amber, offline = grey, proposed = violet. Never colour alone — always paired with a glyph and a label. |
| Motion explains | Every animation answers "what changed?" or "where did it go?". No decorative motion. |
| Generous whitespace | When in doubt, remove. Secondary detail collapses behind a tap or hover. |

---

## 2. Palette

### Dark — "Workshop"

| Token | Value | Use |
| --- | --- | --- |
| `canvas` | `#07090C` | Page background |
| `surface` | `#0E1116` | Cards, panels |
| `surfaceRaised` | `#141821` | Menus, inputs, hover |
| `surfaceSunken` | `#090B0F` | Terminal, wells |
| `surfaceGlass` | `rgba(20,24,33,0.62)` + 20 px blur | Top bar, HUD sheet, capsules |
| `textPrimary` | `#E9EEF5` | Body |
| `textSecondary` | `#9AA4B2` | Supporting |
| `textTertiary` | `#78848F` | Captions, hints |
| `hairline` | `rgba(150,190,230,0.12)` | Default divider |
| `hairlineStrong` | `rgba(150,190,230,0.22)` | Control borders, active HUD |
| `controlBorder` | `#6E7B8C` | Interactive outline (≥3:1) |
| `holo` | `#5CE1FF` | The one accent |
| `holoSoft` | `rgba(92,225,255,0.14)` | Tinted fills, focus halo |
| `holoGlow` | `rgba(92,225,255,0.35)` | Active nav indicator glow |
| `arc` | `#FFB547` | Rare secondary — "your car", payment due |

### Light — "Blueprint"

Same structure, inverted: `canvas #F4F7FA`, `surface #FFFFFF`,
`textPrimary #0B1220`, `textSecondary #4A5568`, `hairline rgba(11,18,32,0.08)`,
`holo #0077B6` (deepened for contrast on paper).

### Status

Semantic colours are identical in both modes: `free #3DDC84/#1A7F37`,
`occupied #FF5A5F/#D70015`, `reserved #FFB547/#B25E00`, `offline #7C8796`,
`proposed #B48CFF`.

### Verified contrast

`design-tokens/build.js` validates every text/status token against
`canvas`, `surface` and `surfaceRaised` in both modes on every run:

```
--- WCAG contrast validation (Stark Minimal) ---
  light  worst pair: controlBorder on canvas → 3.34:1 (min 3:1)
  dark   worst pair: controlBorder on surfaceRaised → 4.12:1 (min 3:1)
✓ All contrast pairs meet WCAG AA
```

Body text and status ≥ 4.5:1; interactive borders and the primary-button label
≥ 3:1. Both verified in the transcript of any token regeneration.

---

## 3. Typography

* **UI:** Inter, served with the app (`src/fonts.css`), so nothing loads from another site.
* **Instrument:** `JetBrains Mono, ui-monospace, SF Mono, Menlo, monospace` —
  every count, price, percentage, duration, bay ID, plate, receipt ref and
  timestamp. This is what makes numbers read as instruments. Also served with the
  web app; on mobile it falls back to Menlo/monospace.
* **Tabular figures** are mandatory for anything numeric (`.num`,
  `[data-numeric="true"]`, `fontVariantNumeric: 'tabular-nums'`).

| Step | Size / line | Weight | Tracking |
| --- | --- | --- | --- |
| Display | 40 / 44 | 600 | −0.02em |
| Title | 28 / 32 | 600 | −0.015em |
| Headline | 20 / 26 | 600 | −0.01em |
| Body | 15 / 22 | 400 | 0 |
| Caption | 12 / 16 | 500 | 0 |
| Overline | 11 / 14 | 600 | +0.12em, uppercase |

---

## 4. Shape, depth, motion

**Radius** — `chip 6`, `control 10`, `panel 16`, `pill 999`. The HUD chamfer is
`polygon(0 8px, 8px 0, 100% 0, 100% calc(100% - 8px), calc(100% - 8px) 100%, 0 100%)`
and is reserved for HUD panels only.

**Elevation** — dark mode has **no drop shadows**. Depth comes from
`inset 0 1px 0 rgba(255,255,255,0.04)` plus a hairline. Light mode has exactly
one soft level: `0 8px 24px rgba(11,18,32,0.06)`.

**Motion** — `fast 120ms`, `base 220ms`, `slow 420ms`, plus `tick 300ms`,
`sweep 900ms`, `pulse 2400ms`. Easings: `out cubic-bezier(0.2, 0.8, 0.2, 1)` and
`standard cubic-bezier(0.4, 0, 0.2, 1)`.

**Reduced motion** is honoured everywhere and collapses to fades:
camera drift, the scanline sweep, aisle chevrons, dust motes and button spring
are all disabled when `prefers-reduced-motion` is set (web) or
`AccessibilityInfo.isReduceMotionEnabled()` is true (mobile).

### Signature micro-details

* **Focus ring** — 2 px holo outline + a 6 px holoSoft halo, keyboard-only via
  `:focus-visible`.
* **Live dot** — 6 px holo dot with a slow 2.4 s pulse, next to anything real-time.
* **Numeric tick-up** — counts and prices animate old → new over 300 ms.
* **Cars drive in and out** — when a bay changes, a car takes the aisle and turns into it.

---

## 5. Components

| Component | File | Role |
| --- | --- | --- |
| `Logo` | `components/Logo.tsx` | The P that is also a parking bay |
| `Stark` | `components/Stark.tsx` | LiveDot, LiveBadge, NumericReadout, WireframeMark |
| `StatStrip` | `components/StatStrip.tsx` | Headline numbers in one row, separated by hairlines |
| `HoloLot` | `components/HoloLot.tsx` | The parking plan (see section 6) |
| `HoloLotHud` | `components/HoloLotHud.tsx` | Name, live counts and view controls over the plan |
| `OperatorLot` | `components/OperatorLot.tsx` | The plan with staff actions per bay |
| `IdleLotScene` | `components/IdleLotScene.tsx` | The plan as living scenery, for the home and sign-in pages |
| `CityMap` | `components/CityMap.tsx` | Our own vector map of Hyderabad from OpenStreetMap data, no map service |
| `BayPhoto` | `components/BayPhoto.tsx` | A photo with its bays marked, read and editable |
| `ParkingPass`, `Qr` | `components/` | The booking as a pass the gate can scan |
| `BusyHours`, `ZoneCapacityList`, `ActivityFeed` | `components/` | Analytics and dashboard blocks |
| `StatusChip` | `components/StatusChip.tsx` | Tinted fill + 1 px status border + glyph + label |
| `Popover` | `components/Popover.tsx` | Anchored, focus-trapped, Escape/outside-click dismiss |

Mobile mirrors these in `mobile/src/components/ui.tsx` (`HudPanel`,
`CornerTicks`, `LiveDot`, `NumericReadout`, `Mono`, `TimelineRow`, `Skeleton`,
`WireframeMark`) plus `DemoPills.tsx`.

---

## 6. HoloLot

The holographic parking view. **Every venue and every parking area uses it.**

### Concept

One lit slab in the dark with real painted bays. Free bays glow green, taken bays carry a
real car with a red lamp at the kerb, reserved bays are amber, bays waiting to be confirmed
are violet. When a bay changes, a car drives along the aisle and turns in, or backs out and
leaves. The plan follows the shape of its panel: 28 bays become two long rows on a wide
screen and four short ones on a phone.

### API

`HoloLotProps` in `components/HoloLot.tsx` is the reference. The essentials: `bays`
(`{ id, code, status, proposed?, polygon? }`), `activeBayId` (the driver's own bay),
`selectedBayId` / `onSelectBay`, `selectableStatuses`, `readout` (what to show for the
chosen bay), and `idle` with `view` and `shift` for scenery.

**Fallbacks**, in the order they are evaluated:

1. `prefers-reduced-motion` → the 2D isometric renderer, permanently.
2. No WebGL context → the 2D renderer.
3. 2D mode toggled by the user → the 2D renderer.
4. Canvas scrolled out of view, or `document.hidden` → rendering stops
   (`frameloop="never"`).
5. `IntersectionObserver` gates the dynamic import entirely, so **three.js is
   never fetched on first paint**.

The 2D renderer (`HoloLot2D.tsx`) draws the same plan from above as SVG.

### Geometry

`three/lotLayout.ts` decides where every bay goes. Bays measured on site or marked in a
photo keep their real positions; bays that only have a number are arranged in rows. The
same file plans the path a car takes. `three/LotStage.ts` draws it with instanced meshes,
and `three/carModel.ts` builds the cars in code, so there is no model to download.

### Performance

* three.js sits in its own chunk and is only fetched when a plan is on screen.
* Rendering stops off screen, in a hidden tab, and when nothing moves.

### Accessibility

* A visually-hidden `<ul role="listbox">` mirrors the scene: one button per bay,
  `aria-label="Bay A06, available"`, roving tabindex, arrow-key/Home/End
  navigation, Enter to select.
* Live changes are announced through a throttled `aria-live="polite"` region.
* 2D mode is the accessible, low-power view with upright labels.
* The canvas is `presentation`; the DOM mirror is the source of truth.

---

## 7. Shared 3D maths

`frontend/src/three/hololit.ts` is framework-free and dependency-free (it
imports only `tokens.generated`), so the identical file is imported by the web
renderer and — mirrored at `mobile/src/three/hololit.ts` — by the mobile one.

The two files are byte-identical apart from their docblock because Vite and
Metro are both configured with single-project roots and neither is set up to
reach outside its own directory. Rather than introduce a monorepo/workspace
change, the module is mirrored and the **web copy carries the Vitest suite**
(36 tests) that pins the behaviour for both.

Exports: `parsePolygon`, `buildSceneLayout`, `fallbackLayout`,
`rectangleFootprint`, `polygonCentroid`, `boundsOf`, `createHeightField`,
`createTerrainForScene`, `sampleGrid`, `buildContours`, `buildGridLines`,
`projectPoint`, `fitProjection`, `CAR_SILHOUETTE`, `carWireSegments`,
`pointInPolygon`, `nearestBay`.

---

## 8. Engineering rules

1. **Tokens first.** New colour, radius, spacing, motion or elevation goes in
   `design-tokens/tokens.json`, then `npm run tokens`. Never hardcode hex in a
   component. (The 3D scene reads tokens into shader uniforms — that is the one
   sanctioned exception.)
2. **No API changes.** Backend code, API paths, request/response shapes, auth,
   permissions and business rules are untouched. HoloLot adapts `PublicSpace`
   and `ParkingSpace` in `utils/holoLotAdapter.ts`.
3. **Code splitting.** Heavy deps live behind dynamic `import()` inside lazy
   routes. `three` + `@react-three/*` are in a manual chunk; nothing on first
   paint touches it.
4. **Pin every dependency to an exact version** (`--save-exact`).
5. **Reduced motion is not optional.**
6. **TypeScript budget.** MUI v5 + TS 5.9 will blow past its union-instantiation
   limit on large JSX trees, especially with `<Menu>`, `component={SomeComponent}`
   and `sx` objects interpolated with many theme values. In this codebase:
   * never put `component={...}` on `Box` — use a plain element with `style`;
   * never put `aria-hidden` on a MUI `Box`/`Stack`;
   * prefer plain DOM elements + `style` for rich visual surfaces, keeping MUI
     for layout;
   * split dense trees into sibling components.

   This is why `Popover` replaces MUI's `Menu` and the shell chrome is built
   from plain elements. Both are deliberate, documented workarounds — not
   accidents.
7. **Responsive** 360 px → 1920 px on web, 375×667 → tablet on mobile. No
   horizontal scrolling; the floating tab bar insets content via `floatingTabs`.
8. **One primary action per view.** If two compete, one is demoted.

---

## 9. Screens

| Screen | The one thing it is about |
| --- | --- |
| **Home** | A car park that lives while you scroll through one visit; a photo being read for real |
| **Explore** | The city map with free bays per place |
| **Place** | The plan: pick a bay, book it |
| **My parking** | The pass with its code, then the stay with a running price, then the receipt |
| **Dashboard** | What is free now, on the map, with events as they happen |
| **Live map, Zone** | The plan with staff actions |
| **Gate** | Scan or type a code; one clear verdict |
| **Camera check** | A photo becomes a live plan |
| **Site survey** | A measured plot becomes bays |
| **Analytics** | When it is busy, where it is full |
