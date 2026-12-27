# Faridpur Bus Simulator — Branding

> ফরিদপুর বাস সিমুলেটর
>
> Locked 2026-12-27, before Phase 1. The editable source of truth is the
> Figma file; this document records the decisions and the exported assets.

- **Figma:** https://www.figma.com/design/wK1hznCbmKbdXgMbjlrCWE
  (page: Identity & Branding)
- **Production domain (for now):** faridpurbussimulator.vabobd.top
  A paid domain will be bought later if the player base grows.

## Logo

Final choice: detailed front view of the bus (Concept 1, refinement ১ক),
with a gold **"ফরিদপুর"** name board above the windshield. The first
concept round (bus front / steering and road / route path) and the
refinement round are kept in `docs/branding/` for the record.

- Clearspace: at least ¼ of the icon width on every side.
- Minimum size: 96 px for the detailed icon, 48 px for the simplified
  small-size version.
- Never stretch, recolor, remove the ফরিদপুর board, or place the logo on
  a busy photo without a solid panel behind it.

## Colors

| Name | Hex | Use |
|------|-----|-----|
| সবুজ (Green) | `#0B6E4F` | Primary brand color, icon tile, bus livery |
| গাঢ় সবুজ (Dark green) | `#102A24` | Dark surfaces, name board, text on light |
| সোনালি (Gold) | `#F2B705` | Accent, name-board text, highlights |
| ক্রিম (Cream) | `#FFFBF0` | Bus body, text on green/dark |
| কাগজ (Paper) | `#F7F3EA` | Light background |

Main pairs: gold on dark, cream on green.

## Typography

- **Noto Sans Bengali** — Bangla UI, headings, route boards, trip card.
- **Inter** — Latin text, numbers, domain.

## Exported assets

In `public/branding/`:

- `app-icon-512.png` (master export from Figma), `app-icon-192.png`,
  `app-icon-180.png`, `app-icon-64.png`, `app-icon-48.png`,
  `app-icon-32.png`, `app-icon-16.png`
- `favicon.ico` (16/32/48)

In `docs/branding/`:

- `branding-board.png` — full brand identity board
- `logo-refinement.png` — Concept 1 refinement round (১ক chosen)
- `logo-concepts.png` — first concept round

## In-game identity

- Bus livery: green/cream/gold, side lettering "ফরিদপুর বাস সিমুলেটর",
  route text "নতুন বাস স্ট্যান্ড — মেডিকেল — রাজেন্দ্র কলেজ — আলিপুর".
- Trip report card: dark card, logo, route, time/earnings/passengers/
  race result, challenge line "আমাকে হারাতে পারবে?", and the domain.
