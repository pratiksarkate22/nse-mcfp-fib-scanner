import test from "node:test";
import assert from "node:assert/strict";
import { evaluateShortSymbolStrategy } from "../src/shortStrategy.mjs";
import { evaluateShortVariationStrategy } from "../src/shortVariations.mjs";

function bar(hhmm, open, high, low, close, date = "2026-12-21") {
  const h = String(Math.floor(hhmm / 100)).padStart(2, "0");
  const m = String(hhmm % 100).padStart(2, "0");
  return { date: `${date}T${h}:${m}:00+05:30`, open, high, low, close, volume: 10000 };
}

test("Full SHORT entry, Fib SL snapping UP, dynamic R trailing DOWN, and trailing SL exit", () => {
  // Exact mirror of Long test around 200 -> 100 axis (p' = 200 - p)
  const candles = [
    bar(915, 100, 100, 95, 96),         // 09:15 Open down bar: momHigh=100, momLow=95
    bar(920, 96, 96.5, 92, 93),         // 09:20 Bar 2: lower low -> momLow=92, momBars=2
    bar(925, 93, 95.5, 93, 95),         // 09:25 Bar 3: low=93 >= momLow(92) -> Phase 2, consBars=1
    bar(930, 95, 95, 90, 91),           // 09:30 Bar 4: breakdown close=91 < 92 -> P1=92, P2=90, Phase 3
    bar(935, 91, 91, 82, 83),           // 09:35 Bar 5: lower low -> P2=82 (legRange = 92 - 82 = 10)
    bar(940, 83, 86, 83, 85),           // 09:40 Bar 6: enters Phase 4 bounce (zone: 87..89.86)
    bar(945, 85, 88, 84.5, 87.5),       // 09:45 Bar 7: high=88 >= 87 -> zoneHit=true, green bounce
    bar(950, 87.5, 87.5, 85, 85.5),     // 09:50 Bar 8: bearish close=85.5 < open=87.5 -> SHORT! refHigh=88 (retr=0.6 -> fib 0.618 -> sl=88.20)
    bar(955, 85.5, 85.5, 80.5, 81.0),   // 09:55 Bar 9: entry=85.45, initSL=88.20, risk=2.75; achievedR=(85.45-80.5)/2.75=1.80 -> lock 0R (85.45)
    bar(1000, 81.0, 81.2, 76.5, 78.0),  // 10:00 Bar 10: achievedR=(85.45-76.5)/2.75=3.25 -> lock 2R (79.95)
    bar(1005, 78.0, 80.2, 77.5, 79.5),  // 10:05 Bar 11: high=80.2 >= 79.95 -> Trailing SL exit @ 80.00
  ];
  const res = evaluateShortSymbolStrategy("TEST", candles, { tickSize: 0.05 });
  assert.equal(res.trades.length, 1);
  const t = res.trades[0];
  assert.equal(t.side, "SHORT");
  assert.equal(t.entryPrice, 85.45);
  assert.equal(t.initialSL, 88.2);
  assert.equal(t.fibSLRatio, 0.618);
  assert.equal(t.slPrice, 79.95);
  assert.equal(t.exitPrice, 80.0);
  assert.equal(t.exitReason, "Trailing SL");
  assert.ok(t.netPnl > 0);
});

test("SHORT squares off open trade at 15:00 (14:55 candle close)", () => {
  const candles = [
    bar(915, 100, 100, 95, 96),
    bar(920, 96, 96.5, 92, 93),
    bar(925, 93, 95.5, 93, 95),
    bar(930, 95, 95, 90, 91),
    bar(935, 91, 91, 82, 83),
    bar(940, 83, 86, 83, 85),
    bar(945, 85, 88, 84.5, 87.5),
    bar(950, 87.5, 87.5, 85, 85.5),
    bar(1455, 85.5, 85.8, 84.0, 84.2),
  ];
  const res = evaluateShortSymbolStrategy("TEST", candles, { tickSize: 0.05 });
  assert.equal(res.trades.length, 1);
  assert.equal(res.trades[0].exitReason, "Square-off");
  assert.equal(res.trades[0].exitPrice, 84.25);
});

test("Evening Star ~0.786 SHORT variation detects 3-bar Evening Star near 0.786", () => {
  // P1=992, P2=982 (leg = 10, leg% = 1.01% <= 1.5%). 0.786 bounce = 989.86
  const candles = [
    bar(915, 1000, 1000, 995, 996),
    bar(920, 996, 996.5, 992, 993),
    bar(925, 993, 995.5, 993, 995),
    bar(930, 995, 995, 990, 991),      // breakdown P1=992
    bar(935, 991, 991, 982, 983),      // P2=982
    bar(940, 983, 986, 983, 985),      // Phase 4 bounce
    // 3-bar Evening Star near 0.786 (starHigh = 990.0 -> retr = 0.80 in [0.618, 0.88]):
    bar(945, 985, 989, 984.8, 988.8),  // C1 strong bullish (mid = 986.9)
    bar(950, 988.8, 990.0, 988.5, 989.4), // C2 small star dipping high=990.0 (retr = 0.80)
    bar(955, 989.2, 989.4, 985.8, 986.2), // C3 bearish close 986.2 <= mid(986.9) & < 988.8
  ];
  // bullBreadth = 0.40 => bearBreadth = 0.60 >= 0.48
  const breadthMap = new Map([["2026-12-21T09:55:00+05:30", 0.4]]);
  const res = evaluateShortVariationStrategy("TEST", candles, {
    variationId: "morning_star_786",
    tickSize: 0.05,
    niftyBreadthByTime: breadthMap,
  });
  assert.equal(res.trades.length, 1);
  assert.equal(res.trades[0].side, "SHORT");
  assert.equal(res.trades[0].initialSL, 990.0);
  assert.equal(res.trades[0].fibSLRatio, 0.8);
});
