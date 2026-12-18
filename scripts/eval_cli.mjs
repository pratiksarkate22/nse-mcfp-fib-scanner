import { ScannerDB } from "../src/db.mjs";
import { loadInstrumentsCatalog } from "../src/instruments.mjs";
import { evaluateSymbolStrategy } from "../src/strategy.mjs";

const tradeDate = process.argv[2] || "2026-12-18";
const db = new ScannerDB();
const catalog = loadInstrumentsCatalog();
const config = db.getConfig();
const candlesBySymbol = db.getCandlesForDate(tradeDate);
const instMap = new Map(catalog.instruments.map((i) => [i.symbol, i]));

const phaseCounts = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
const allTrades = [];
let scanned = 0;

for (const [symbol, bars] of candlesBySymbol.entries()) {
  scanned++;
  const inst = instMap.get(symbol);
  const res = evaluateSymbolStrategy(symbol, bars, {
    config,
    tickSize: inst?.tickSize || 0.05,
  });
  phaseCounts[res.phase] = (phaseCounts[res.phase] || 0) + 1;
  for (const t of res.trades) {
    allTrades.push({ ...t, tickSize: inst?.tickSize || 0.05 });
  }
}

console.log(JSON.stringify({ tradeDate, scanned, phaseCounts, tradeCount: allTrades.length, trades: allTrades }, null, 2));
