# Shadow Syndicate

A server-rendered cyberpunk syndicate management game built with **Node.js**, **Express**, **EJS**, **Tailwind CSS**, and **PostgreSQL** (Neon-compatible).

Recruit operatives, infiltrate the OmniData Vault in turn-based heists, buy gear on the Black Market, and climb the Net Worth leaderboard.

---

## Tech Stack

- **Runtime:** Node.js `24.x`
- **Backend:** Express 4, `express-session` + `connect-pg-simple` (PostgreSQL session store), `bcryptjs`, `express-rate-limit`
- **Frontend:** EJS with `express-ejs-layouts`, compiled Tailwind CSS (`tailwindcss` `3.4.17`), plain browser JS
- **Database:** PostgreSQL (SSL controlled via `sslmode` in `DATABASE_URL`)

---

## What Works Today

### Accounts & Security
- Registration (`/register`), login (`/login`), and `POST /logout`
- Separate auth layout with a Neo-Veridia city scene and rotating hints (`config/hints.js`, `public/js/hints.js`)
- Server-side input validation:
  - **Username:** trimmed, 3–20 characters (`A–Z`, `a–z`, `0–9`, `_`)
  - **Email:** trimmed, valid format, max 255 characters
  - **Password (registration):** at least 8 characters, at most 72 bytes
  - Case-insensitive duplicate check for username/email, plus Postgres `23505` handling
  - Login only checks that both fields are non-empty strings
- Passwords hashed with `bcryptjs` (10 salt rounds)
- Sessions stored in PostgreSQL (`session` table), 24-hour cookie (`httpOnly: true`, `sameSite: 'lax'`, `secure` when `NODE_ENV=production`), regenerated on login and registration
- CSRF protection (`middleware/csrf.js`) using a 32-byte random hex token verified with `crypto.timingSafeEqual` on `POST`, `PUT`, `PATCH`, and `DELETE` requests
- Separate rate limits on `POST /login` and `POST /register`: **10 requests per 15 minutes per IP** (returns HTTP `429`)

### Credits & Agent Recruitment (`/dashboard`)
- Starting credits on registration: **1,500 CR** (`config/game.js`, `migrations/003_starting_credits.sql`)
- Recruitment cost: **500 CR** per operative (`config/game.js`), or **Free (`0 CR`)** when the player has **0** non-captured agents (`status <> 'CAPTURED'`) and fewer than **500 CR** (`game/economy.js`, `recruitPrice`)
- Recruitment runs in a transaction that locks the user row (`SELECT ... FOR UPDATE`), counts usable agents, computes the price, deducts credits when cost > 0, and inserts the new agent as `IDLE`
- Agent codename: trimmed, 2–20 characters (letters, numbers, spaces, underscores)
- Dashboard status labels include `Idle`, `On heist`, `Captured`, `On raid`, and `Recovering`
- Agent classes, randomized starting `hack_stat` shown on the dashboard (`controllers/dashboardController.js`), and heist stats (`game/rules.js`):

| Class | Dashboard Hacking Power | Heist `hack` | Heist `stealth` | Heist `combat` |
|-------|-------------------------|--------------|-----------------|----------------|
| **Netrunner** | 15–25 | 18 | 12 | 6 |
| **Enforcer** | 20–30 | 8 | 6 | 20 |
| **Decryptor** | 10–20 | 16 | 10 | 8 |

  When resolving heist stats (`resolveStats`), legacy agents whose stored `stealth_stat` and `combat_stat` are both `10` (the default for newly recruited agents) use the class stat block above. Agents with any other `stealth_stat` or `combat_stat` use their stored `hack_stat`, `stealth_stat`, and `combat_stat` values.

### Heists (`/heist`)
Turn-based facility infiltration replaces the retired timed raids feature (`GET /raids` redirects to `/heist`).

- **Starting a run (`POST /heist/start`):** pick **1 to 3** unique `IDLE` agents. Their status changes to `ON_HEIST` and the run starts at **Service Dock** (`lobby`, already cleared) with alarm `0` and loot `0`. Only one `ACTIVE` heist is allowed per player (`idx_heist_runs_one_active_per_user`).
- **Map — OmniData Vault** (`game/maps/omnidata.js`, `game/maps/index.js`):

| Room | Type | Difficulty | Loot | Hidden |
|------|------|------------|------|--------|
| **Service Dock** | `entry` | 0 | 0 CR | No (start) |
| **Camera Hub** | `stealth` | 8 | 100 CR | No |
| **Guard Post** | `combat` | 10 | 100 CR | No |
| **Data Relay** | `hack` | 11 | 150 CR | No |
| **Drone Bay** | `combat` | 12 | 200 CR | No |
| **Atrium** | `stealth` | 11 | 150 CR | No |
| **Server Farm** | `hack` | 13 | 250 CR | No |
| **Security Core** | `combat` | 14 | 250 CR | No |
| **OmniData Vault** | `hack` | 16 | 600 CR | No |
| **Black Box** | `stealth` | 15 | 500 CR | Yes (adjacent to Server Farm) |

- **Hidden rooms:** `publicMap` removes unrevealed hidden rooms and any edges touching them, and strips the `hidden` property before sending the map to the browser. Clearing an adjacent room (Server Farm for Black Box) adds the hidden room to `revealed_room_ids` so it becomes visible and reachable.
- **Success odds (`game/rules.js`):**
  - Applies to uncleared rooms resolved by a dice roll (all rooms except the three Code Breaker hack rooms below)
  - `50 + 3 * (stat - (difficulty + difficultyBonus))`, clamped to **10%–95%**
  - Uses the acting agent's stat matching the room type (`hack`, `stealth`, or `combat`) and the alarm value **before** the move
  - Odds are calculated on the server and returned in `options` (`options` is `[]` while a challenge is open)
  - Revisiting an already cleared room skips the roll (`100%` odds, no extra loot) and adds **+5** alarm (capped at `100`)
- **Alarm rules (`game/rules.js`):**
  - Every move into an uncleared room (dice roll or completed Code Breaker challenge) adds **+5** alarm on success or **+25** alarm on failure (`+5` plus `+20`), capped at **100**
  - Alarm stages and difficulty bonuses (not cumulative):

| Alarm | Stage | Difficulty Bonus |
|-------|-------|------------------|
| 0–39 | `calm` | +0 |
| 40–74 | `alert` | +2 |
| 75–99 | `high` | +5 |
| 100 | `lockdown` | Moves disabled |

- **Move outcomes (`game/heist.js`, `POST /heist/move`):**
  - Entering an uncleared **Data Relay**, **Server Farm**, or **OmniData Vault** starts a Code Breaker challenge instead of rolling immediately (see below)
  - **Success:** squad moves into the target room, adds it to `cleared_room_ids`, adds its loot to the run total, and reveals any hidden neighbors
  - **Failure:** squad remains in the current room; only alarm increases and no loot is gained
- **Injury (`game/rules.js`, `controllers/heistController.js`):**
  - When a move **fails** and the resulting alarm is **75–99**, the acting agent is marked injured (`heist_agents.injured = TRUE`) inside the move transaction
  - Not triggered on success or when alarm reaches `100`
- **Lockdown (`game/heist.js`, `controllers/heistController.js`):**
  - Triggered when alarm reaches **100** (including by revisiting a cleared room)
  - In the same transaction: run status is set to `LOCKDOWN`, loot is reset to `0`, `ended_at` is set, the acting agent is marked captured (`heist_agents.captured = TRUE` and `agents.status = 'CAPTURED'`), and all other non-captured squad members return from `ON_HEIST` to `IDLE`
  - No credits or reputation are awarded; the response returns `lootLost`
- **Extraction & rewards (`POST /heist/extract`, `game/heist.js`, `game/economy.js`):**
  - Allowed only while the run is `ACTIVE`, no challenge is `OPEN` (returns `409` otherwise), and `current_room_id` is in `cleared_room_ids`
  - Sets run status to `EXTRACTED`, keeps loot, sets `ended_at`, and returns non-captured squad members from `ON_HEIST` to `IDLE`
  - Rewards (`heistRewards`): `credits = loot` and `reputation = Math.floor(loot / 100)`
  - When `loot > 0`, adds credits and reputation to the user and inserts a `transactions` row of type `HEIST_REWARD` in the same transaction
- **Move log:** each completed move is recorded in `heist_moves` with `agent_id`, `room_id`, `odds`, `success`, and `alarm_after`
- **UI (`views/heist.ejs`, `public/js/heist.js`, `views/partials/relay-scene.ejs`, `public/js/codebreaker.js`):** full-window SVG facility map with reachable room odds, alarm bar (markers at 40 and 75), squad selector, event log, Extract button, start/result overlays, and the Code Breaker overlay

#### Code Breaker (`game/minigames/codebreaker.js`, `game/challenges.js`)
Entering an uncleared **Data Relay**, **Server Farm**, or **OmniData Vault** opens a Code Breaker challenge (`type: 'CODE'`) instead of a dice roll.

| Room | Room ID | Code Length | Symbols | Base Attempts |
|------|---------|-------------|---------|---------------|
| **Data Relay** | `relay` | 4 | 6 (`A`–`F`) | 7 |
| **Server Farm** | `servers` | 4 | 7 (`A`–`G`) | 7 |
| **OmniData Vault** | `vault` | 5 | 7 (`A`–`G`) | 8 |

- **Symbols & scoring:** symbols never repeat in the secret or in a valid guess. After each guess the player sees:
  - **`locked`** — right symbol in the right slot
  - **`loose`** — right symbol in the wrong slot
- **Attempts & reveal:**
  - `margin = stat - (difficulty + difficultyBonus(alarm))`, using the acting agent's `hack` stat (`resolveStats(agent).hack`), the room's `difficulty`, and the current alarm difficulty bonus (`+0` for 0–39, `+2` for 40–74, `+5` for 75–99)
  - `maxAttempts = baseAttempts + Math.floor(margin / 3)`, clamped to **4–10**
  - If `margin >= 5`, one random slot is revealed (`revealed: { position, symbol }`, where `position` is 0-based); otherwise `revealed` is `null`
- **Outcomes:**
  - **Win (`WON`):** counts as a successful move (moves into the room, clears it, adds loot, reveals hidden neighbors, adds `+5` alarm)
  - **Loss (`LOST`) or give up:** counts as a failed move (stays in the current room, adds `+25` alarm capped at `100`, with the same injury and lockdown rules)
- **Rules & safety:**
  - While a challenge is `OPEN`, the player cannot move or extract (both return HTTP `409`). Only one `OPEN` challenge is allowed per run (`idx_heist_challenges_one_open_per_run`).
  - Refreshing the page resumes the open challenge via `GET /heist/state`.
  - The `secret` stays on the server and is never returned in API responses (`toPublicChallenge` / `publicView`).
  - An invalid guess (wrong length, symbol outside the room's pool, or repeated symbol) returns HTTP `400` and does not use an attempt. A challenge that is not `OPEN` returns HTTP `404`.

#### Challenge API (`routes/heistRoutes.js`, `controllers/heistController.js`)
All heist endpoints require login (`requireAuth`). All `POST` endpoints also require a valid CSRF token (`_csrf` in the request body).

- **`GET /heist/state`**
  - Returns `{ run, map, squad, idleAgents, options, challenge }`.
  - `challenge` is `null` when no challenge is open, or `{ id, type, agentId, roomId, symbols, length, maxAttempts, revealed, guesses, status, attemptsLeft }` when one is `OPEN`.
  - While a challenge is `OPEN`, `options` is `[]`.
- **`POST /heist/move`** — body: `{ _csrf, agentId, roomId }`
  - On an uncleared `relay`, `servers`, or `vault` room, creates a `CODE` challenge without modifying the run and returns HTTP `201` with `{ run, squad, map, options: [], challenge }`.
  - If a challenge is already `OPEN` (or on a `23505` conflict), returns HTTP `409` `{ error: "Finish the current challenge first." }`.
  - Other rooms behave as normal moves (returning `{ run, squad, move, map, options }`, plus `result` on lockdown).
- **`POST /heist/challenge/guess`** — body: `{ _csrf, challengeId, guess }` (`guess` is an array of unique allowed symbols matching `length`)
  - Locks the user's active run and open challenge (`FOR UPDATE`). Returns `400` on invalid input or guess (without consuming an attempt), `404` if no active run or matching open challenge exists, and `409` on lock timeout (`55P03`).
  - While the challenge stays `OPEN`, returns `{ challenge }`.
  - When the guess finishes the challenge (`WON` or `LOST`), closes it with `ended_at`, applies the move outcome in the same transaction, and returns the normal move body plus `challenge` (`{ run, squad, move, map, options, challenge }`, plus `result` on lockdown).
- **`POST /heist/challenge/abandon`** — body: `{ _csrf, challengeId }`
  - Uses the same locking and `400`/`404`/`409` responses.
  - Marks the challenge `LOST` with `ended_at`, applies a failed move in the same transaction, and returns the normal move body plus `challenge` (and `result` on lockdown).

### Black Market (`/market`)
Transacted atomically with row locks (`FOR UPDATE`) on item stock, user credits, and inventory.

Catalog (`migrations/005_market_catalog.sql`):

| Item | Type | Price | Bonuses |
|------|------|-------|---------|
| **Encrypted Corporate Data Chip** | `CONSUMABLE` | 800 CR | — |
| **Quantum Decryptor Node** | `CYBERWARE` | 1,200 CR | +8 Hack |
| **Neural Combat Rig** | `CYBERWARE` | 1,800 CR | +10 Combat |
| **Aegis Shield Bypass Key** | `GADGET` | 2,500 CR | +6 Stealth |
| **Neural Interface Overclock** | `CYBERWARE` | 2,500 CR | +20 Hack, +5 Stealth |

### Reputation Ranks (`config/ranks.js`)
Displayed on the Dashboard and Leaderboard alongside `<n> REP`:

| Reputation | Rank Title |
|------------|------------|
| 0–9 | Novice Operator |
| 10–59 | Rising Shadow |
| 60–159 | Net Master |
| 160–309 | Syndicate Legend |
| 310+ | Neo-Veridia Phantom |

### Leaderboard (`/leaderboard`)
- Top **50** players sorted by **Total Net Worth** descending, then reputation descending
- `Net Worth = Liquid Credits + Inventory Value` (sum of `quantity × item price`)
- Highlights the signed-in user's row

---

## Local Setup

1. **Install dependencies** (requires Node.js `24.x`):
   ```bash
   npm install
   ```

2. **Create `.env`** by copying `.env.example`:
   ```bash
   cp .env.example .env
   ```
   Fill in the values:

   | Variable | Required | Default | Description |
   |----------|----------|---------|-------------|
   | `DATABASE_URL` | Yes | — | PostgreSQL connection string (SSL controlled by `sslmode` in the URL) |
   | `SESSION_SECRET` | Yes | — | Long random string used to sign session cookies |
   | `PORT` | No | `3000` | HTTP port |
   | `NODE_ENV` | No | `development` | Set to `production` when deployed |

   The server throws an error on startup (`config/env.js`) if `DATABASE_URL` or `SESSION_SECRET` is missing.

3. **Run database migrations in order:**
   ```bash
   psql "$DATABASE_URL" -f migrations/001_initial_schema.sql
   psql "$DATABASE_URL" -f migrations/002_market_stock_and_seed.sql
   psql "$DATABASE_URL" -f migrations/003_starting_credits.sql
   psql "$DATABASE_URL" -f migrations/004_sessions.sql
   psql "$DATABASE_URL" -f migrations/005_market_catalog.sql
   psql "$DATABASE_URL" -f migrations/006_heist_tables.sql
   psql "$DATABASE_URL" -f migrations/007_retire_raids.sql
   psql "$DATABASE_URL" -f migrations/008_heist_challenges.sql
   ```
   - `001`–`006` and `008` are safe to re-run.
   - **`007_retire_raids.sql`** marks any `IN_PROGRESS` rows in `raid_logs` as `FAILED` (with `completed_at = NOW()`) and sets `ON_RAID` agents back to `IDLE`, keeping all tables. **Run `007` only after the new code is deployed.**
   - **`008_heist_challenges.sql`** only adds the `heist_challenges` table (and its indexes), is safe to re-run, and **must run before deploying code that uses it**.

4. **Run the unit tests:**
   ```bash
   npm test
   ```

5. **Start the dev server** (compiles Tailwind CSS to `public/css/app.css` and starts Node with `--watch`):
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000`.

### Scripts
- `npm run build:css` — compiles `src/styles.css` to `public/css/app.css` (minified, gitignored)
- `npm run dev` — builds CSS and runs `node --watch server.js`
- `npm start` — runs `node server.js`
- `npm test` — runs unit tests with Node's built-in test runner (`node --test`)

---

## Deploying to Render

1. Run migrations `001` through `006`, plus `008_heist_challenges.sql` (in order), against your production PostgreSQL database (for example, Neon). `008_heist_challenges.sql` only adds the `heist_challenges` table, is safe to re-run, and must run before deploying code that uses it.
2. Create a **Web Service** on Render pointing to this repository, **in the same region as your database** to keep database round trips low.
3. Configure the service:
   - **Build Command:** `npm install && npm run build:css`
   - **Start Command:** `npm start`
4. Set the environment variables in Render:
   - `DATABASE_URL` — production PostgreSQL connection string (include `sslmode=require` as required by your host)
   - `SESSION_SECRET` — strong random secret (e.g. `openssl rand -hex 32`)
   - `NODE_ENV` — `production`
5. After the new code is deployed, run `migrations/007_retire_raids.sql` against the production database.

---

## Planned (Not Built Yet)

The following features are planned for future versions and are **not** currently implemented in this codebase:

- **City map** — interactive districts across Neo-Veridia
- **Homes** — player hideouts and upgrades
- **Attacks** — player-versus-player actions
- **Stock exchange** — tradable corporate shares and price swings
- **Bot crews** — AI-controlled crews that populate Neo-Veridia alongside real players:
  - Only a few bot crews are tagged
  - Bot crews stay off leaderboards
  - They never claim to be human
  - Their presence is reduced as real players join

---

## Author

Created by **Mridul Jha** ([@Loki-Snape](https://github.com/Loki-Snape)).
