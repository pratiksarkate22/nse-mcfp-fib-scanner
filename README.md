# NSE MCFP FibSL Scanner & Trade Tracker

Full-stack local web dashboard and 1:1 Pine Script v6 strategy engine for **NSE 5m Momentum-Consolidation Fib Pullback (Long) - Fib SL + Dynamic Trail** (`MCFP FibSL`), scanning all **500 Nifty 500** stocks in real time with strategy variations, TradingView charts, historic multi-date analysis, and live trade alerts.

## Features

- **Exact Original Strategy (`src/strategy.mjs`)**: 1:1 JavaScript port of the Pine Script v6 state machine (`Phase 0–5`), Fib SL snapping, risk-per-trade quantity sizing (0.03% brokerage + 1-tick slippage using per-stock `tickSize`), Dynamic R-Multiple Trailing Stop (`1.5R -> 0R`, `2R+ -> floor(R)-1`), and `15:00 IST` intraday square-off.
- **Exact Inverse Short Strategy (`src/shortStrategy.mjs` & `src/shortVariations.mjs`)**: Dedicated SHORT-side section (`Down Momentum` → `Consolidation` → `P1 Breakdown` → `Fib Bounce Zone` → bearish close entry with Fib SL snapped **above** entry and Dynamic R-trail **down**), mirroring all 6 variations (including **Evening Star ~0.786**).
- **Separate Long & Short Dashboard Sections**: Dedicated KPIs, trade blotters (`Trades Taken Long` / `Trades Taken Short`), independent scanners with `Zone Hit` tabs, column filters, sorting, lazy pagination, and unified Long + Short signal feed & live alerts.
- **6 Strategy Variation Tabs (`src/variations.mjs`)**: All variations run **simultaneously live** (Long + Short) against the shared 5m candle DB with per-variation alerts, rules card, and verified Long/Short reference metrics while keeping `Original (Pine 1:1)` untouched:
  - `Original (Pine 1:1)` — unmodified baseline
  - `Top Risk-Adj` — `minConsBars=3`, `lastEntry=10:30`, `Leg% <= 1.5%`, `Nifty50 Breadth >= 50%`
  - `Tight Morning` — `minConsBars=2`, Fib Zone `0.382–0.618`, `lastEntry=10:00`
  - `Higher Freq` — original rules + `Leg% <= 1.2%`, `Nifty50 Breadth >= 50%`
  - `Balanced` — `minConsBars=2`, `maxConsRetr=0.50`, Fib Zone `0.382–0.618`, `lastEntry=10:30`
  - `Morning Star ~0.786` — 3-bar Morning Star reversal in `0.618–0.880` retracement band with Star-low SL
- **Split Live & Historic Data Sources**:
  - **Current Date (`todayIST`)**: Official public **NSE CM Market Live MCP** (`https://mcp.nseindia.in/cmmkt/mcp`, no auth required) polling all 500 Nifty 500 stocks in ~1–2s and building 5m OHLC bars during `09:15–15:29 IST` (`source = 'nse-mcp'`). Starting mid-session after `09:20 IST` automatically backfills missing `09:15 → now` 5m candles via Yahoo Finance (`range=1d`, `skipExisting=true`) while preserving live `nse-mcp`/`kite` bars and merging same-bucket live pseudo-ticks.
  - **Historic Dates (`< todayIST`)**: Parallel **Yahoo Finance 5m** chart sync (`5D` / `1M` buttons) tagged `source = 'yahoo'` with `excludeToday = true` and `skipExisting = true`.
  - **Kite MCP Support**: Optional exact 5m candle ingestion via `POST /api/ingest` or `scripts/ingest_from_transcript.mjs` (`source = 'kite'` rows are preserved).
- **Interactive TradingView Charts**: Local **TradingView Lightweight Charts v5** (`Strategy Chart (TV)`) with P1, P2, shaded Fib zone box, Entry, Dynamic Trailing SL, volume histogram, and `BO` / `Fib` / `LONG` / `SL↑` / `EXIT` markers, plus a toggleable **TradingView Widget** tab (`NSE:<SYMBOL>`).
- **Fast Progressive Dashboard**:
  - NDJSON streaming (`GET /api/state/stream`) renders the latest date first (~220 ms cold) and streams older history progressively.
  - Date-scoped caching (live NSE polls only invalidate `todayIST`).
  - Dedicated **`Zone Hit`** tab with live phase counts, **inline column filters + sorting** on both tables, and lazy pagination (50 rows/page + infinite scroll / Load More).
  - Live **SSE trade alerts** (Web Audio chime, clickable in-page toast tagged with strategy name, and browser notifications on `localhost` / HTTPS).

---

## Project Structure

```text
src/
  server.mjs        # Zero-framework HTTP + SSE + NDJSON streaming server
  strategy.mjs      # Exact 1:1 Pine Script v6 MCFP FibSL LONG engine (untouched)
  shortStrategy.mjs # Exact 1:1 inverse MCFP FibSL SHORT engine
  variations.mjs    # 6 live LONG variations + Morning Star ~0.786 evaluator
  shortVariations.mjs # 6 live SHORT variations + Evening Star ~0.786 evaluator
  db.mjs            # Built-in node:sqlite persistence (data/scanner.db)
  nseMcp.mjs        # Direct NSE CM Market Live MCP client & 60s auto-poller
  historySync.mjs   # Yahoo Finance 5m historic downloader (excludes today)
  instruments.mjs   # Builds Nifty 500 / Nifty 50 instrument catalog
public/
  index.html        # Dashboard UI
  app.js            # Progressive loader, Lightweight Charts v5, filters, alerts
  styles.css        # Dark-mode layout & sticky filter table styling
data/
  ind_nifty500list.csv
  ind_nifty50list.csv
  kite_nse_instruments.csv
  nifty500_instruments.json
scripts/
  eval_cli.mjs
  ingest_from_transcript.mjs
test/
  strategy.test.mjs
  shortStrategy.test.mjs
  variations.test.mjs
  nseMcp.test.mjs
```

---

## Prerequisites

- **Node.js `>= 22.5`** (tested on Node `v26.13.1`; uses built-in `node:sqlite`)
- **pnpm** (recommended; or `npm`)

---

## Setup & Run Locally

### 1. Clone and install dependencies
```bash
git clone https://github.com/pratiksarkate22/nse-mcfp-fib-scanner.git
cd nse-mcfp-fib-scanner
pnpm install
```

*(Optional: refresh the Nifty 500 instrument mapping anytime with `pnpm run sync-instruments`.)*

### 2. Start the server

**With live 60s NSE MCP auto-polling (recommended during market hours):**
```bash
pnpm run start:live
```

**Manual polling mode:**
```bash
pnpm start
```

Open **http://127.0.0.1:3456** in your browser.

> Optional env vars: `PORT=4000` (default `3456`), `HOST=0.0.0.0` (default `127.0.0.1`), `AUTO_NSE_MCP=1`.

### 3. Sync historic 5-minute data (first run)
`data/scanner.db` is created automatically on startup and is excluded from Git (it grows to ~150 MB for 1 month of 500 stocks).

1. Click **`Sync History (5D)`** or **`Sync History (1M)`** in the top bar to fetch historic 5m candles (`< todayIST`) from Yahoo Finance.
2. During NSE market hours (`09:15–15:30 IST`), keep **`Auto 60s: ON`** (or click **`Poll NSE 500`**) to update today's live quotes and 5m bars from NSE MCP.
3. Click **`Alerts: ON`** (and **`Test Trade Alert`** inside **Strategy Inputs**) to allow audio/notification alerts.

---

## Access From Your Laptop or Remotely (Option 4 — Local Hosting)

### A. Same Wi-Fi (Phone → Laptop)
Start the server bound to all interfaces:
```bash
HOST=0.0.0.0 pnpm run start:live
```
On Windows (`cmd.exe`):
```cmd
set "HOST=0.0.0.0" && pnpm run start:live
```
Find your phone/host IP (e.g. `192.168.1.2`) and open on your laptop:
```text
http://192.168.1.2:3456
```
*(In-page toast alerts, audio chimes, and live SSE work over plain HTTP LAN. Desktop OS browser `Notification` popups require `localhost` or `https://`.)*

### B. Anywhere Over HTTPS (Cloudflare Tunnel or Tailscale)
Keep the database 100% local with zero cloud hosting fees:
- **Cloudflare Quick Tunnel** (`cloudflared` installed):
  ```bash
  cloudflared tunnel --url http://127.0.0.1:3456
  ```
  Opens a temporary HTTPS URL you can access from any device (supports SSE & desktop notifications).
- **Tailscale**: Install Tailscale on both phone and laptop, run `HOST=0.0.0.0 pnpm run start:live`, and open `http://<tailscale-ip>:3456` privately.

---

## Run Tests

```bash
pnpm test
```

## Notes & Troubleshooting

- **Paper/Signal Tracker Only**: This app tracks virtual Long entries, Fib stops, and dynamic trailing stops for research/monitoring. It does **not** place real-money orders.
- **Keep Android awake**: If hosting on Termux/Android during market hours, keep the app active (or enable a Termux wake lock) so OS battery optimization doesn't pause the 60s poller.
- **Resetting data**: Stop the server and remove `data/scanner.db*`, then restart and re-run **`Sync History (5D)`** or **`(1M)`**.
- **Original Pine strategy unchanged**: All custom variations live inside `src/variations.mjs`; `src/strategy.mjs` stays a strict 1:1 port of the original Pine Script.
