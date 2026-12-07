# PrismFlow — Daily Light-Sculpting & Chromatic Beam Puzzle

> Built for **Reddit’s Game of the Day Hackathon 2026** (`@devvit/web` + React 19 + Hono + Redis + HTML5 60fps Canvas + Web Audio API)

**PrismFlow** is a tactile daily optical puzzle running natively inside Reddit Interactive Posts. Every UTC day generates a deterministic, mathematically verified **7×7 Light Chamber** where Redditors place mirrors (`/` `\`), chromatic splitters (`◇`), and route light through color filters to ignite every target crystal in as few pieces as possible.

---

## Core Features

- **100% Deterministic Daily Chambers (365-Day Verified):**
  - `src/shared/prismEngine.ts` uses a seeded PRNG (`mulberry32`) + reverse-engineered ray-trace verification so every daily UTC chamber is guaranteed solvable and never trivially solved on an empty board.
- **60fps Additive Laser Canvas & Tactile Web Audio (`src/client/game.tsx`, `src/client/audio.ts`):**
  - Multi-layer neon beam glow (`globalCompositeOperation = 'lighter'`), traveling light photons, crystal ignition shockwaves, and a pentatonic Web Audio glass-marimba synth.
  - One-tap interaction (`place` / `rotate` / `remove`) designed for both Reddit mobile and desktop modal views, plus **Smart Hint** and **Bonus Practice Chambers**.
- **Animated Inline Feed Splash (`src/client/splash.tsx`):**
  - Renders a live refracting diamond prism beam behind a glass card displaying today's chamber number, user streak, and community solve stats via `requestExpandedMode()`.
- **Devvit Server + Redis Leaderboard + Anti-Cheat + Spoiler-Free Comment Sharing (`src/server/routes/api.ts`):**
  - Server re-runs `traceBeams(chamber, placements)` on `POST /api/complete` to prevent client score spoofing.
  - Persists daily Top 10 leaderboard (`redis.zRange`), atomic first-solve counts (`redis.hSetNX`), daily streaks (`pf:user:<username>`), and 1-click spoiler-free 7×7 emoji grid comment sharing (`POST /api/share` -> `reddit.submitComment`).

---

## Local Development, Tests & Deployment

```bash
# 1. Install dependencies
npm install

# 2. Run 365-day solvability, physics & anti-spoiler unit tests
npm run test:unit

# 3. Typecheck, lint, and build Devvit client + server bundles
npm run test:types
npm run lint
npm run build

# 4. Authenticate & test live on Reddit Devvit Playtest
npx devvit login
npm run dev

# 5. Upload & deploy app version to Reddit
npm run deploy
```
