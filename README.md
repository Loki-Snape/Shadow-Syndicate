# Shadow Syndicate

A server-rendered cyberpunk syndicate management game built with **Node.js**, **Express**, **EJS**, **Tailwind CSS**, and **PostgreSQL** (Neon-compatible).

Recruit operatives, send them on timed corporate raids, buy gear on the Black Market, and climb the Net Worth leaderboard.

---

## Tech Stack

- **Runtime:** Node.js `24.x`
- **Backend:** Express 4, `express-session` + `connect-pg-simple` (PostgreSQL session store), `bcryptjs`, `express-rate-limit`, `node-cron`
- **Frontend:** EJS with `express-ejs-layouts`, compiled Tailwind CSS (`tailwindcss` `3.4.17`)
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
- Recruitment cost: **500 CR** per operative (atomic credit deduction in a database transaction)
- Agent codename: trimmed, 2–20 characters (letters, numbers, spaces, underscores)
- Classes and randomized starting Hacking Power (`controllers/dashboardController.js`):

| Class | Hacking Power |
|-------|---------------|
| **Netrunner** | 15–25 |
| **Enforcer** | 20–30 |
| **Decryptor** | 10–20 |

### Timed Raids (`/raids`)
Launch any `IDLE` operative against a corporate target (`controllers/raidController.js`):

| Target | Operation | Difficulty | Duration | Reward |
|--------|-----------|------------|----------|--------|
| **OmniData** | OmniData Vault Breach | `EASY` | 60 s | 350 CR |
| **Aegis Corp** | Aegis Corp Infiltration | `MEDIUM` | 120 s | 800 CR |
| **Quantum Dynamics** | Quantum Dynamics Core Extraction | `HARD` | 300 s | 2,500 CR |

- Live client-side countdown timers for active operations
- Background worker (`workers/raidWorker.js`) runs every **10 seconds** (`*/10 * * * * *`) using `FOR UPDATE OF rl SKIP LOCKED`
- **85%** chance of success (`Math.random() < 0.85`):
  - **SUCCESS:** credits awarded, **+10 reputation**, transaction logged, agent returns to `IDLE`
  - **FAILED:** no credits or reputation awarded (`0 CR` in history), agent returns to `IDLE`
- Mission history displays the latest **20** completed raids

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
   ```
   All five migrations are safe to re-run.

4. **Start the dev server** (compiles Tailwind CSS to `public/css/app.css` and starts Node with `--watch`):
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000`.

### Scripts
- `npm run build:css` — compiles `src/styles.css` to `public/css/app.css` (minified, gitignored)
- `npm run dev` — builds CSS and runs `node --watch server.js`
- `npm start` — runs `node server.js`

---

## Deploying to Render

1. Run migrations `001` through `005` (in order) against your production PostgreSQL database (for example, Neon).
2. Create a **Web Service** on Render pointing to this repository.
3. Configure the service:
   - **Build Command:** `npm install && npm run build:css`
   - **Start Command:** `npm start`
4. Set the environment variables in Render:
   - `DATABASE_URL` — production PostgreSQL connection string (include `sslmode=require` as required by your host)
   - `SESSION_SECRET` — strong random secret (e.g. `openssl rand -hex 32`)
   - `NODE_ENV` — `production`

---

## Planned (Not Built Yet)

The following features are planned for future versions and are **not** currently implemented in this codebase:

- **Heists** — multi-step operations with higher stakes and Heat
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
