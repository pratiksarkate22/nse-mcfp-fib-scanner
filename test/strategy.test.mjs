import test from "node:test";
import assert from "node:assert/strict";
import { evaluateSymbolStrategy, fibSLRatio, roundToMintick } from "../src/strategy.mjs";

function bar(hhmm, open, high, low, close, date = "2026-12-18") {
  const h = String(Math.floor(hhmm / 100)).padStart(2, "0");
  const m = String(hhmm % 100).padStart(2, "0");
  return {
    date: `${date}T${h}:${m}:00+05:30`,
    open,
    high,
    low,
    close,
    volume: 10000,
  };
}

test("fibSLRatio maps retracement bands accurately", () => {
  assert.equal(fibSLRatio(0.2), 0.236);
  assert.equal(fibSLRatio(0.35), 0.382);
  assert.equal(fibSLRatio(0.5), 0.5);
  assert.equal(fibSLRatio(0.58), 0.618);
  assert.equal(fibSLRatio(0.75), 0.786);
  assert.equal(fibSLRatio(0.92), 1.0);
  assert.equal(fibSLRatio(1.05), null);
});

test("roundToMintick handles 0.05 and 0.1 ticks cleanly", () => {
  assert.equal(roundToMintick(100.13, 0.05), 100.15);
  assert.equal(roundToMintick(100.14, 0.1), 100.1);
  assert.equal(roundToMintick(100.16, 0.1), 100.2);
});

test("Full long entry, fib SL sizing, dynamic R trailing stop, and trailing SL exit", () => {
  const candles = [
    // 09:15 Open bar: momLow=100, momHigh=105
    bar(915, 100, 105, 100, 104),
    // 09:20 Bar 2: higher high -> momHigh=108, momBars=2
    bar(920, 104, 108, 103.5, 107),
    // 09:25 Bar 3: high=107 <= momHigh(108) -> enters Phase 2 same bar, consBars=1
    bar(925, 107, 107, 104.5, 105),
    // 09:30 Bar 4: breakout! close=109 > breakLevel(108) -> P1=108, P2=110, Phase 3
    bar(930, 105, 110, 105, 109),
    // 09:35 Bar 5: Phase 3 higher high -> P2=118 (legRange = 118 - 108 = 10)
    bar(935, 109, 118, 109, 117),
    // 09:40 Bar 6: Phase 3 fails high(116 <= 118) -> enters Phase 4 same bar
    // Zone is 118 - 0.5*10 = 113 to 118 - 0.786*10 = 110.14
    // Bar 6 low=114 > 113, so zoneHit stays false; also gives a prior eligibleBar (barIndex=5, low=114)
    bar(940, 117, 117, 114, 115),
    // 09:45 Bar 7: dips into zone (low=112 <= 113 -> zoneHit=true), bearish close=112.5
    bar(945, 115, 115.5, 112, 112.5),
    // 09:50 Bar 8: bullish reversal! low=112.5, close=114.5 > open=112.5
    // Nearest prior lower low (excluding breakout barIndex=3): barIndex=6 has low=112 < 112.5!
    // retrLow = (118 - 112)/10 = 0.6 -> fibSLRatio(0.6) = 0.618 -> slBase = 118 - 0.618*10 = 111.82 -> mintick 0.05 => 111.80
    bar(950, 112.5, 115, 112.5, 114.5),
    // 09:55 Bar 9: Price rallies to 119.5 -> entry=114.55, initialSL=111.80, initialRisk=2.75
    // achievedR = (119.5 - 114.55)/2.75 = 1.80 >= 1.5 -> lockedR = 0.0 -> newSL = 114.55
    bar(955, 114.5, 119.5, 114.5, 119.0),
    // 10:00 Bar 10: Price rallies to 123.5 -> achievedR = (123.5 - 114.55)/2.75 = 3.25 -> lockedR = 2.0 -> newSL = 114.55 + 2*2.75 = 120.05
    bar(1000, 119.0, 123.5, 118.8, 122.0),
    // 10:05 Bar 11: Pulls back to 119.8 <= slPrice(120.05) -> Trailing SL hit!
    bar(1005, 122.0, 122.2, 119.8, 120.2),
  ];

  const res = evaluateSymbolStrategy("TEST", candles, { tickSize: 0.05 });
  assert.equal(res.trades.length, 1);
  const t = res.trades[0];
  assert.equal(t.entryPrice, 114.55);
  assert.equal(t.initialSL, 111.8);
  assert.equal(t.p1, 108);
  assert.equal(t.p2, 118);
  assert.equal(t.referenceLow, 112);
  assert.equal(t.fibSLRatio, 0.618);
  assert.equal(t.status, "CLOSED");
  assert.equal(t.exitReason, "Trailing SL");
  assert.equal(t.exitPrice, 120.0); // 120.05 - 1 tick (0.05)
  assert.ok(t.netPnl > 0, `Expected positive netPnl, got ${t.netPnl}`);
});

test("Kills setup when momentum exceeds maxMomBars", () => {
  const candles = [
    bar(915, 100, 102, 99, 101),
    bar(920, 101, 104, 100, 103),
    bar(925, 103, 106, 102, 105),
    // 4th candle makes new high > momHigh -> exceeds maxMomBars=3
    bar(930, 105, 108, 104, 107),
  ];
  const res = evaluateSymbolStrategy("TEST", candles, { tickSize: 0.05 });
  assert.equal(res.phase, 5);
  assert.equal(res.trades.length, 0);
});

test("Squares off open trade at 15:00 (14:55 candle close)", () => {
  const candles = [
    bar(915, 100, 105, 100, 104),
    bar(920, 104, 104.5, 103, 104),
    bar(925, 104, 107, 104, 106),
    bar(930, 106, 110, 106, 109),
    bar(935, 109, 109.5, 107, 108),
    bar(940, 108, 108.5, 107.2, 107.5),
    bar(945, 107.5, 108.5, 107.4, 108.2), // Entry close=108.2 -> refLow=107
    bar(1455, 108.2, 109.5, 108.0, 109.0), // 14:55 closes at 15:00 -> Square-off
  ];
  const res = evaluateSymbolStrategy("TEST", candles, { tickSize: 0.05 });
  assert.equal(res.trades.length, 1);
  assert.equal(res.trades[0].status, "CLOSED");
  assert.equal(res.trades[0].exitReason, "Square-off");
  assert.equal(res.trades[0].exitPrice, 108.95);
});
