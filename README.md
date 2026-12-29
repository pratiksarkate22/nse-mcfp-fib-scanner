# NSE MCFP FibSL Scanner & Trade Tracker (Kite CLI Only)

Full-stack local web dashboard and 1:1 Pine Script v6 strategy engine for **NSE 5m Momentum-Consolidation Fib Pullback (`MCFP FibSL`, Long & Short)**, scanning all **500 Nifty 500** stocks in real time via Zerodha's official **`kite-cli`** (WebSocket live ticks + `1D`/`5D`/`1M`/`100D` exact 5m historical candles). **Zero Yahoo Finance & zero NSE MCP dependencies.**

## Features

- **Exact Original Long Strategy (`src/strategy.mjs`)**: 1:1 JavaScript port of the Pine Script v6 state machine (`Phase 0–5`), Fib SL snapping, risk-per-trade quantity sizing (0.03% brokerage + 1-tick slippage using per-stock `tickSize`), Dynamic R-Multiple Trailing Stop (`1.5R -> 0R`, `2R+ -> floor(R)-1`), and `15:00 IST` intraday square-off. *(Untouched.)*
- **Exact Inverse Short Strategy (`src/shortStrategy.mjs` & `src/shortVariations.mjs`)**: Dedicated SHORT-side section mirroring all 6 variations (including **Evening Star ~0.786**).
- **6 Live Strategy Variations (`src/variations.mjs`)**: All run simultaneously live (Long + Short) with per-variation alerts, rules card, and separate Long/Short sections (`Original`, `Top Risk-Adj`, `Tight Morning`, `Higher Freq`, `Balanced`, `Morning Star / Evening Star ~0.786`).
- **Kite CLI Data Engine (`src/kiteCli.mjs`)**:
  - **Live ticks (`09:15–15:30 IST`):** Single WebSocket stream (`kite --json stream ticks --tokens <500_TOKENS> --mode full --limit 0 --timeout-seconds 0`) bypassing the ~90 MB instrument cache. Builds exact `source = 'kite'` 5m OHLCV bars in real time with zero delay.
  - **Late-start `1D` & multiday history (`5D` / `1M` / `100D`):** Uses `kite historical candles --interval 5minute` (1 call/stock up to 100 calendar days), throttled safely at ~2.5 req/s with live progress and ETA.
  - **Daily Login UX:** Clicking **`Login to Kite`** launches an interactive `kite auth login` terminal window on Windows/macOS/desktop Linux (or shows the copyable command on headless/Termux). Passwords and 2FA **never** enter the browser or server. The dialog auto-checks every 5s and starts the live WebSocket stream automatically once signed in.
- **Interactive TradingView Charts**: Local **TradingView Lightweight Charts v5** (`Strategy Chart (TV)`) with P1, P2, shaded Fib zone box, Entry, Dynamic Trailing SL, volume histogram, and markers, plus a toggleable **TradingView Widget** tab.
- **Fast Progressive Dashboard**: NDJSON streaming (`GET /api/state/stream`), date-scoped caching, **`Zone Hit`** tabs with live counts, inline column filters + sorting, lazy pagination (50 rows/page), and live SSE alerts.

---

## Prerequisites

1. **Node.js `>= 22.5`** (uses built-in `node:sqlite`) and **pnpm**.
2. **Zerodha `kite-cli` (`v0.3.1+`)** — free with a normal Zerodha account (no ₹500/mo Kite Connect subscription required):
   - **Windows (PowerShell):**
     ```powershell
     irm https://raw.githubusercontent.com/zerodha/kite-cli/main/scripts/install.ps1 | iex
     ```
   - **Linux / macOS / Termux:**
     ```sh
     curl -fsSL https://raw.githubusercontent.com/zerodha/kite-cli/main/scripts/install.sh | sh
     ```

---

## Setup & Run Locally

### 1. Clone and install
```bash
git clone https://github.com/pratiksarkate22/nse-mcfp-fib-scanner.git
cd nse-mcfp-fib-scanner
pnpm install
```

### 2. Daily Kite login (once each morning after `06:00 IST`)
```sh
kite auth login
```
*(Or start the server first and click **`Login to Kite`** in the top bar.)*

### 3. Start the server
```bash
pnpm run start:live
```
On Windows (`cmd.exe`) for LAN access (phone/laptop):
```cmd
set "HOST=0.0.0.0" && pnpm run start:live
```
Open **http://127.0.0.1:3456** (or `http://<laptop-ip>:3456` from your phone / Companion APK).

### 4. Sync exact Kite 5m candles
- Click **`Sync 1D`**, **`Sync 5D`**, **`Sync 1M`**, or **`Sync 100D`** in the top bar (~3 min for all 500 stocks at 2.5 req/s).
- During market hours (`09:15–15:30 IST`), **`Start Kite WS`** streams real-time ticks for all 500 stocks simultaneously in 1 WebSocket connection.

---

## Run Tests

```bash
pnpm test
```

## Notes
- **Paper/Signal Tracker Only**: Read-only market data commands (`stream ticks`, `market quote`, `historical candles`). Never places real-money orders.
- **No Yahoo / No NSE MCP**: All market data comes exclusively from your authenticated `kite-cli` session.
- **Original Pine strategy unchanged**: `src/strategy.mjs` remains a strict 1:1 port of the original Pine Script.
