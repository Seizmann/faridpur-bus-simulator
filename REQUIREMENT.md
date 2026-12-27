# Faridpur Bus Simulator — Requirements

> ফরিদপুর বাস সিমুলেটর
>
> Status: decisions locked in discussion on 2026-12-27. This document is the
> source of truth for what will be built. Anything marked **Open** is not yet
> decided and must be discussed before it is implemented.

## 1. What this is

A realistic bus simulator game set in Faridpur city, Bangladesh — the
creator's own district. The player drives a city bus on one real route,
picks up and drops off passengers against the clock, and races a rival bus
on the same route for the passengers waiting at each stop.

It is built first for the desktop browser, hosted on Vercel, with a Windows
app as a later step. The goal is a game people actually play and share,
starting with the people of Faridpur who will recognize their own roads.

### Why people would play and share it

- **Their own city.** Faridpur locals drive roads, crossings, and landmarks
  they know from daily life. Recognition is the core appeal.
- **A race inside a simulator.** Reaching a stop before the rival bus earns
  its passengers; arriving second means an empty stop. Every stop is a
  small contest, so a calm simulator still produces tension and stories.
- **Real Bangladesh time.** The in-game time of day follows the real clock
  in Bangladesh (Asia/Dhaka): morning in the morning, afternoon in the
  afternoon, night at night. The same route looks and feels different
  depending on when you play, including for Faridpur expatriates playing
  from abroad.
- **A shareable result.** Each completed trip ends with a trip report card
  (time, earnings, passengers carried, race result) that can be downloaded
  and shared as a challenge to friends.

## 2. Locked decisions

| # | Decision | Choice |
|---|----------|--------|
| 1 | Purpose | A viral, shareable game people play and pass on |
| 2 | Theme | Bus simulator, realistic simulator type |
| 3 | Setting | Faridpur city, the creator's own district |
| 4 | Route | Inside Faridpur city (see §3) |
| 5 | Core gameplay | Passenger pickup/drop-off with schedule pressure **and** racing a rival bus for passengers at each stop |
| 6 | Camera | Cockpit view and external view, toggled with the `C` key |
| 7 | Platform | Desktop browser first, Windows app later |
| 8 | Stack | React + Vite + TypeScript + Three.js |
| 9 | Controls | Two modes: easy and simulator (see §5) |
| 10 | Time of day | Real Bangladesh time (Asia/Dhaka) |
| 11 | Street life | Fully alive: all vehicle types, pedestrians, helper calls |
| 12 | Map fidelity | Exact real map at real distances |
| 13 | Share moment | Trip report card at the end of the route |
| 14 | Name | ফরিদপুর বাস সিমুলেটর (Faridpur Bus Simulator) |
| 15 | Hosting | Vercel |
| 16 | Repository | https://github.com/Seizmann/faridpur-bus-simulator |
| 17 | Build order | Step by step; the creator plays and approves each phase before the next begins |
| 18 | Domain | faridpurbussimulator.vabobd.top for now; paid domain later if users grow |
| 19 | Logo / branding | Detailed bus front with gold "ফরিদপুর" name board; green/gold/cream palette (see `BRANDING.md`) |

## 3. Route

The route runs inside Faridpur city, in this order:

1. **রাজবাড়ী রাস্তার মোড়** (Rajbari road crossing) — at the beginning,
   before the bus stand
2. **নতুন বাস স্ট্যান্ড** (New Bus Stand) — the trip starts here
3. **ভাঙ্গা রাস্তার মোড়** (Bhanga road crossing)
4. **মেডিকেল** (Medical)
5. **চরকমলাপুর** (Char Kamalapur)
6. **রাজেন্দ্র কলেজ** (Rajendra College)
7. **টেপাখোলা** (Tepakhola)
8. **আলিপুর** (Alipur) — end of the route

The map must reproduce the real road layout at real distances — no
compressed distances and no hand-arranged substitute route. Road geometry
comes from real map data (for example OpenStreetMap); landmark placement is
corrected against the creator's local knowledge and, where available,
photos of the real places.

**Route data approved 2026-12-27:** the real route was extracted from
OpenStreetMap (routed with OSRM), drawn over the map, and approved by the
creator as-is. Total 13.25 km; data lives in `packages/game-data`
(provenance and stop confidence notes in its `PROVENANCE.md`).
**Still open:** which side of the road each stop is on, and the precise
start/end points — tuned during Phase 1/2 with the creator.

## 4. Core gameplay

One trip = drive the route from the New Bus Stand to Alipur.

- At each stop, the player must stop in the marked zone and open the door.
  Waiting passengers board; passengers for that stop get off. Fares are
  collected and added to the trip earnings.
- The trip runs against a schedule: each stop has an expected arrival
  time, and running late or early affects the trip result.
- A rival bus runs the same route. If the player reaches a stop first,
  the waiting passengers are theirs. If the rival arrives first, it takes
  the passengers and the player finds the stop empty.
- Driving quality matters: collisions, harsh braking, and missed stops
  reduce the trip result; clean, on-time driving improves it.
- At Alipur the trip ends and the trip report card is shown: trip time,
  earnings, passengers carried, stops won/lost against the rival, and
  driving incidents. The card can be downloaded as an image for sharing.

**Phase 2 rules approved 2026-12-27:** fare ৳10–৳30 by distance between
stops, ৳40 for the full route (rounded to the nearest ৳5); 3–12
passengers waiting per stop, more in the morning/afternoon peaks driven
by the real Bangladesh clock; the rival runs near the player's pace with
mild rubber-banding and occasional mistakes (slow dwell, brief stall),
so the race is winnable but not easy. Schedule targets use a realistic
city pace (~27 km/h) plus dwell allowance; arriving on time earns a ৳20
bonus, and running very late makes some waiting passengers leave. Exact
scoring beyond earnings/race/on-time remains tuning with the creator
playing.

## 5. Controls

Two control modes, selectable by the player:

### Easy mode

- `W/A/S/D` or arrow keys — drive and steer
- `Space` — brake
- `E` — open/close door at stops
- `H` — horn
- `C` — switch camera

Anyone opening the link must be able to play immediately in this mode.

### Simulator mode

Everything in easy mode, plus the realistic layer:

- Engine start/stop
- Manual gear shifting
- Indicators
- Handbrake
- Working mirrors that the player is expected to use

**Open:** exact key bindings for the simulator layer, and whether a
gamepad / steering wheel is supported in v1 or later.

## 6. Camera

- **Cockpit view** — from the driver's seat: steering wheel, dashboard,
  mirrors, and the road ahead. This carries the simulator feeling.
- **External view** — behind the bus, showing the whole bus and its
  surroundings. Better for stopping precisely, overtaking the rival, and
  screenshots.
- `C` toggles between them at any time.

## 7. Time of day

The in-game sun and lighting follow the real time in Bangladesh
(Asia/Dhaka), regardless of where the player is:

- Morning play = morning light
- Afternoon play = late-day / sunset light
- Night play = streetlights, headlights, lit dashboard

**Open:** whether the player can override the time for a single trip
(for example to see the route at sunset on demand). Default assumption:
no override in v1; the real clock is the feature.

## 8. The living street

The road must feel like Faridpur, not an empty test track:

- Rickshaws, battery autos, motorcycles, CNGs, cars, other buses and
  trucks, each behaving according to its type
- Pedestrians crossing, waiting at stops, and gathered near shops
- A helper calling the stops ("আলিপুর! আলিপুর! রাজেন্দ্র কলেজ!")
- Shopfronts, signs, and street detail that make each area recognizable

Performance rule: detail reduces with distance so the game runs on an
ordinary PC in the browser. A beautiful game nobody can run fails the
purpose in §1.

**Open:** helper voice approach (recorded, synthesized, or text-only in
v1), traffic density by time of day, and weather. Weather is out of scope
for v1 unless decided otherwise.

## 9. Technology and hosting

- **Stack:** React + Vite + TypeScript for the shell, menus, and HUD;
  plain Three.js for the 3D game. Fast-changing game state (speed,
  position, score) must not be pushed through React state every frame.
- **Hosting:** Vercel. The game is fully static in v1 — no backend, no
  database, no accounts.
- **Bandwidth caution:** Vercel's free tier has bandwidth limits. Keep the
  bundle and assets as small as practical, compress map/model data, and
  watch usage if the game spreads. Because the build is static, it can
  move to Cloudflare Pages later without code changes if bandwidth becomes
  a problem.
- **Windows app:** later, by wrapping the same web build (for example
  with Tauri). No separate codebase.
- **Domain:** faridpurbussimulator.vabobd.top for now (decided
  2026-12-27); a paid domain will be bought later if the player base
  grows.
- **Branding:** locked 2026-12-27 before Phase 1 — see `BRANDING.md`.
  Final logo is the detailed bus front with a gold "ফরিদপুর" name board;
  palette green `#0B6E4F` / dark `#102A24` / gold `#F2B705` / cream
  `#FFFBF0`; Noto Sans Bengali + Inter. Editable source is the Figma
  file linked from `BRANDING.md`; exported icons live in
  `public/branding/`.

### Honest limits

- Browser 3D with Three.js can reach realistic-style graphics; it will not
  match a large native simulator's photorealism. The realism budget goes
  to the bus, the cockpit, lighting, and recognizable places first.
- Real distances mean a real-length trip. The race, the street life, and
  the schedule exist to keep the whole trip engaging; if playtesting shows
  dead stretches, that is raised with the creator before any distance is
  changed, because real distance is a locked decision (§2 #12).

## 10. Build phases

Each phase is played and approved by the creator before the next begins.
No phase starts on assumptions the previous phase disproved.

### Phase 1 — Map and driving

- Project scaffold (React + Vite + TypeScript + Three.js), deployed to
  Vercel from the start so every phase is playable by link
- Real Faridpur road layout for the route at real distances, with the
  eight named places recognizable
- The bus: exterior, cockpit, both cameras (`C`), easy-mode driving
- Real Bangladesh time driving the sun and lighting
- **Done when:** the creator can drive the full route and recognizes the
  places and the road.

**Progress:** 1a route data approved 2026-12-27; 1b scaffold + route in 3D
merged (PR #3); 1c bus, cockpit, easy driving, `C` cameras, and real
Bangladesh time lighting merged (PR #4). Creator feedback on 1c (graphics
quality, buildings on the road, stop-list teleport) addressed by the
graphics overhaul: realistic procedural environment, audited roadside
placement against the whole route polyline, stop list is display-only —
merged (PR #5). Phase 1 approved by the creator starting Phase 2 with the
proposed rules on 2026-12-27.

### Phase 2 — Passengers and the race

- Stops with boarding/alighting, fares, and earnings
- Schedule pressure and trip timing
- The rival bus and stop-by-stop passenger contest
- Driving-quality effects (collisions, harsh braking, missed stops)
- **Done when:** a full trip plays as a complete game loop, win or lose.

**Progress:** implemented on branch `phase-2-passengers-race` with the
approved rules above: start/pause/result flow, visible waiting passengers
who walk to the door and board/alight one by one, distance fares, schedule
with on-time bonus and late departures, a red rival bus contesting every
stop, race HUD with both buses on the route progress bar, and helper stop
calls as a text banner (voice still open). Awaiting creator review/merge
and a full driven trip.

### Phase 3 — The living street

- Traffic of all local vehicle types with type-appropriate behavior
- Pedestrians, stop crowds, shopfront life
- Helper stop calls
- Simulator control mode (engine, gears, indicators, handbrake, mirrors)
- **Done when:** the road feels like Faridpur and simulator mode is fully
  playable.

### Phase 4 — Polish and sharing

- Trip report card with image download/share
- Menu, HUD, pause, and result screens finished to a public standard
- Performance pass for ordinary PCs; loading experience
- Sound: engine, horn, door, street ambience
- **Done when:** the creator approves it for public launch.

### Later (not v1)

- Windows app
- Leaderboard or any backend/account features
- Additional routes, weather, free-drive mode
- Mobile support

## 11. Out of scope for v1

- Mobile / touch controls (desktop browser first)
- Accounts, leaderboard, multiplayer, any backend
- Whole-city free drive beyond the route
- Weather system
- Monetization

## 12. Working process

- Discussion first, decisions locked one at a time, then this document,
  then code. New features follow the same order.
- One branch and one pull request per step; the creator reviews and merges.
- All GitHub writing (commits, PR descriptions, reviews, comments) in
  professional English.
- Claims are verified by playing the deployed build, not by assertion.
  Each phase report names exactly what was checked.
- The creator's local knowledge of Faridpur overrides map data and
  assumptions wherever they disagree.

## 13. Open questions

1. Stop-side placement and precise start/end points (Phase 1/2 tuning; route data itself approved 2026-12-27).
2. Scoring beyond earnings/race/on-time, and Phase 2 tuning after the
   creator plays (fare/passenger/rival rules approved 2026-12-27).
3. Simulator-mode key bindings; gamepad/wheel support timing.
4. Helper voice approach.
5. License for the repository.
6. Launch plan: where and how Faridpur players first hear about it.
7. Paid domain, if and when the player base grows.
