import { loadInstrumentsCatalog } from "./instruments.mjs";

const YAHOO_CHART_BASE = "https://query1.finance.yahoo.com/v8/finance/chart";

function formatISTBar(epochSec) {
  const ist = new Date(epochSec * 1000 + 330 * 60 * 1000);
  const yyyy = ist.getUTCFullYear();
  const mm = String(ist.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(ist.getUTCDate()).padStart(2, "0");
  const hh = ist.getUTCHours();
  const min = ist.getUTCMinutes();
  const hhmm = hh * 100 + min;
  if (hhmm < 915 || hhmm >= 1530) return null;
  // Snap to 5m boundary in case of slight drift
  const bMin = Math.floor(min / 5) * 5;
  return `${yyyy}-${mm}-${dd}T${String(hh).padStart(2, "0")}:${String(bMin).padStart(2, "0")}:00+05:30`;
}

async function fetchYahoo5m(symbol, range = "5d", suffix = ".NS") {
  const ticker = `${symbol}${suffix}`;
  const url = `${YAHOO_CHART_BASE}/${encodeURIComponent(ticker)}?interval=5m&range=${encodeURIComponent(range)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        Accept: "application/json",
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const json = await res.json();
    const result = json?.chart?.result?.[0];
    if (!result || !Array.isArray(result.timestamp)) {
      throw new Error(json?.chart?.error?.description || "No chart data");
    }
    const ts = result.timestamp;
    const q = result.indicators?.quote?.[0] || {};
    const byBucket = new Map();
    for (let i = 0; i < ts.length; i++) {
      const date = formatISTBar(ts[i]);
      if (!date) continue;
      const open = q.open?.[i];
      const high = q.high?.[i];
      const low = q.low?.[i];
      const close = q.close?.[i];
      if (
        !Number.isFinite(open) ||
        !Number.isFinite(high) ||
        !Number.isFinite(low) ||
        !Number.isFinite(close)
      ) {
        continue;
      }
      const vol = Number.isFinite(q.volume?.[i]) ? Math.round(q.volume[i]) : 0;
      const existing = byBucket.get(date);
      if (!existing) {
        byBucket.set(date, {
          date,
          open: Number(open.toFixed(4)),
          high: Number(high.toFixed(4)),
          low: Number(low.toFixed(4)),
          close: Number(close.toFixed(4)),
          volume: vol,
        });
      } else {
        // Merge partial live pseudo-ticks (e.g. 09:42 v=0) into the 09:40 5m bucket without wiping OHLCV
        existing.high = Number(Math.max(existing.high, high).toFixed(4));
        existing.low = Number(Math.min(existing.low, low).toFixed(4));
        existing.close = Number(close.toFixed(4));
        existing.volume += vol;
      }
    }
    return Array.from(byBucket.values()).sort((a, b) => a.date.localeCompare(b.date));
  } finally {
    clearTimeout(timer);
  }
}

export class HistorySyncManager {
  constructor({ db, catalog, onProgress, onComplete }) {
    this.db = db;
    this.catalog = catalog;
    this.onProgress = onProgress;
    this.onComplete = onComplete;
    this.state = {
      running: false,
      range: "5d",
      total: 0,
      completed: 0,
      succeeded: 0,
      failed: 0,
      failedSymbols: [],
      elapsedMs: 0,
      lastFinishedAt: null,
      lastError: null,
    };
  }

  getStatus() {
    return { ...this.state, failedSymbols: this.state.failedSymbols.slice(0, 20) };
  }

  async syncAll({ range = "5d", concurrency = 16, skipExisting = true, excludeToday = true } = {}) {
    if (this.state.running) {
      return { skipped: true, reason: "already_running", status: this.getStatus() };
    }
    const validRange = ["1d", "5d", "1mo"].includes(range) ? range : "5d";
    const todayIST = new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
    const instruments = this.catalog.instruments;
    const t0 = Date.now();

    this.state = {
      running: true,
      range: validRange,
      total: instruments.length,
      completed: 0,
      succeeded: 0,
      failed: 0,
      failedSymbols: [],
      elapsedMs: 0,
      lastFinishedAt: null,
      lastError: null,
    };

    const queue = [...instruments];
    let pendingCommit = {};
    let pendingCount = 0;

    const flush = () => {
      if (pendingCount === 0) return;
      const stats = this.db.upsertCandles(pendingCommit, { skipExisting, source: "yahoo" });
      pendingCommit = {};
      pendingCount = 0;
      if (this.onProgress) {
        this.onProgress({ ...this.getStatus(), tradeDates: stats.tradeDates });
      }
    };

    const worker = async () => {
      while (queue.length > 0) {
        const inst = queue.shift();
        if (!inst) break;
        try {
          let bars = await fetchYahoo5m(inst.symbol, validRange, ".NS");
          if (bars.length === 0) {
            bars = await fetchYahoo5m(inst.symbol, validRange, ".BO").catch(() => []);
          }
          if (excludeToday) {
            bars = bars.filter((b) => !b.date.startsWith(todayIST));
          }
          if (bars.length > 0) {
            pendingCommit[inst.symbol] = bars;
            pendingCount++;
            this.state.succeeded++;
          } else {
            this.state.failed++;
            this.state.failedSymbols.push(inst.symbol);
          }
        } catch (err) {
          this.state.failed++;
          this.state.failedSymbols.push(inst.symbol);
        } finally {
          this.state.completed++;
          if (pendingCount >= 40) flush();
        }
      }
    };

    try {
      await Promise.all(Array.from({ length: concurrency }, () => worker()));
      flush();
      const todayIST = new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
      this.db.logScanRun(
        todayIST,
        `yahoo-5m-${validRange}`,
        this.state.succeeded,
        `Synced ${this.state.succeeded}/${this.state.total} stocks (${validRange})`
      );
      this.state.elapsedMs = Date.now() - t0;
      this.state.lastFinishedAt = new Date().toISOString();
      if (this.onComplete) this.onComplete(this.getStatus());
      return { ok: true, status: this.getStatus() };
    } catch (err) {
      this.state.lastError = err.message || String(err);
      throw err;
    } finally {
      this.state.running = false;
    }
  }
}
