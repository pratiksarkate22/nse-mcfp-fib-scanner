import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { DEFAULT_CONFIG } from "./strategy.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = path.resolve(__dirname, "..", "data", "scanner.db");

export class ScannerDB {
  constructor(dbPath = DB_PATH) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA synchronous = NORMAL;");
    this.initSchema();
  }

  initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS candles (
        symbol TEXT NOT NULL,
        trade_date TEXT NOT NULL,
        bar_time TEXT NOT NULL,
        open REAL NOT NULL,
        high REAL NOT NULL,
        low REAL NOT NULL,
        close REAL NOT NULL,
        volume INTEGER DEFAULT 0,
        source TEXT DEFAULT 'kite',
        PRIMARY KEY (symbol, bar_time)
      );
      CREATE INDEX IF NOT EXISTS idx_candles_date_sym
        ON candles(trade_date, symbol, bar_time);

      CREATE TABLE IF NOT EXISTS quotes (
        symbol TEXT PRIMARY KEY,
        last_price REAL,
        day_open REAL,
        day_high REAL,
        day_low REAL,
        day_close REAL,
        volume INTEGER DEFAULT 0,
        quote_time TEXT,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS scan_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        trade_date TEXT NOT NULL,
        source TEXT NOT NULL,
        symbols_count INTEGER NOT NULL,
        notes TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
    const cols = this.db.prepare("PRAGMA table_info(candles)").all();
    if (!cols.some((c) => c.name === "source")) {
      this.db.exec("ALTER TABLE candles ADD COLUMN source TEXT DEFAULT 'kite';");
    }
  }

  getConfig() {
    const row = this.db.prepare("SELECT value FROM settings WHERE key = 'strategy_config'").get();
    if (!row) return { ...DEFAULT_CONFIG };
    try {
      return { ...DEFAULT_CONFIG, ...JSON.parse(row.value) };
    } catch {
      return { ...DEFAULT_CONFIG };
    }
  }

  saveConfig(nextConfig) {
    const merged = { ...DEFAULT_CONFIG, ...nextConfig };
    this.db
      .prepare("INSERT INTO settings (key, value) VALUES ('strategy_config', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run(JSON.stringify(merged));
    return merged;
  }

  upsertCandles(candlesBySymbol, { skipExisting = false, source = "kite" } = {}) {
    const stmt = this.db.prepare(
      skipExisting
        ? `
      INSERT INTO candles (symbol, trade_date, bar_time, open, high, low, close, volume, source)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(symbol, bar_time) DO NOTHING
    `
        : `
      INSERT INTO candles (symbol, trade_date, bar_time, open, high, low, close, volume, source)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(symbol, bar_time) DO UPDATE SET
        open = excluded.open,
        high = excluded.high,
        low = excluded.low,
        close = excluded.close,
        volume = excluded.volume,
        source = excluded.source
    `
    );

    let inserted = 0;
    const touchedDates = new Set();
    const touchedSymbols = new Set();

    this.db.exec("BEGIN");
    try {
      for (const [rawSym, bars] of Object.entries(candlesBySymbol)) {
        const symbol = rawSym.replace(/^NSE:/, "").trim();
        if (!Array.isArray(bars)) continue;
        for (const b of bars) {
          const barTime = b.date || b.bar_time;
          if (!barTime) continue;
          const tradeDate = String(barTime).slice(0, 10);
          stmt.run(
            symbol,
            tradeDate,
            barTime,
            Number(b.open),
            Number(b.high),
            Number(b.low),
            Number(b.close),
            Number(b.volume || 0),
            b.source || source
          );
          inserted++;
          touchedDates.add(tradeDate);
          touchedSymbols.add(symbol);
        }
      }
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }

    return {
      candlesUpserted: inserted,
      symbolsCount: touchedSymbols.size,
      tradeDates: [...touchedDates].sort(),
    };
  }

  upsertQuotes(quotesMap) {
    const stmt = this.db.prepare(`
      INSERT INTO quotes (symbol, last_price, day_open, day_high, day_low, day_close, volume, quote_time, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(symbol) DO UPDATE SET
        last_price = excluded.last_price,
        day_open = COALESCE(excluded.day_open, quotes.day_open),
        day_high = COALESCE(excluded.day_high, quotes.day_high),
        day_low = COALESCE(excluded.day_low, quotes.day_low),
        day_close = COALESCE(excluded.day_close, quotes.day_close),
        volume = COALESCE(excluded.volume, quotes.volume),
        quote_time = COALESCE(excluded.quote_time, quotes.quote_time),
        updated_at = excluded.updated_at
    `);

    const now = new Date().toISOString();
    let count = 0;

    this.db.exec("BEGIN");
    try {
      for (const [rawSym, q] of Object.entries(quotesMap)) {
        const symbol = rawSym.replace(/^NSE:/, "").trim();
        if (!q || typeof q !== "object") continue;
        const ohlc = q.ohlc || {};
        stmt.run(
          symbol,
          q.last_price ?? null,
          ohlc.open ?? null,
          ohlc.high ?? null,
          ohlc.low ?? null,
          ohlc.close ?? null,
          q.volume ?? null,
          q.timestamp || q.last_trade_time || null,
          now
        );
        count++;
      }
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
    return count;
  }

  logScanRun(tradeDate, source, symbolsCount, notes = "") {
    const now = new Date().toISOString();
    this.db
      .prepare("INSERT INTO scan_runs (trade_date, source, symbols_count, notes, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(tradeDate, source, symbolsCount, notes, now);
  }

  getLatestScanRun(tradeDate) {
    return this.db
      .prepare("SELECT * FROM scan_runs WHERE trade_date = ? ORDER BY id DESC LIMIT 1")
      .get(tradeDate) || null;
  }

  getAvailableDates() {
    return this.db
      .prepare("SELECT DISTINCT trade_date FROM candles ORDER BY trade_date DESC LIMIT 30")
      .all()
      .map((r) => r.trade_date);
  }

  getCandlesForDate(tradeDate) {
    const rows = this.db
      .prepare("SELECT symbol, bar_time AS date, open, high, low, close, volume FROM candles WHERE trade_date = ? ORDER BY symbol, bar_time ASC")
      .all(tradeDate);
    const bySymbol = new Map();
    for (const r of rows) {
      let arr = bySymbol.get(r.symbol);
      if (!arr) {
        arr = [];
        bySymbol.set(r.symbol, arr);
      }
      arr.push(r);
    }
    return bySymbol;
  }

  getSymbolCandles(symbol, tradeDate) {
    const clean = symbol.replace(/^NSE:/, "").trim();
    return this.db
      .prepare("SELECT bar_time AS date, open, high, low, close, volume FROM candles WHERE symbol = ? AND trade_date = ? ORDER BY bar_time ASC")
      .all(clean, tradeDate);
  }

  getCandle(symbol, barTime) {
    const clean = symbol.replace(/^NSE:/, "").trim();
    return (
      this.db
        .prepare("SELECT bar_time AS date, open, high, low, close, volume, source FROM candles WHERE symbol = ? AND bar_time = ?")
        .get(clean, barTime) || null
    );
  }

  getQuotesMap() {
    const rows = this.db.prepare("SELECT * FROM quotes").all();
    const map = new Map();
    for (const r of rows) {
      map.set(r.symbol, r);
    }
    return map;
  }

  clearDate(tradeDate) {
    this.db.prepare("DELETE FROM candles WHERE trade_date = ?").run(tradeDate);
    this.db.prepare("DELETE FROM scan_runs WHERE trade_date = ?").run(tradeDate);
  }
}
