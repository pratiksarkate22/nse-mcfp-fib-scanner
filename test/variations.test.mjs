import test from "node:test";
import assert from "node:assert/strict";
import { evaluateSymbolStrategy } from "../src/strategy.mjs";
import { VARIATIONS, evaluateVariationStrategy } from "../src/variations.mjs";

function bar(hhmm, open, high, low, close, date = "2026-12-18") {
  const h = String(Math.floor(hhmm / 100)).padStart(2, "0");
  const m = String(hhmm % 100).padStart(2, "0");
  return { date: `${date}T${h}:${m}:00+05:30`, open, high, low, close, volume: 10000 };
}

test("Original variation delegates 1:1 to evaluateSymbolStrategy without alteration", () => {
  assert.equal(VARIATIONS[0].id, "original");
  const candles = [
    bar(915, 1000, 1005, 1000, 1004),
    bar(920, 1004, 1008, 1003.5, 1007),
    bar(925, 1007, 1007, 1004.5, 1005),
    bar(930, 1005, 1010, 1005, 1009),
    bar(935, 1009, 1018, 1009, 1017),
    bar(940, 1017, 1017, 1014, 1015),
    bar(945, 1015, 1015.5, 1012, 1012.5),
    bar(950, 1012.5, 1015, 1012.5, 1014.5),
  ];
  const direct = evaluateSymbolStrategy("TEST", candles, { tickSize: 0.05 });
  const viaVar = evaluateVariationStrategy("TEST", candles, { variationId: "original", tickSize: 0.05 });
  assert.deepEqual(viaVar.trades, direct.trades);
  assert.equal(viaVar.phase, direct.phase);
  assert.equal(viaVar.p1, direct.p1);
  assert.equal(viaVar.p2, direct.p2);
});

test("Higher Freq variation keeps leg <= 1.2% & breadth >= 50%, filters wide legs or weak breadth", () => {
  // Tight leg: P1=1008, P2=1018 -> 0.99% <= 1.2%
  const candles = [
    bar(915, 1000, 1005, 1000, 1004),
    bar(920, 1004, 1008, 1003.5, 1007),
    bar(925, 1007, 1007, 1004.5, 1005),
    bar(930, 1005, 1010, 1005, 1009),
    bar(935, 1009, 1018, 1009, 1017),
    bar(940, 1017, 1017, 1014, 1015),
    bar(945, 1015, 1015.5, 1012, 1012.5),
    bar(950, 1012.5, 1015, 1012.5, 1014.5),
  ];
  const breadthGood = new Map([["2026-12-18T09:50:00+05:30", 0.6]]);
  const breadthWeak = new Map([["2026-12-18T09:50:00+05:30", 0.4]]);

  const passed = evaluateVariationStrategy("TEST", candles, {
    variationId: "higher_freq",
    tickSize: 0.05,
    niftyBreadthByTime: breadthGood,
  });
  assert.equal(passed.trades.length, 1);

  const rejected = evaluateVariationStrategy("TEST", candles, {
    variationId: "higher_freq",
    tickSize: 0.05,
    niftyBreadthByTime: breadthWeak,
  });
  assert.equal(rejected.trades.length, 0);
  assert.ok(rejected.events.some((e) => e.type === "FILTERED_OUT"));
});

test("Morning Star ~0.786 variation detects 3-bar Morning Star near 0.786 retracement", () => {
  // P1=1008, P2=1018 (leg = 10, leg% = 0.99% <= 1.5%). 0.786 retracement = 1010.14
  const candles = [
    bar(915, 1000, 1005, 1000, 1004),
    bar(920, 1004, 1008, 1003.5, 1007),
    bar(925, 1007, 1007, 1004.5, 1005),
    bar(930, 1005, 1010, 1005, 1009), // breakout
    bar(935, 1009, 1018, 1009, 1017), // P2=1018
    bar(940, 1017, 1017, 1014, 1015), // Phase 4 starts
    // 3-bar Morning Star near 0.786 (starLow = 1010.0 -> retr = 0.80 in [0.618, 0.88]):
    // C1: strong bearish 1015 -> 1011.2 (mid = 1013.1)
    bar(945, 1015, 1015.2, 1011, 1011.2),
    // C2: small star body 1011.2 -> 1010.6 dipping low=1010.0 (retr = 0.80)
    bar(950, 1011.2, 1011.5, 1010.0, 1010.6),
    // C3: bullish close 1013.8 >= mid1(1013.1) & > 1011.2
    bar(955, 1010.8, 1014.2, 1010.6, 1013.8),
  ];
  const breadthMap = new Map([["2026-12-18T09:55:00+05:30", 0.55]]);
  const res = evaluateVariationStrategy("TEST", candles, {
    variationId: "morning_star_786",
    tickSize: 0.05,
    niftyBreadthByTime: breadthMap,
  });
  assert.equal(res.trades.length, 1);
  assert.equal(res.trades[0].initialSL, 1010.0);
  assert.equal(res.trades[0].fibSLRatio, 0.8);
});
