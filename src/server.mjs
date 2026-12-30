import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ScannerDB } from "./db.mjs";
import { loadInstrumentsCatalog, buildInstrumentsCatalog } from "./instruments.mjs";
import { evaluateSymbolStrategy, updateOpenTradeMark, PHASE_LABELS } from "./strategy.mjs";
import {
  VARIATIONS,
  getVariation,
  getEffectiveConfig,
  computeNiftyBreadthByTime,
  evaluateVariationStrategy,
} from "./variations.mjs";
import { evaluateShortSymbolStrategy, updateOpenShortTradeMark } from "./shortStrategy.mjs";
import { evaluateShortVariationStrategy } from "./shortVariations.mjs";
import {
  checkKiteSession,
  launchKiteLogin,
  KiteCliStreamer,
  KiteHistorySyncManager,
} from "./kiteCli.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, "..", "public");
const PORT = Number(String(process.env.PORT || 3456).trim()) || 3456;
const HOST = String(process.env.HOST || "127.0.0.1").trim() || "127.0.0.1";

const db = new ScannerDB();
let catalog = loadInstrumentsCatalog();
const sseClients = new Set();
const seenAlertKeys = new Set();
const stateCache = new Map();

function invalidateStateCache(onlyDate = null) {
  if (!onlyDate) {
    stateCache.clear();
    return;
  }
  const prefix = `${onlyDate}:`;
  for (const key of stateCache.keys()) {
    if (key.startsWith(prefix) || key.startsWith("all:")) {
      stateCache.delete(key);
    }
  }
}

function buildDayPreload(tradeDate) {
  const candlesBySymbol = db.getCandlesForDate(tradeDate);
  const quotesMap = db.getQuotesMap();
  const availableDates = db.getAvailableDates();
  const nifty50Syms = new Set(catalog.instruments.filter((i) => i.isNifty50).map((i) => i.symbol));
  const niftyBreadthByTime = computeNiftyBreadthByTime(candlesBySymbol, nifty50Syms);
  return { candlesBySymbol, quotesMap, availableDates, niftyBreadthByTime };
}

const ALERT_EVENT_TYPES = ["ENTRY_LONG", "TRAIL_UP", "ENTRY_SHORT", "TRAIL_DOWN", "EXIT"];

function seedSeenAlerts() {
  const today = getISTToday();
  const preload = buildDayPreload(today);
  for (const v of VARIATIONS) {
    const st = evaluateState(today, "nifty500", v.id, preload);
    for (const ev of [...(st.events || []), ...(st.shortEvents || [])]) {
      if (ALERT_EVENT_TYPES.includes(ev.type)) {
        seenAlertKeys.add(`${today}:${v.id}:${ev.side || "LONG"}:${ev.symbol}:${ev.type}:${ev.date}`);
      }
    }
  }
}

function checkAndBroadcastAlerts(tradeDate) {
  const preload = buildDayPreload(tradeDate);
  for (const v of VARIATIONS) {
    const st = evaluateState(tradeDate, "nifty500", v.id, preload);
    for (const ev of [...(st.events || []), ...(st.shortEvents || [])]) {
      if (!ALERT_EVENT_TYPES.includes(ev.type)) continue;
      const side = ev.side || (ev.type.includes("SHORT") || ev.type === "TRAIL_DOWN" ? "SHORT" : "LONG");
      const key = `${tradeDate}:${v.id}:${side}:${ev.symbol}:${ev.type}:${ev.date}`;
      if (seenAlertKeys.has(key)) continue;
      seenAlertKeys.add(key);
      broadcastEvent("alert", {
        tradeDate,
        variationId: v.id,
        variationName: v.name,
        side,
        symbol: ev.symbol,
        type: ev.type,
        date: ev.date,
        detail: ev.detail,
      });
    }
  }
}

let kiteSession = {
  installed: false,
  binary: "kite",
  version: null,
  loggedIn: false,
  hasToken: false,
  userId: null,
  configPath: null,
  needsLogin: false,
  error: "Checking Kite CLI session...",
  checkedAt: null,
};

const kiteStreamer = new KiteCliStreamer({
  db,
  catalog,
  onUpdate: (info) => {
    const today = info.tradeDate || getISTToday();
    invalidateStateCache(today);
    if (info.candlesUpserted > 0) {
      checkAndBroadcastAlerts(today);
    }
    broadcastEvent("update", { ...info, time: new Date().toISOString() });
  },
  onSessionChange: (st) => {
    if (st.needsLogin) {
      kiteSession = { ...kiteSession, loggedIn: false, needsLogin: true, error: st.lastError };
    } else if (!st.running && st.lastError) {
      refreshKiteSession({ live: true, autoStart: false }).catch(() => {});
    }
    broadcastEvent("kite_status", { session: kiteSession, streamer: st });
  },
});

const historySync = new KiteHistorySyncManager({
  db,
  catalog,
  onProgress: (status) => {
    invalidateStateCache();
    broadcastEvent("history_progress", status);
  },
  onComplete: (status) => {
    invalidateStateCache();
    if (status.needsLogin) {
      kiteSession = { ...kiteSession, loggedIn: false, needsLogin: true, error: status.lastError };
    }
    seedSeenAlerts();
    broadcastEvent("update", { type: "history_sync", status, time: new Date().toISOString() });
    broadcastEvent("kite_status", { session: kiteSession, streamer: kiteStreamer.getStatus() });
  },
});

seedSeenAlerts();

async function refreshKiteSession({ live = true, autoStart = false } = {}) {
  kiteSession = await checkKiteSession({ live });
  broadcastEvent("kite_status", { session: kiteSession, streamer: kiteStreamer.getStatus() });
  if (kiteSession.loggedIn && autoStart && !kiteStreamer.getStatus().running) {
    await kiteStreamer.start();
    broadcastEvent("kite_status", { session: kiteSession, streamer: kiteStreamer.getStatus() });
  }
  return kiteSession;
}

const AUTO_LIVE = process.env.AUTO_KITE === "1" || process.env.AUTO_NSE_MCP === "1" || process.argv.includes("--live");

function getISTToday() {
  const ist = new Date(Date.now() + 330 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

function isMarketOpenIST() {
  const ist = new Date(Date.now() + 330 * 60 * 1000);
  const day = ist.getUTCDay(); // 0=Sun, 6=Sat
  if (day === 0 || day === 6) return false;
  const hhmm = ist.getUTCHours() * 100 + ist.getUTCMinutes();
  return hhmm >= 915 && hhmm < 1530;
}

function hasTodayLiveCandles(todayIST) {
  const row = db.db
    .prepare("SELECT 1 AS ok FROM candles WHERE trade_date = ? AND source IN ('nse-mcp', 'kite') LIMIT 1")
    .get(todayIST);
  return Boolean(row);
}

function hasMissingTodayOpenBars(todayIST) {
  const ist = new Date(Date.now() + 330 * 60 * 1000);
  const day = ist.getUTCDay();
  if (day === 0 || day === 6) return false;
  const hhmm = ist.getUTCHours() * 100 + ist.getUTCMinutes();
  if (hhmm < 920) return false;
  const openBarIso = `${todayIST}T09:15:00+05:30`;
  const row = db.db
    .prepare("SELECT COUNT(*) AS cnt FROM candles WHERE trade_date = ? AND bar_time = ?")
    .get(todayIST, openBarIso);
  return (row?.cnt || 0) < 250;
}

function getKitePayload() {
  return {
    session: kiteSession,
    streamer: kiteStreamer.getStatus(),
    historySync: historySync.getStatus(),
  };
}

let todayBackfillAttemptedDate = null;
function maybeBackfillTodayIntraday(force = false) {
  if (!kiteSession.loggedIn) return;
  if (process.env.NO_AUTO_BOOTSTRAP === "1") return;
  const todayIST = getISTToday();
  if (!force && todayBackfillAttemptedDate === todayIST) return;
  if (!hasMissingTodayOpenBars(todayIST)) return;
  if (historySync.getStatus().running) return;
  todayBackfillAttemptedDate = todayIST;
  console.log(
    `Missing 09:15+ intraday 5m bars for ${todayIST} — backfilling via Kite CLI historical (preserving existing Kite bars)...`,
  );
  historySync
    .syncAll({ range: "1d", skipExisting: true })
    .then((res) => {
      console.log(
        `Today (${todayIST}) Kite backfill done: ${res.status?.succeeded || 0}/${res.status?.total || 500} stocks in ${res.status?.elapsedMs || 0}ms`,
      );
    })
    .catch((err) => {
      console.error("Today Kite backfill failed:", err?.message || err);
    });
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 25 * 1024 * 1024) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function broadcastEvent(eventName, payload) {
  const msg = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(msg);
    } catch {
      sseClients.delete(client);
    }
  }
}

function evaluateState(tradeDate, universe = "nifty500", variationId = "original", preloaded = null) {
  const variation = getVariation(variationId);
  const cacheKey = `${tradeDate}:${universe}:${variation.id}`;
  const cached = stateCache.get(cacheKey);
  if (cached) {
    return {
      ...cached,
      kite: getKitePayload(),
      historySync: historySync.getStatus(),
    };
  }
  const config = db.getConfig();
  const effectiveConfig = getEffectiveConfig(config, variation.id);
  const candlesBySymbol = preloaded?.candlesBySymbol || db.getCandlesForDate(tradeDate);
  const quotesMap = preloaded?.quotesMap || db.getQuotesMap();
  const isLiveDay = tradeDate === getISTToday();
  const niftyBreadthByTime =
    variation.id === "original"
      ? null
      : preloaded?.niftyBreadthByTime ||
        computeNiftyBreadthByTime(
          candlesBySymbol,
          new Set(catalog.instruments.filter((i) => i.isNifty50).map((i) => i.symbol)),
        );

  const instruments =
    universe === "nifty50"
      ? catalog.instruments.filter((i) => i.isNifty50)
      : catalog.instruments;

  const instrumentMap = new Map(catalog.instruments.map((i) => [i.symbol, i]));

  const phaseCounts = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const shortPhaseCounts = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const symbols = [];
  const shortSymbols = [];
  const allTrades = [];
  const allShortTrades = [];
  const recentEvents = [];
  const recentShortEvents = [];
  let scannedCount = 0;

  for (const inst of instruments) {
    const bars = candlesBySymbol.get(inst.symbol) || [];
    const quote = isLiveDay ? quotesMap.get(inst.symbol) || null : null;
    const ltp = quote?.last_price ?? (bars.length ? bars[bars.length - 1].close : null);

    if (bars.length === 0) {
      phaseCounts[0]++;
      shortPhaseCounts[0]++;
      const emptyRow = {
        symbol: inst.symbol,
        kiteId: inst.kiteId,
        companyName: inst.companyName,
        industry: inst.industry,
        isNifty50: inst.isNifty50,
        tickSize: inst.tickSize,
        candleCount: 0,
        phase: 0,
        phaseLabel: PHASE_LABELS[0],
        ltp,
        dayOpen: quote?.day_open ?? null,
        dayHigh: quote?.day_high ?? null,
        dayLow: quote?.day_low ?? null,
        volume: quote?.volume ?? null,
        p1: null,
        p2: null,
        zoneStart: null,
        zoneEnd: null,
        zoneHit: false,
        inTrade: false,
        traded: false,
        distToZonePct: null,
      };
      symbols.push(emptyRow);
      shortSymbols.push({ ...emptyRow });
      continue;
    }

    scannedCount++;
    const res =
      variation.id === "original"
        ? evaluateSymbolStrategy(inst.symbol, bars, {
            config,
            tickSize: inst.tickSize,
          })
        : evaluateVariationStrategy(inst.symbol, bars, {
            variationId: variation.id,
            config,
            tickSize: inst.tickSize,
            niftyBreadthByTime,
          });

    const shortRes =
      variation.id === "original"
        ? evaluateShortSymbolStrategy(inst.symbol, bars, {
            config,
            tickSize: inst.tickSize,
          })
        : evaluateShortVariationStrategy(inst.symbol, bars, {
            variationId: variation.id,
            config,
            tickSize: inst.tickSize,
            niftyBreadthByTime,
          });

    // Apply live quote LTP to open trades if present
    if (res.activeTrade && ltp !== null) {
      updateOpenTradeMark(res.activeTrade, ltp, effectiveConfig);
    }
    if (shortRes.activeTrade && ltp !== null) {
      updateOpenShortTradeMark(shortRes.activeTrade, ltp, effectiveConfig);
    }

    phaseCounts[res.phase] = (phaseCounts[res.phase] || 0) + 1;
    shortPhaseCounts[shortRes.phase] = (shortPhaseCounts[shortRes.phase] || 0) + 1;

    let distToZonePct = null;
    if (res.phase === 4 && res.zoneStart && ltp) {
      distToZonePct = Number((((ltp - res.zoneStart) / ltp) * 100).toFixed(2));
    }

    symbols.push({
      symbol: inst.symbol,
      kiteId: inst.kiteId,
      companyName: inst.companyName,
      industry: inst.industry,
      isNifty50: inst.isNifty50,
      tickSize: inst.tickSize,
      candleCount: res.candleCount,
      lastBarTime: res.lastBar?.date || null,
      phase: res.phase,
      phaseLabel: res.phaseLabel,
      momHigh: res.momHigh,
      momLow: res.momLow,
      momBars: res.momBars,
      consBars: res.consBars,
      p1: res.p1,
      p2: res.p2,
      zoneStart: res.zoneStart !== null ? Number(res.zoneStart.toFixed(2)) : null,
      zoneEnd: res.zoneEnd !== null ? Number(res.zoneEnd.toFixed(2)) : null,
      zoneHit: res.zoneHit,
      inTrade: res.inTrade,
      traded: res.traded,
      ltp,
      distToZonePct,
      activeTrade: res.activeTrade,
    });

    shortSymbols.push({
      symbol: inst.symbol,
      kiteId: inst.kiteId,
      companyName: inst.companyName,
      industry: inst.industry,
      isNifty50: inst.isNifty50,
      tickSize: inst.tickSize,
      candleCount: shortRes.candleCount,
      lastBarTime: shortRes.lastBar?.date || null,
      phase: shortRes.phase,
      phaseLabel: shortRes.phaseLabel,
      momHigh: shortRes.momHigh,
      momLow: shortRes.momLow,
      momBars: shortRes.momBars,
      consBars: shortRes.consBars,
      p1: shortRes.p1,
      p2: shortRes.p2,
      zoneStart: shortRes.zoneStart !== null ? Number(shortRes.zoneStart.toFixed(2)) : null,
      zoneEnd: shortRes.zoneEnd !== null ? Number(shortRes.zoneEnd.toFixed(2)) : null,
      zoneHit: shortRes.zoneHit,
      inTrade: shortRes.inTrade,
      traded: shortRes.traded,
      ltp,
      activeTrade: shortRes.activeTrade,
    });

    for (const t of res.trades) {
      allTrades.push({
        ...t,
        side: "LONG",
        tradeDate,
        companyName: inst.companyName,
        industry: inst.industry,
        tickSize: inst.tickSize,
      });
    }
    for (const t of shortRes.trades) {
      allShortTrades.push({
        ...t,
        side: "SHORT",
        tradeDate,
        companyName: inst.companyName,
        industry: inst.industry,
        tickSize: inst.tickSize,
      });
    }

    for (const ev of res.events) {
      if (["ENTRY_LONG", "TRAIL_UP", "EXIT", "ZONE_HIT", "BREAKOUT"].includes(ev.type)) {
        recentEvents.push({
          tradeDate,
          side: "LONG",
          symbol: inst.symbol,
          ...ev,
        });
      }
    }
    for (const ev of shortRes.events) {
      if (["ENTRY_SHORT", "TRAIL_DOWN", "EXIT", "ZONE_HIT", "BREAKOUT"].includes(ev.type)) {
        recentShortEvents.push({
          tradeDate,
          side: "SHORT",
          symbol: inst.symbol,
          ...ev,
        });
      }
    }
  }

  // Also include any custom symbols ingested outside Nifty 500
  for (const [sym, bars] of candlesBySymbol.entries()) {
    if (instrumentMap.has(sym) || universe === "nifty50") continue;
    scannedCount++;
    const quote = isLiveDay ? quotesMap.get(sym) || null : null;
    const ltp = quote?.last_price ?? bars[bars.length - 1]?.close ?? null;
    const res =
      variation.id === "original"
        ? evaluateSymbolStrategy(sym, bars, { config, tickSize: 0.05 })
        : evaluateVariationStrategy(sym, bars, {
            variationId: variation.id,
            config,
            tickSize: 0.05,
            niftyBreadthByTime,
          });
    if (res.activeTrade && ltp !== null) {
      updateOpenTradeMark(res.activeTrade, ltp, effectiveConfig);
    }
    phaseCounts[res.phase] = (phaseCounts[res.phase] || 0) + 1;
    symbols.push({
      symbol: sym,
      kiteId: `NSE:${sym}`,
      companyName: sym,
      industry: "Custom",
      isNifty50: false,
      tickSize: 0.05,
      candleCount: res.candleCount,
      lastBarTime: res.lastBar?.date || null,
      phase: res.phase,
      phaseLabel: res.phaseLabel,
      p1: res.p1,
      p2: res.p2,
      zoneStart: res.zoneStart !== null ? Number(res.zoneStart.toFixed(2)) : null,
      zoneEnd: res.zoneEnd !== null ? Number(res.zoneEnd.toFixed(2)) : null,
      zoneHit: res.zoneHit,
      inTrade: res.inTrade,
      traded: res.traded,
      ltp,
      activeTrade: res.activeTrade,
    });
    for (const t of res.trades) allTrades.push({ ...t, tradeDate });
    for (const ev of res.events) {
      if (["ENTRY_LONG", "TRAIL_UP", "EXIT", "ZONE_HIT", "BREAKOUT"].includes(ev.type)) {
        recentEvents.push({ tradeDate, symbol: sym, ...ev });
      }
    }
  }

  allTrades.sort((a, b) => {
    if (a.status !== b.status) return a.status === "OPEN" ? -1 : 1;
    return String(b.entryTime).localeCompare(String(a.entryTime));
  });
  allShortTrades.sort((a, b) => {
    if (a.status !== b.status) return a.status === "OPEN" ? -1 : 1;
    return String(b.entryTime).localeCompare(String(a.entryTime));
  });

  recentEvents.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  recentShortEvents.sort((a, b) => String(b.date).localeCompare(String(a.date)));

  const openTrades = allTrades.filter((t) => t.status === "OPEN");
  const closedTrades = allTrades.filter((t) => t.status === "CLOSED");
  const netPnl = allTrades.reduce((acc, t) => acc + (t.netPnl || 0), 0);
  const realizedPnl = closedTrades.reduce((acc, t) => acc + (t.netPnl || 0), 0);
  const unrealizedPnl = openTrades.reduce((acc, t) => acc + (t.netPnl || 0), 0);
  const winners = closedTrades.filter((t) => t.netPnl > 0).length;

  const sOpen = allShortTrades.filter((t) => t.status === "OPEN");
  const sClosed = allShortTrades.filter((t) => t.status === "CLOSED");
  const sNet = allShortTrades.reduce((acc, t) => acc + (t.netPnl || 0), 0);
  const sReal = sClosed.reduce((acc, t) => acc + (t.netPnl || 0), 0);
  const sUnrl = sOpen.reduce((acc, t) => acc + (t.netPnl || 0), 0);
  const sWins = sClosed.filter((t) => t.netPnl > 0).length;

  const latestScan = db.getLatestScanRun(tradeDate);
  const availableDates = db.getAvailableDates();

  const result = {
    tradeDate,
    universe,
    variation,
    variations: VARIATIONS,
    config,
    effectiveConfig,
    availableDates,
    latestScan,
    kite: getKitePayload(),
    historySync: historySync.getStatus(),
    summary: {
      totalUniverse: instruments.length,
      scannedCount,
      phaseCounts,
      totalLongTrades: allTrades.length,
      openTradesCount: openTrades.length,
      closedTradesCount: closedTrades.length,
      winnersCount: winners,
      netPnl: Number(netPnl.toFixed(2)),
      realizedPnl: Number(realizedPnl.toFixed(2)),
      unrealizedPnl: Number(unrealizedPnl.toFixed(2)),
    },
    shortSummary: {
      totalUniverse: instruments.length,
      scannedCount,
      phaseCounts: shortPhaseCounts,
      totalShortTrades: allShortTrades.length,
      openTradesCount: sOpen.length,
      closedTradesCount: sClosed.length,
      winnersCount: sWins,
      netPnl: Number(sNet.toFixed(2)),
      realizedPnl: Number(sReal.toFixed(2)),
      unrealizedPnl: Number(sUnrl.toFixed(2)),
    },
    trades: allTrades,
    shortTrades: allShortTrades,
    events: recentEvents.slice(0, 100),
    shortEvents: recentShortEvents.slice(0, 100),
    symbols,
    shortSymbols,
  };
  stateCache.set(cacheKey, result);
  return result;
}

function evaluateAllDatesState(universe = "nifty500", variationId = "original") {
  const variation = getVariation(variationId);
  const cacheKey = `all:${universe}:${variation.id}`;
  const cached = stateCache.get(cacheKey);
  if (cached) {
    return {
      ...cached,
      kite: getKitePayload(),
      historySync: historySync.getStatus(),
    };
  }
  const availableDates = db.getAvailableDates();
  const latestDate = availableDates[0] || getISTToday();
  const base = evaluateState(latestDate, universe, variation.id);

  const allTrades = [];
  const allShortTrades = [];
  const allEvents = [];
  const allShortEvents = [];
  for (const d of availableDates) {
    const dayState = d === latestDate ? base : evaluateState(d, universe, variation.id);
    allTrades.push(...dayState.trades);
    allShortTrades.push(...(dayState.shortTrades || []));
    allEvents.push(...dayState.events);
    allShortEvents.push(...(dayState.shortEvents || []));
  }

  allTrades.sort((a, b) => {
    if (a.status !== b.status) return a.status === "OPEN" ? -1 : 1;
    return String(b.entryTime).localeCompare(String(a.entryTime));
  });
  allShortTrades.sort((a, b) => {
    if (a.status !== b.status) return a.status === "OPEN" ? -1 : 1;
    return String(b.entryTime).localeCompare(String(a.entryTime));
  });
  allEvents.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  allShortEvents.sort((a, b) => String(b.date).localeCompare(String(a.date)));

  const openTrades = allTrades.filter((t) => t.status === "OPEN");
  const closedTrades = allTrades.filter((t) => t.status === "CLOSED");
  const netPnl = allTrades.reduce((acc, t) => acc + (t.netPnl || 0), 0);
  const realizedPnl = closedTrades.reduce((acc, t) => acc + (t.netPnl || 0), 0);
  const unrealizedPnl = openTrades.reduce((acc, t) => acc + (t.netPnl || 0), 0);
  const winners = closedTrades.filter((t) => t.netPnl > 0).length;

  const sOpen = allShortTrades.filter((t) => t.status === "OPEN");
  const sClosed = allShortTrades.filter((t) => t.status === "CLOSED");
  const sNet = allShortTrades.reduce((acc, t) => acc + (t.netPnl || 0), 0);
  const sReal = sClosed.reduce((acc, t) => acc + (t.netPnl || 0), 0);
  const sUnrl = sOpen.reduce((acc, t) => acc + (t.netPnl || 0), 0);
  const sWins = sClosed.filter((t) => t.netPnl > 0).length;

  const result = {
    ...base,
    tradeDate: "all",
    summary: {
      ...base.summary,
      daysCount: availableDates.length,
      totalLongTrades: allTrades.length,
      openTradesCount: openTrades.length,
      closedTradesCount: closedTrades.length,
      winnersCount: winners,
      netPnl: Number(netPnl.toFixed(2)),
      realizedPnl: Number(realizedPnl.toFixed(2)),
      unrealizedPnl: Number(unrealizedPnl.toFixed(2)),
    },
    shortSummary: {
      ...base.shortSummary,
      daysCount: availableDates.length,
      totalShortTrades: allShortTrades.length,
      openTradesCount: sOpen.length,
      closedTradesCount: sClosed.length,
      winnersCount: sWins,
      netPnl: Number(sNet.toFixed(2)),
      realizedPnl: Number(sReal.toFixed(2)),
      unrealizedPnl: Number(sUnrl.toFixed(2)),
    },
    trades: allTrades,
    shortTrades: allShortTrades,
    events: allEvents.slice(0, 150),
    shortEvents: allShortEvents.slice(0, 150),
  };
  stateCache.set(cacheKey, result);
  return result;
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    const pathname = url.pathname;

    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
      });
      return res.end();
    }

    // ── SSE Stream ──
    if (req.method === "GET" && pathname === "/api/stream") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
        "Access-Control-Allow-Origin": "*",
      });
      res.write(`event: connected\ndata: ${JSON.stringify({ time: new Date().toISOString() })}\n\n`);
      sseClients.add(res);
      req.on("close", () => sseClients.delete(res));
      return;
    }

    // ── Health ──
    if (req.method === "GET" && pathname === "/api/health") {
      const dates = db.getAvailableDates();
      return sendJson(res, 200, {
        ok: true,
        todayIST: getISTToday(),
        availableDates: dates,
        instrumentsCount: catalog.instruments.length,
        sseClients: sseClients.size,
        kite: getKitePayload(),
      });
    }

    // ── Kite CLI Session, Login Launcher & Live WebSocket Stream ──
    if (req.method === "GET" && pathname === "/api/kite/status") {
      return sendJson(res, 200, getKitePayload());
    }

    if (req.method === "POST" && pathname === "/api/kite/check") {
      const body = await readBody(req).catch(() => ({}));
      const session = await refreshKiteSession({ live: true, autoStart: Boolean(body.autoStart) });
      if (session.loggedIn && body.backfillToday) {
        maybeBackfillTodayIntraday();
      }
      return sendJson(res, 200, { ok: session.loggedIn, ...getKitePayload() });
    }

    if (req.method === "POST" && pathname === "/api/kite/login") {
      const result = launchKiteLogin();
      return sendJson(res, 200, { ...result, session: kiteSession });
    }

    if (req.method === "POST" && pathname === "/api/kite/start") {
      const session = await refreshKiteSession({ live: true, autoStart: false });
      if (!session.loggedIn) {
        return sendJson(res, 401, { ok: false, error: session.error || "Run `kite auth login` first", ...getKitePayload() });
      }
      const streamer = await kiteStreamer.start();
      maybeBackfillTodayIntraday();
      broadcastEvent("kite_status", { session: kiteSession, streamer });
      return sendJson(res, 200, { ok: true, ...getKitePayload() });
    }

    if (req.method === "POST" && pathname === "/api/kite/stop") {
      const streamer = kiteStreamer.stop();
      broadcastEvent("kite_status", { session: kiteSession, streamer });
      return sendJson(res, 200, { ok: true, ...getKitePayload() });
    }

    if (req.method === "POST" && pathname === "/api/kite/poll") {
      const session = await refreshKiteSession({ live: true, autoStart: false });
      if (!session.loggedIn) {
        return sendJson(res, 401, { ok: false, error: session.error || "Run `kite auth login` first", ...getKitePayload() });
      }
      const result = await kiteStreamer.snapshotOnce();
      return sendJson(res, 200, { ...result, ...getKitePayload() });
    }

    // ── Historic 5m Backfill (Strict Kite CLI, 1d / 5d / 1mo / 100d) ──
    if (req.method === "GET" && pathname === "/api/history/status") {
      return sendJson(res, 200, historySync.getStatus());
    }

    if (req.method === "POST" && pathname === "/api/history/stop") {
      return sendJson(res, 200, { ok: true, status: historySync.stop() });
    }

    if (req.method === "POST" && pathname === "/api/history/sync") {
      const body = await readBody(req);
      const range = ["1d", "5d", "1mo", "100d"].includes(body.range) ? body.range : "5d";
      const session = await refreshKiteSession({ live: true, autoStart: false });
      if (!session.loggedIn) {
        return sendJson(res, 401, {
          ok: false,
          needsLogin: true,
          error: session.error || "Not logged into Kite CLI — run `kite auth login` first",
          ...getKitePayload(),
        });
      }
      if (body.async) {
        if (!historySync.getStatus().running) {
          historySync.syncAll({ range, skipExisting: Boolean(body.skipExisting) }).catch(() => {});
        }
        return sendJson(res, 202, { ok: true, started: true, range, status: historySync.getStatus() });
      }
      const result = await historySync.syncAll({ range, skipExisting: Boolean(body.skipExisting) });
      return sendJson(res, 200, { ...result, range });
    }

    // ── Instruments ──
    if (req.method === "GET" && pathname === "/api/instruments") {
      return sendJson(res, 200, catalog);
    }

    if (req.method === "POST" && pathname === "/api/instruments/refresh") {
      catalog = buildInstrumentsCatalog();
      return sendJson(res, 200, { ok: true, summary: catalog.summary });
    }

    // ── Progressive Streaming State (NDJSON: sends latest date first, then streams history) ──
    if (req.method === "GET" && pathname === "/api/state/stream") {
      const universe = url.searchParams.get("universe") || "nifty500";
      const variationId = url.searchParams.get("variation") || "original";
      const variation = getVariation(variationId);
      const availableDates = db.getAvailableDates();

      res.writeHead(200, {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-cache, no-store",
        Connection: "keep-alive",
        "Access-Control-Allow-Origin": "*",
        "X-Accel-Buffering": "no",
      });

      let closed = false;
      req.on("close", () => {
        closed = true;
      });

      const writeChunk = (obj) => {
        if (closed || res.writableEnded) return;
        res.write(JSON.stringify(obj) + "\n");
      };

      // Fast path: if entire all-dates aggregate is already cached, emit immediately in 1 shot
      const cachedAll = stateCache.get(`all:${universe}:${variation.id}`);
      if (cachedAll) {
        writeChunk({
          type: "snapshot",
          state: {
            ...cachedAll,
            kite: getKitePayload(),
            historySync: historySync.getStatus(),
          },
          dayIndex: availableDates.length,
          totalDays: availableDates.length,
        });
        writeChunk({ type: "done", totalDays: availableDates.length, cached: true });
        return res.end();
      }

      if (availableDates.length === 0) {
        const empty = evaluateState(getISTToday(), universe, variation.id);
        writeChunk({ type: "snapshot", state: { ...empty, tradeDate: "all" }, dayIndex: 0, totalDays: 0 });
        writeChunk({ type: "done", totalDays: 0 });
        return res.end();
      }

      const allTrades = [];
      const allShortTrades = [];
      const allEvents = [];
      const allShortEvents = [];
      let baseState = null;

      for (let i = 0; i < availableDates.length; i++) {
        if (closed) break;
        const d = availableDates[i];
        const dayState = evaluateState(d, universe, variation.id);
        if (i === 0) {
          baseState = dayState;
          allTrades.push(...dayState.trades);
          allShortTrades.push(...(dayState.shortTrades || []));
          allEvents.push(...dayState.events);
          allShortEvents.push(...(dayState.shortEvents || []));
          writeChunk({
            type: "first",
            state: {
              ...dayState,
              tradeDate: "all",
              summary: { ...dayState.summary, daysCount: 1, totalDays: availableDates.length },
              shortSummary: { ...dayState.shortSummary, daysCount: 1, totalDays: availableDates.length },
            },
            dayIndex: 1,
            totalDays: availableDates.length,
            chunkDate: d,
          });
        } else {
          allTrades.push(...dayState.trades);
          allShortTrades.push(...(dayState.shortTrades || []));
          allEvents.push(...dayState.events);
          allShortEvents.push(...(dayState.shortEvents || []));
          writeChunk({
            type: "day",
            chunkDate: d,
            trades: dayState.trades,
            shortTrades: dayState.shortTrades || [],
            events: dayState.events,
            shortEvents: dayState.shortEvents || [],
            dayIndex: i + 1,
            totalDays: availableDates.length,
          });
        }
        // Yield to event loop so concurrent chart clicks (/api/symbol/...) run immediately
        await new Promise((resolve) => setImmediate(resolve));
      }

      if (!closed && baseState) {
        allTrades.sort((a, b) => {
          if (a.status !== b.status) return a.status === "OPEN" ? -1 : 1;
          return String(b.entryTime).localeCompare(String(a.entryTime));
        });
        allShortTrades.sort((a, b) => {
          if (a.status !== b.status) return a.status === "OPEN" ? -1 : 1;
          return String(b.entryTime).localeCompare(String(a.entryTime));
        });
        allEvents.sort((a, b) => String(b.date).localeCompare(String(a.date)));
        allShortEvents.sort((a, b) => String(b.date).localeCompare(String(a.date)));
        const openTrades = allTrades.filter((t) => t.status === "OPEN");
        const closedTrades = allTrades.filter((t) => t.status === "CLOSED");
        const netPnl = allTrades.reduce((acc, t) => acc + (t.netPnl || 0), 0);
        const realizedPnl = closedTrades.reduce((acc, t) => acc + (t.netPnl || 0), 0);
        const unrealizedPnl = openTrades.reduce((acc, t) => acc + (t.netPnl || 0), 0);
        const winners = closedTrades.filter((t) => t.netPnl > 0).length;

        const sOpen = allShortTrades.filter((t) => t.status === "OPEN");
        const sClosed = allShortTrades.filter((t) => t.status === "CLOSED");
        const sNet = allShortTrades.reduce((acc, t) => acc + (t.netPnl || 0), 0);
        const sReal = sClosed.reduce((acc, t) => acc + (t.netPnl || 0), 0);
        const sUnrl = sOpen.reduce((acc, t) => acc + (t.netPnl || 0), 0);
        const sWins = sClosed.filter((t) => t.netPnl > 0).length;

        stateCache.set(`all:${universe}:${variation.id}`, {
          ...baseState,
          tradeDate: "all",
          summary: {
            ...baseState.summary,
            daysCount: availableDates.length,
            totalLongTrades: allTrades.length,
            openTradesCount: openTrades.length,
            closedTradesCount: closedTrades.length,
            winnersCount: winners,
            netPnl: Number(netPnl.toFixed(2)),
            realizedPnl: Number(realizedPnl.toFixed(2)),
            unrealizedPnl: Number(unrealizedPnl.toFixed(2)),
          },
          shortSummary: {
            ...baseState.shortSummary,
            daysCount: availableDates.length,
            totalShortTrades: allShortTrades.length,
            openTradesCount: sOpen.length,
            closedTradesCount: sClosed.length,
            winnersCount: sWins,
            netPnl: Number(sNet.toFixed(2)),
            realizedPnl: Number(sReal.toFixed(2)),
            unrealizedPnl: Number(sUnrl.toFixed(2)),
          },
          trades: allTrades,
          shortTrades: allShortTrades,
          events: allEvents.slice(0, 150),
          shortEvents: allShortEvents.slice(0, 150),
        });
        writeChunk({ type: "done", totalDays: availableDates.length, cached: false });
      }
      return res.end();
    }

    // ── State ──
    if (req.method === "GET" && pathname === "/api/state") {
      const dates = db.getAvailableDates();
      const requestedDate = url.searchParams.get("date");
      const universe = url.searchParams.get("universe") || "nifty500";
      const variationId = url.searchParams.get("variation") || "original";
      if (requestedDate === "all") {
        return sendJson(res, 200, evaluateAllDatesState(universe, variationId));
      }
      const tradeDate = requestedDate || dates[0] || getISTToday();
      const state = evaluateState(tradeDate, universe, variationId);
      return sendJson(res, 200, state);
    }

    // ── Test Trade Alert ──
    if (req.method === "POST" && pathname === "/api/alerts/test") {
      const payload = {
        tradeDate: getISTToday(),
        variationId: "original",
        variationName: "Original (Pine 1:1)",
        symbol: "GRAPHITE",
        type: "ENTRY_LONG",
        date: new Date().toISOString(),
        detail: "Test Alert: LONG 51 @ 834.20 | Initial Fib SL 825.00",
      };
      broadcastEvent("alert", payload);
      return sendJson(res, 200, { ok: true, alert: payload });
    }

    // ── Active Candidates (non-dead symbols for fast incremental Kite polling) ──
    if (req.method === "GET" && pathname === "/api/candidates") {
      const dates = db.getAvailableDates();
      const tradeDate = url.searchParams.get("date") || dates[0] || getISTToday();
      const universe = url.searchParams.get("universe") || "nifty500";
      const state = evaluateState(tradeDate, universe);
      const active = state.symbols
        .filter((s) => s.phase !== 5 || s.inTrade)
        .map((s) => {
          const inst = catalog.instruments.find((i) => i.symbol === s.symbol);
          return {
            symbol: s.symbol,
            kiteId: s.kiteId,
            instrumentToken: inst?.instrumentToken || null,
            phase: s.phase,
            inTrade: s.inTrade,
            lastBarTime: s.lastBarTime,
          };
        });
      return sendJson(res, 200, {
        tradeDate,
        totalUniverse: state.summary.totalUniverse,
        activeCount: active.length,
        candidates: active,
      });
    }

    // ── Single Symbol Chart & Breakdown ──
    if (req.method === "GET" && pathname.startsWith("/api/symbol/")) {
      const symbol = decodeURIComponent(pathname.slice("/api/symbol/".length)).replace(/^NSE:/, "");
      const dates = db.getAvailableDates();
      const tradeDate = url.searchParams.get("date") || dates[0] || getISTToday();
      const variationId = url.searchParams.get("variation") || "original";
      const side = (url.searchParams.get("side") || "long").toLowerCase() === "short" ? "SHORT" : "LONG";
      const variation = getVariation(variationId);
      const candles = db.getSymbolCandles(symbol, tradeDate);
      const inst = catalog.instruments.find((i) => i.symbol === symbol);
      const config = db.getConfig();
      const effectiveConfig = getEffectiveConfig(config, variation.id);

      let niftyBreadthByTime = null;
      if (variation.filters?.minBreadth) {
        const dayCandles = db.getCandlesForDate(tradeDate);
        const nifty50Syms = new Set(catalog.instruments.filter((i) => i.isNifty50).map((i) => i.symbol));
        niftyBreadthByTime = computeNiftyBreadthByTime(dayCandles, nifty50Syms);
      }

      const evaluation =
        side === "SHORT"
          ? variation.id === "original"
            ? evaluateShortSymbolStrategy(symbol, candles, {
                config,
                tickSize: inst?.tickSize || 0.05,
              })
            : evaluateShortVariationStrategy(symbol, candles, {
                variationId: variation.id,
                config,
                tickSize: inst?.tickSize || 0.05,
                niftyBreadthByTime,
              })
          : variation.id === "original"
            ? evaluateSymbolStrategy(symbol, candles, {
                config,
                tickSize: inst?.tickSize || 0.05,
              })
            : evaluateVariationStrategy(symbol, candles, {
                variationId: variation.id,
                config,
                tickSize: inst?.tickSize || 0.05,
                niftyBreadthByTime,
              });
      const quote = db.getQuotesMap().get(symbol) || null;
      if (evaluation.activeTrade && quote?.last_price) {
        if (side === "SHORT") updateOpenShortTradeMark(evaluation.activeTrade, quote.last_price, effectiveConfig);
        else updateOpenTradeMark(evaluation.activeTrade, quote.last_price, effectiveConfig);
      }
      return sendJson(res, 200, {
        symbol,
        side,
        tradeDate,
        variation,
        effectiveConfig,
        instrument: inst || null,
        quote,
        candles,
        evaluation,
      });
    }

    // ── Ingest 5m Candles ──
    if (req.method === "POST" && pathname === "/api/ingest") {
      const body = await readBody(req);
      const candlesMap = body.candles || {};
      const source = body.source || "kite-mcp";
      const notes = body.notes || "";

      const stats = db.upsertCandles(candlesMap);
      const tradeDate = body.tradeDate || stats.tradeDates[stats.tradeDates.length - 1] || getISTToday();
      if (stats.tradeDates?.length) {
        for (const d of stats.tradeDates) invalidateStateCache(d);
      } else {
        invalidateStateCache(tradeDate);
      }
      db.logScanRun(tradeDate, source, stats.symbolsCount, notes);

      if (tradeDate === getISTToday()) {
        checkAndBroadcastAlerts(tradeDate);
      }

      broadcastEvent("update", {
        type: "candles",
        tradeDate,
        symbolsCount: stats.symbolsCount,
        candlesUpserted: stats.candlesUpserted,
        time: new Date().toISOString(),
      });

      return sendJson(res, 200, { ok: true, ...stats, tradeDate });
    }

    // ── Ingest Live Quotes / LTP ──
    if (req.method === "POST" && pathname === "/api/quotes") {
      const body = await readBody(req);
      const quotesMap = body.quotes || body.data || {};
      const updated = db.upsertQuotes(quotesMap);
      invalidateStateCache(getISTToday());
      broadcastEvent("update", {
        type: "quotes",
        updated,
        time: new Date().toISOString(),
      });
      return sendJson(res, 200, { ok: true, updated });
    }

    // ── Update Config ──
    if (req.method === "POST" && pathname === "/api/config") {
      const body = await readBody(req);
      const next = db.saveConfig(body);
      invalidateStateCache();
      broadcastEvent("update", { type: "config", time: new Date().toISOString() });
      return sendJson(res, 200, { ok: true, config: next });
    }

    // ── Local Vendor Assets ──
    if (req.method === "GET" && pathname === "/vendor/lightweight-charts.mjs") {
      const lwPath = path.resolve(
        __dirname,
        "..",
        "node_modules",
        "lightweight-charts",
        "dist",
        "lightweight-charts.standalone.production.mjs",
      );
      if (fs.existsSync(lwPath)) {
        res.writeHead(200, {
          "Content-Type": "text/javascript; charset=utf-8",
          "Cache-Control": "public, max-age=86400",
        });
        return fs.createReadStream(lwPath).pipe(res);
      }
    }

    // ── Static Files ──
    if (req.method === "GET") {
      let relPath = pathname === "/" ? "/index.html" : pathname;
      const safePath = path.normalize(relPath).replace(/^(\.\.[\/\\])+/, "");
      const filePath = path.join(PUBLIC_DIR, safePath);
      if (filePath.startsWith(PUBLIC_DIR) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        const ext = path.extname(filePath);
        res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
        return fs.createReadStream(filePath).pipe(res);
      }
    }

    sendJson(res, 404, { error: "Not found" });
  } catch (err) {
    console.error("Server error:", err);
    sendJson(res, 500, { error: err.message || "Internal server error" });
  }
});

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.error(`Port ${PORT} is already in use by an older server process. Stop it first (e.g. pkill -f "node src/server.mjs") or run with a different PORT.`);
  } else {
    console.error("Server listen error:", err);
  }
  process.exit(1);
});

// Periodically detect daily Kite token expiry (tokens expire around 06:00 IST)
let lastCheckedDay = getISTToday();
setInterval(() => {
  const today = getISTToday();
  if (today !== lastCheckedDay) {
    lastCheckedDay = today;
    refreshKiteSession({ live: true, autoStart: false }).catch(() => {});
  }
}, 5 * 60 * 1000).unref();

server.listen(PORT, HOST, () => {
  console.log(`MCFP FibSL Scanner (Kite CLI Only) listening at http://${HOST}:${PORT}`);
  refreshKiteSession({ live: true, autoStart: AUTO_LIVE })
    .then((session) => {
      if (!session.loggedIn) {
        console.log(`Kite CLI session not active: ${session.error || "run 'kite auth login'"}`);
        return;
      }
      console.log(`Kite CLI authenticated as ${session.userId || "user"} (v${session.version || "?"})`);
      if (process.env.NO_AUTO_BOOTSTRAP !== "1") {
        if (db.getAvailableDates().length === 0) {
          console.log("Local scanner.db is empty — click Sync 5D/1M/100D or auto-syncing 1d today bars via Kite CLI...");
          maybeBackfillTodayIntraday(true);
        } else if (hasMissingTodayOpenBars(getISTToday())) {
          maybeBackfillTodayIntraday(true);
        }
      }
    })
    .catch((err) => {
      console.error("Kite CLI session check failed:", err?.message || err);
    });
});
