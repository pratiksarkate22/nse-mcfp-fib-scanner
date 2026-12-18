import { loadInstrumentsCatalog } from "./instruments.mjs";

const NSE_CM_MCP_URL = "https://mcp.nseindia.in/cmmkt/mcp";
const REIT_FALLBACK_SYMBOLS = ["BAGMANE", "BIRET", "EMBASSY"];

async function callNseMcpTool(name, args = {}) {
  const res = await fetch(NSE_CM_MCP_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  if (!res.ok) {
    throw new Error(`NSE MCP HTTP ${res.status}`);
  }
  const json = await res.json();
  if (json.error) {
    throw new Error(json.error.message || "NSE MCP RPC error");
  }
  const text = json?.result?.content?.[0]?.text;
  if (!text) throw new Error(`Empty response from NSE MCP tool ${name}`);
  return JSON.parse(text);
}

/**
 * Parse IST timestamp "YYYY-MM-DD HH:MM:SS" -> { dateKey, hhmm, bucketIso, bucketHHMM }
 */
export function parseNseTimestampToBucket(ts) {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(String(ts || "").trim());
  if (!m) return null;
  const dateKey = m[1];
  const h = Number(m[2]);
  const min = Number(m[3]);
  const hhmm = h * 100 + min;
  const bMin = Math.floor(min / 5) * 5;
  const bucketHHMM = h * 100 + bMin;
  const bucketIso = `${dateKey}T${String(h).padStart(2, "0")}:${String(bMin).padStart(2, "0")}:00+05:30`;
  return { dateKey, hhmm, bucketHHMM, bucketIso };
}

export async function fetchNseMcpStatus() {
  return callNseMcpTool("cm_get_allstocks_status", {});
}

/**
 * Fetch all 500 Nifty 500 live snapshots from official NSE CM Market MCP.
 * Uses 25 parallel first-letter prefix calls + 3 REIT quote calls (~1.8s total, no auth).
 */
export async function fetchNifty500FromNseMcp(catalog = loadInstrumentsCatalog()) {
  const t0 = Date.now();
  const niftySet = new Set(catalog.instruments.map((i) => i.symbol));
  const prefixes = [...new Set(catalog.instruments.map((i) => i.symbol[0]))].sort();

  const [prefixResults, reitResults] = await Promise.all([
    Promise.all(
      prefixes.map((p) =>
        callNseMcpTool("cm_get_equity_stocks", { limit: 500, symbolFilter: p })
      )
    ),
    Promise.all(
      REIT_FALLBACK_SYMBOLS.map((sym) =>
        callNseMcpTool("cm_get_stock_quote", { symbol: sym }).catch(() => null)
      )
    ),
  ]);

  const matched = new Map();
  let updatedAt = null;

  for (const batch of prefixResults) {
    if (!updatedAt && batch.updatedAt) updatedAt = batch.updatedAt;
    for (const stock of batch.stocks || []) {
      if (niftySet.has(stock.symbol)) {
        matched.set(stock.symbol, stock);
      }
    }
  }

  for (const r of reitResults) {
    const stock = r?.stock;
    if (stock && niftySet.has(stock.symbol) && !matched.has(stock.symbol)) {
      matched.set(stock.symbol, stock);
    }
  }

  return {
    updatedAt,
    elapsedMs: Date.now() - t0,
    matchedCount: matched.size,
    stocks: matched,
  };
}

/**
 * Stateful poller that polls NSE MCP every 60s, updates quotes for all 500 stocks,
 * and aggregates 1-minute snapshots into 5-minute OHLC candles during market hours (09:15-15:29 IST).
 */
export class NseMcpPoller {
  constructor({ db, catalog, onUpdate }) {
    this.db = db;
    this.catalog = catalog;
    this.onUpdate = onUpdate;
    this.timer = null;
    this.running = false;
    this.inFlight = false;
    this.intervalMs = 60_000;
    this.lastPollAt = null;
    this.lastUpdatedAt = null;
    this.lastMatchedCount = 0;
    this.lastElapsedMs = 0;
    this.lastError = null;
    this.lastCandlesBuilt = 0;
    this.lastBarSource = new Map(); // symbol -> { bucketIso, open, high, low, close, prevTotalVol }
  }

  getStatus() {
    return {
      running: this.running,
      inFlight: this.inFlight,
      intervalSec: Math.round(this.intervalMs / 1000),
      lastPollAt: this.lastPollAt,
      lastUpdatedAt: this.lastUpdatedAt,
      lastMatchedCount: this.lastMatchedCount,
      lastElapsedMs: this.lastElapsedMs,
      lastCandlesBuilt: this.lastCandlesBuilt,
      lastError: this.lastError,
      endpoint: NSE_CM_MCP_URL,
    };
  }

  start() {
    if (this.running) return this.getStatus();
    this.running = true;
    this.pollOnce().catch(() => {});
    this.timer = setInterval(() => {
      this.pollOnce().catch(() => {});
    }, this.intervalMs);
    return this.getStatus();
  }

  stop() {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    return this.getStatus();
  }

  async pollOnce() {
    if (this.inFlight) return { skipped: true, reason: "already_in_flight" };
    this.inFlight = true;
    this.lastError = null;

    try {
      const snap = await fetchNifty500FromNseMcp(this.catalog);
      this.lastPollAt = new Date().toISOString();
      this.lastElapsedMs = snap.elapsedMs;
      this.lastMatchedCount = snap.matchedCount;

      const isNewCrawl = snap.updatedAt && snap.updatedAt !== this.lastUpdatedAt;
      this.lastUpdatedAt = snap.updatedAt || this.lastPollAt;

      // 1. Update live quotes for all 500 stocks
      const quotesPayload = {};
      const candlesPayload = {};
      let tradeDateForLog = null;

      for (const [symbol, s] of snap.stocks.entries()) {
        quotesPayload[symbol] = {
          last_price: s.lastTradedPrice,
          ohlc: {
            open: s.openPrice,
            high: s.highPrice,
            low: s.lowPrice,
            close: s.preClosePrice,
          },
          volume: s.volume,
          timestamp: s.latestTimestamp || snap.updatedAt,
        };

        // 2. Aggregate into 5-minute OHLC bars when snapshot is within NSE intraday hours (09:15 - 15:29)
        const parsedTs = parseNseTimestampToBucket(s.latestTimestamp);
        if (!parsedTs) continue;
        if (parsedTs.hhmm < 915 || parsedTs.hhmm >= 1530) continue;

        tradeDateForLog = parsedTs.dateKey;
        const ltp = Number(s.lastTradedPrice);
        if (!Number.isFinite(ltp) || ltp <= 0) continue;

        const prevState = this.lastBarSource.get(symbol);
        const existingCandle = this.db.getCandle(symbol, parsedTs.bucketIso);

        // Preserve exact Kite historical candles if already stored; allow merging into existing nse-mcp candles
        if (existingCandle && existingCandle.source === "kite") {
          continue;
        }

        let bar;
        if (parsedTs.bucketHHMM === 915) {
          // For 09:15-09:20 opening bar, Day Open/High/Low matches the 5m bar's exact range
          bar = {
            date: parsedTs.bucketIso,
            open: Number(s.openPrice) || ltp,
            high: Math.max(Number(s.highPrice) || ltp, ltp),
            low: Math.min(Number(s.lowPrice) || ltp, ltp),
            close: ltp,
            volume: Number(s.volume) || 0,
          };
        } else if (prevState && prevState.bucketIso === parsedTs.bucketIso) {
          const deltaVol = Math.max(0, (Number(s.volume) || 0) - (prevState.startTotalVol || 0));
          bar = {
            date: parsedTs.bucketIso,
            open: prevState.open,
            high: Math.max(prevState.high, ltp),
            low: Math.min(prevState.low, ltp),
            close: ltp,
            volume: deltaVol,
          };
        } else if (existingCandle && existingCandle.source === "nse-mcp") {
          bar = {
            date: parsedTs.bucketIso,
            open: existingCandle.open,
            high: Math.max(existingCandle.high, ltp),
            low: Math.min(existingCandle.low, ltp),
            close: ltp,
            volume: existingCandle.volume,
          };
        } else {
          const startVol = prevState ? prevState.lastTotalVol : Number(s.volume) || 0;
          bar = {
            date: parsedTs.bucketIso,
            open: ltp,
            high: ltp,
            low: ltp,
            close: ltp,
            volume: Math.max(0, (Number(s.volume) || 0) - startVol),
          };
          this.lastBarSource.set(symbol, {
            ...bar,
            bucketIso: parsedTs.bucketIso,
            startTotalVol: startVol,
            lastTotalVol: Number(s.volume) || 0,
          });
          candlesPayload[symbol] = [bar];
          continue;
        }

        this.lastBarSource.set(symbol, {
          ...bar,
          bucketIso: parsedTs.bucketIso,
          startTotalVol:
            prevState && prevState.bucketIso === parsedTs.bucketIso
              ? prevState.startTotalVol
              : prevState?.lastTotalVol || Number(s.volume) || 0,
          lastTotalVol: Number(s.volume) || 0,
        });
        candlesPayload[symbol] = [bar];
      }

      const quotesUpdated = this.db.upsertQuotes(quotesPayload);
      let candlesUpserted = 0;
      const candleSyms = Object.keys(candlesPayload);
      if (candleSyms.length > 0) {
        const res = this.db.upsertCandles(candlesPayload, { source: "nse-mcp" });
        candlesUpserted = res.candlesUpserted;
        if (tradeDateForLog) {
          this.db.logScanRun(
            tradeDateForLog,
            "nse-mcp-live",
            candleSyms.length,
            `NSE MCP 1m poll (${snap.elapsedMs}ms)`
          );
        }
      } else if (isNewCrawl) {
        const todayIST = new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
        this.db.logScanRun(
          todayIST,
          "nse-mcp-quotes",
          quotesUpdated,
          `NSE MCP live quotes (${snap.elapsedMs}ms, outside intraday candle window or closed)`
        );
      }

      this.lastCandlesBuilt = candlesUpserted;
      if (this.onUpdate) {
        this.onUpdate({
          type: "nse-mcp",
          quotesUpdated,
          candlesUpserted,
          elapsedMs: snap.elapsedMs,
          updatedAt: this.lastUpdatedAt,
        });
      }

      return {
        ok: true,
        quotesUpdated,
        candlesUpserted,
        matchedCount: snap.matchedCount,
        elapsedMs: snap.elapsedMs,
        updatedAt: this.lastUpdatedAt,
      };
    } catch (err) {
      this.lastError = err.message || String(err);
      throw err;
    } finally {
      this.inFlight = false;
    }
  }
}
