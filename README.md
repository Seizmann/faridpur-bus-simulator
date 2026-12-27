<div align="center">

<img src="assets/readme-hero.svg" alt="Faridpur Bus Simulator" width="100%"/>

# ফরিদপুর বাস সিমুলেটর

### Faridpur Bus Simulator

**Drive a city bus on a real route through Faridpur, Bangladesh — pick up
passengers, keep to the schedule, and beat the rival bus to every stop.**

[![Status](https://img.shields.io/badge/status-in%20development-F2B705?style=for-the-badge&labelColor=102A24)](REQUIREMENT.md)
[![Platform](https://img.shields.io/badge/platform-desktop%20browser-0B6E4F?style=for-the-badge&labelColor=102A24)](#tech-stack)
[![Stack](https://img.shields.io/badge/React%20%2B%20Vite%20%2B%20Three.js-TypeScript-0B6E4F?style=for-the-badge&labelColor=102A24)](#tech-stack)
[![Hosting](https://img.shields.io/badge/hosting-Vercel-102A24?style=for-the-badge&labelColor=0B6E4F)](#tech-stack)

**Production domain:** [faridpurbussimulator.vabobd.top](https://faridpurbussimulator.vabobd.top)
*(for now — a paid domain comes later if the player base grows)*

</div>

---

## About

Faridpur Bus Simulator is a realistic bus simulator set in **Faridpur
city** — the creator's own district. One trip takes you from the New Bus
Stand to Alipur on the **exact real map at real distances**, through
crossings and landmarks every Faridpur local knows.

It is not just driving. At every stop, passengers are waiting — and a
**rival bus runs the same route**. Reach the stop first and the
passengers are yours. Arrive second and the stop is empty.

## The route

| # | Stop | |
|---|------|---|
| 1 | রাজবাড়ী রাস্তার মোড় | Rajbari road crossing |
| 2 | **নতুন বাস স্ট্যান্ড** | **New Bus Stand — trip starts here** |
| 3 | ভাঙ্গা রাস্তার মোড় | Bhanga road crossing |
| 4 | মেডিকেল | Medical |
| 5 | চরকমলাপুর | Char Kamalapur |
| 6 | রাজেন্দ্র কলেজ | Rajendra College |
| 7 | টেপাখোলা | Tepakhola |
| 8 | **আলিপুর** | **Alipur — end of the route** |

## Features

- **Real map, real distance** — the actual Faridpur road layout, no
  compressed or hand-arranged substitute route.
- **Passengers + schedule + race** — board and drop off passengers,
  collect fares, run on time, and contest every stop with the rival bus.
- **Two cameras** — cockpit view from the driver's seat and external
  view, toggled with `C`.
- **Two control modes** — an easy mode anyone can play instantly, and a
  simulator mode with engine start, manual gears, indicators, handbrake,
  and working mirrors.
- **Real Bangladesh time** — morning in the game when it is morning in
  Bangladesh, sunset in the afternoon, streetlights and headlights at
  night, wherever in the world you play from.
- **A living street** — rickshaws, battery autos, motorcycles, CNGs,
  trucks, pedestrians, shop crowds, and a helper calling the stops:
  *"আলিপুর! আলিপুর! রাজেন্দ্র কলেজ!"*
- **Trip report card** — every trip ends with a shareable card: time,
  earnings, passengers, race result. *"আমাকে হারাতে পারবে?"*

## Status

Built step by step, with each phase played and approved before the next
begins. Full plan in [REQUIREMENT.md](REQUIREMENT.md).

| Phase | Scope | State |
|-------|-------|-------|
| Branding | Domain, logo, icon, identity | ✅ Done |
| 1a | Real route map data (OpenStreetMap) | ✅ Done, approved 2026-12-27 |
| 1b | Game scaffold + route in 3D | ✅ Done, merged |
| 1c | Bus, driving, cameras, real BD time | ✅ Done, merged |
| 1d | Realistic graphics overhaul + placement fixes | ✅ Done, merged |
| 2 | Passengers, schedule, rival race | 🔄 In PR |
| 3 | Living street + simulator controls | Planned |
| 4 | Polish, trip card, launch | Planned |
| Later | Windows app | Planned |

## Tech stack

- **React + Vite + TypeScript** — shell, menus, HUD
- **Three.js** — the 3D game (plain Three.js, no per-frame React state)
- **Vercel** — static hosting, no backend in v1
- **Windows app** later, by wrapping the same web build

## Monorepo layout

pnpm workspace monorepo:

```text
apps/
  landing/     Coming Soon landing page (React + Vite + TypeScript)
  game/        The game (React + Vite + TypeScript + plain Three.js)
packages/
  brand/       Shared brand constants (@fbs/brand)
  game-data/   Approved real route data from OpenStreetMap (@fbs/game-data)
public/        Exported branding assets (icons, favicon)
docs/          Branding boards and design record
assets/        README hero artwork
```

```bash
pnpm install
pnpm dev          # landing page dev server
pnpm dev:game     # game dev server
pnpm build        # production build of the landing page
pnpm build:game   # production build of the game
pnpm build:all    # build everything
```

### Deploying the landing page on Vercel

1. Import this repository in Vercel.
2. Set **Root Directory** to `apps/landing`.
3. Framework preset: **Vite** (build command and output directory are
   detected automatically; pnpm is detected from the workspace).
4. Add the domain `faridpurbussimulator.vabobd.top` and point its DNS
   record to Vercel as instructed in the dashboard.

The game renders the approved 13.25 km real route in 3D with numbered
Bangla stop boards, and since Phase 1c the bus is drivable: a procedural
city bus in the brand livery (gold "ফরিদপুর" name board, "আলিপুর" route
board), a cockpit with a working steering wheel and speedometer, and
lighting that follows the real Bangladesh clock — headlights, lit windows
and stars at night.

### Graphics

Everything is procedural (no downloaded assets): canvas-generated asphalt
with wheel tracks, patches and worn markings; buildings with shopfronts,
Bangla signboards, AC units and roof water tanks; broadleaf, rain-tree,
palm and banana trees; streetlights, electric poles with sagging wires,
direction signs, billboards, tea stalls and rickshaws at stops; fields,
ponds, clouds and sun glare in the sky shader. ACES tone mapping, soft
shadows that follow the bus, and an environment map regenerated from the
Bangladesh-time sky give paint, glass and chrome real reflections.

Every building, tree and prop is audited against the **entire** route
polyline (exact footprint distance for buildings) so nothing can spawn on
the road where the route loops near itself; the audit result is logged to
the browser console on load.

Quality tiers: `?quality=high|medium|low` (default high) change pixel
ratio, shadow resolution and prop density; without the param the game
also steps pixel ratio down automatically if FPS stays low.

### Controls (easy mode)

| Key | Action |
|-----|--------|
| `W` / `↑` | Accelerate |
| `S` / `↓` | Brake, then reverse |
| `A` `D` / `←` `→` | Steer |
| `Space` | Handbrake |
| `E` | Open/close the door (only when stopped) |
| `H` | Horn |
| `C` | Camera: chase ⇄ cockpit |
| `M` | Whole-route overview |
| `R` | Return to the target stop |
| `P` / `Esc` | Pause / resume |
| `Enter` | Start trip / play again |
| `N` | Mute/unmute sound |

The stop list on the left is a progress display only — you drive the
route; there is no stop teleport in normal play.

### How to play (Phase 2)

Press **Enter** (or the start button) at the New Bus Stand, open the door
with `E`, and let passengers board — each pays a distance fare (৳10–৳30,
৳40 for the full route). Drive the route, stop in the gold zone at each
stop, and open the door to drop off and pick up. Arriving on schedule
earns a ৳20 bonus; running very late makes some waiting passengers leave.
A red **rival bus** runs the same route near your pace and sometimes makes
mistakes: reach a stop first and its passengers are yours, arrive second
and the stop is empty. The HUD shows earnings, passengers on board, the
next stop with its schedule status, the stop win/loss score, and both
buses on the route progress bar. `P` pauses; at Alipur the result panel
shows earnings, time, passengers, race score, on-time stops and
collisions, with an **আবার খেলো** restart. Waiting passengers vary with
the real Bangladesh clock — more in the morning and afternoon peaks.

Preview/testing URL params: `?autodrive=1` lets the bus drive the route
itself (serving every stop; add `&speed=8` to fast-forward the
simulation), `?time=21:30` overrides the Bangladesh
clock for that load, `?camera=cockpit|front`, `?quality=medium|low` for
weaker GPUs, and `?debug=1` re-enables the developer stop jump
(`1`–`8` keys, `?stop=6`). Without params the game always uses real
Asia/Dhaka time.

## Branding

<div align="center">
<img src="public/branding/app-icon-192.png" alt="App icon" width="128"/>
</div>

Final logo: detailed bus front with a gold **"ফরিদপুর"** name board.
Palette: green `#0B6E4F` · dark `#102A24` · gold `#F2B705` · cream
`#FFFBF0`. Typography: Noto Sans Bengali + Inter.

See [BRANDING.md](BRANDING.md) for the full identity, exported icons in
[`public/branding/`](public/branding/), and the editable source in
[Figma](https://www.figma.com/design/wK1hznCbmKbdXgMbjlrCWE).

## Documents

- [REQUIREMENT.md](REQUIREMENT.md) — locked decisions, gameplay, phases
- [BRANDING.md](BRANDING.md) — logo, colors, typography, assets

## License

To be decided. All rights reserved until a license is added.
