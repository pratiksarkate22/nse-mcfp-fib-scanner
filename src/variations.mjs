/**
 * Strategy variations registry & evaluator wrapper.
 * Original ("original") calls src/strategy.mjs 1:1 with zero modifications.
 */
import {
  DEFAULT_CONFIG,
  PHASE_LABELS,
  evaluateSymbolStrategy,
  roundToMintick,
  parseISTBarTimes,
  updateOpenTradeMark,
} from "./strategy.mjs";

export const VARIATIONS = [
  {
    id: "original",
    name: "Original (Pine 1:1)",
    badge: "Original",
    badgeType: "neutral",
    summary: "Exact 1:1 port of the original Pine Script v6 strategy (MCFP FibSL) with user-configured inputs.",
    configPatch: {},
    filters: null,
    patternMode: "mcfp",
    backtest22d: { trades: 204, wins: 58, wrPct: 28.4, netPnl: -18784, pf: 0.7, maxDd: 20633 },
    shortBacktest23d: { trades: 453, wins: 158, wrPct: 34.9, netPnl: -16264, pf: 0.88, maxDd: 30240 },
    rules: [
      { k: "09:15 Momentum", v: "1 to 3 consecutive rising-high bars (Phase 1)" },
      { k: "Consolidation", v: "1 to 12 inside bars, max 60% retracement of mom range" },
      { k: "Breakout (P1->P2)", v: "Close > Mom High (or Cons High); P2 tracks run high" },
      { k: "Fib Pullback Entry", v: "Touch 0.500-0.786 zone + green candle close before 12:00 IST" },
      { k: "Stop Loss & Trail", v: "Fib-snapped SL (Rs 500 risk), BE @ 1.5R, trail floor(R)-1 @ 2R+, exit 15:00" },
    ],
  },
  {
    id: "top_risk_adj",
    name: "Top Risk-Adj (+₹6,420)",
    badge: "Walk-Forward +",
    badgeType: "positive",
    summary: "Requires 3+ consolidation bars, morning-only entry (<=10:30), avoids >1.5% exhausted legs & weak Nifty breadth.",
    configPatch: { minConsBars: 3, lastEntry: 1030 },
    filters: { maxLegPct: 1.5, minBreadth: 0.5 },
    patternMode: "mcfp",
    backtest22d: { trades: 46, wins: 17, wrPct: 37.0, netPnl: 6420, pf: 1.47, maxDd: 3486 },
    shortBacktest23d: { trades: 181, wins: 71, wrPct: 39.2, netPnl: 2977, pf: 1.06, maxDd: 20758 },
    rules: [
      { k: "Consolidation", v: "Minimum 3 consolidation bars (filters 1-2 bar fakeouts)" },
      { k: "Entry Cutoff", v: "Morning session only: bar close < 10:30 IST" },
      { k: "Leg Cap", v: "Initial P1->P2 leg <= 1.5% (avoids chased exhaustion spikes)" },
      { k: "Market Regime", v: "Nifty 50 breadth >= 50% advancing stocks at entry bar" },
      { k: "SL & Trail", v: "Original Fib SL (Rs 500 risk) + 1.5R BE / floor(R)-1 trail / 15:00 exit" },
    ],
  },
  {
    id: "tight_morning",
    name: "Tight Morning (+₹4,461)",
    badge: "Pure Pine Config",
    badgeType: "positive",
    summary: "100% compatible with original Pine Script inputs: tighter Fib pullback (0.382-0.618), >=2 cons bars, <=10:00 IST.",
    configPatch: { minConsBars: 2, zoneStartFib: 0.382, zoneEndFib: 0.618, lastEntry: 1000 },
    filters: null,
    patternMode: "mcfp",
    backtest22d: { trades: 46, wins: 17, wrPct: 37.0, netPnl: 4461, pf: 1.36, maxDd: 3078 },
    shortBacktest23d: { trades: 92, wins: 37, wrPct: 40.2, netPnl: -4572, pf: 0.82, maxDd: 9451 },
    rules: [
      { k: "Consolidation", v: "Minimum 2 consolidation bars (max 60% retracement)" },
      { k: "Shallow Fib Zone", v: "0.382 to 0.618 pullback (skips deep 0.786 breakdowns)" },
      { k: "Entry Cutoff", v: "Prime opening hour only: bar close < 10:00 IST" },
      { k: "Extra Filters", v: "None (pure Pine input preset)" },
      { k: "SL & Trail", v: "Original Fib SL (Rs 500 risk) + 1.5R BE / floor(R)-1 trail / 15:00 exit" },
    ],
  },
  {
    id: "higher_freq",
    name: "Higher Freq (+₹5,280)",
    badge: "Walk-Forward +",
    badgeType: "positive",
    summary: "Keeps every original Pine entry parameter intact, filtering out only >1.2% stretched legs & <50% Nifty breadth.",
    configPatch: {},
    filters: { maxLegPct: 1.2, minBreadth: 0.5 },
    patternMode: "mcfp",
    backtest22d: { trades: 88, wins: 33, wrPct: 37.5, netPnl: 5280, pf: 1.22, maxDd: 4663 },
    shortBacktest23d: { trades: 286, wins: 103, wrPct: 36.0, netPnl: -9142, pf: 0.89, maxDd: 24680 },
    rules: [
      { k: "Base Setup", v: "100% original Pine momentum, consolidation (1-12) & 0.5-0.786 zone" },
      { k: "Leg Cap", v: "Strict P1->P2 leg <= 1.2% (only crisp, non-exhausted breakouts)" },
      { k: "Market Regime", v: "Nifty 50 breadth >= 50% advancing stocks at entry bar" },
      { k: "Entry Cutoff", v: "Until 12:00 IST (same as original)" },
      { k: "SL & Trail", v: "Original Fib SL (Rs 500 risk) + 1.5R BE / floor(R)-1 trail / 15:00 exit" },
    ],
  },
  {
    id: "balanced_pine",
    name: "Balanced (+₹2,817)",
    badge: "Pure Pine Config",
    badgeType: "positive",
    summary: "Pure Pine input preset balancing frequency and quality: tight 50% cons limit, 0.382-0.618 zone, <=10:30 IST.",
    configPatch: { minConsBars: 2, maxConsRetr: 0.5, zoneStartFib: 0.382, zoneEndFib: 0.618, lastEntry: 1030 },
    filters: null,
    patternMode: "mcfp",
    backtest22d: { trades: 84, wins: 30, wrPct: 35.7, netPnl: 2817, pf: 1.12, maxDd: 5079 },
    shortBacktest23d: { trades: 204, wins: 72, wrPct: 35.3, netPnl: -11224, pf: 0.81, maxDd: 26328 },
    rules: [
      { k: "Consolidation", v: "2 to 12 bars, tighter max 50% retracement of 09:15 momentum" },
      { k: "Shallow Fib Zone", v: "0.382 to 0.618 pullback zone" },
      { k: "Entry Cutoff", v: "Morning session: bar close < 10:30 IST" },
      { k: "Extra Filters", v: "None (pure Pine input preset)" },
      { k: "SL & Trail", v: "Original Fib SL (Rs 500 risk) + 1.5R BE / floor(R)-1 trail / 15:00 exit" },
    ],
  },
  {
    id: "morning_star_786",
    name: "Morning Star ~0.786",
    badge: "Pattern Study",
    badgeType: "warn",
    summary: "Waits for a 3-candle Morning Star reversal dipping near the 0.786 Fib level (0.618-0.880 retracement) with Star-low SL.",
    configPatch: { zoneStartFib: 0.618, zoneEndFib: 0.886 },
    filters: { maxLegPct: 1.5, minBreadth: 0.48, nearMin: 0.618, nearMax: 0.88 },
    patternMode: "morning_star_786",
    backtest22d: { trades: 38, wins: 12, wrPct: 31.6, netPnl: -2452, pf: 0.78, maxDd: 4523 },
    shortBacktest23d: { trades: 98, wins: 34, wrPct: 34.7, netPnl: -14992, pf: 0.51, maxDd: 17920 },
    rules: [
      { k: "Setup Leg", v: "Original Momentum (1-3) + Consolidation (1-12) + P1 breakout, Leg <= 1.5%" },
      { k: "Fib Target Band", v: "Deep pullback near 0.786 Fib (0.618 to 0.880 retracement of P1->P2)" },
      { k: "Morning Star (3-bar)", v: "C1 red into Fib -> C2 small star body (<55% C1) -> C3 green >= C1 midpoint" },
      { k: "Market Regime", v: "Nifty 50 breadth >= 48% advancing stocks at entry bar" },
      { k: "SL & Trail", v: "SL placed at 3-bar Morning Star low (Rs 500 risk) + 1.5R BE / floor(R)-1 trail" },
    ],
  },
];

export const VARIATION_MAP = new Map(VARIATIONS.map((v) => [v.id, v]));

export function getVariation(variationId = "original") {
  return VARIATION_MAP.get(variationId) || VARIATIONS[0];
}

export function getEffectiveConfig(baseConfig, variationId = "original") {
  const v = getVariation(variationId);
  if (v.id === "original") return { ...DEFAULT_CONFIG, ...baseConfig };
  return { ...DEFAULT_CONFIG, ...baseConfig, ...v.configPatch };
}

/**
 * Compute per-bar Nifty 50 advancing breadth fraction (0..1) for a trading date.
 */
export function computeNiftyBreadthByTime(candlesBySymbol, nifty50Symbols) {
  const timeCounts = new Map();
  for (const sym of nifty50Symbols) {
    const bars = candlesBySymbol.get(sym);
    if (!bars || bars.length === 0) continue;
    const open0 = bars[0].open;
    for (const c of bars) {
      let rec = timeCounts.get(c.date);
      if (!rec) {
        rec = { up: 0, tot: 0 };
        timeCounts.set(c.date, rec);
      }
      rec.tot++;
      if (c.close > open0) rec.up++;
    }
  }
  const breadthMap = new Map();
  for (const [dt, rec] of timeCounts.entries()) {
    breadthMap.set(dt, rec.tot > 0 ? rec.up / rec.tot : 0.5);
  }
  return breadthMap;
}

function isMorningStar786(candles, i) {
  if (i < 2) return false;
  const b1 = candles[i - 2];
  const b2 = candles[i - 1];
  const b3 = candles[i];
  const body1 = b1.open - b1.close;
  const range1 = b1.high - b1.low;
  const body2 = Math.abs(b2.close - b2.open);
  const body3 = b3.close - b3.open;
  if (body1 <= 0 || body3 <= 0) return false;
  const mid1 = (b1.open + b1.close) / 2;
  const smallStar = body2 <= Math.max(body1 * 0.55, range1 * 0.35) && body2 < body3;
  const confirmC3 = b3.close >= mid1 && b3.close > Math.max(b2.open, b2.close);
  return smallStar && confirmC3;
}

function evaluateMorningStar786(symbol, candles, cfg, mintick, filters, niftyBreadthByTime) {
  const nearMin = filters?.nearMin ?? 0.618;
  const nearMax = filters?.nearMax ?? 0.88;
  const maxLegPct = filters?.maxLegPct ?? 1.5;
  const minBreadth = filters?.minBreadth ?? 0.48;

  let phase = 0;
  let currentDate = null;
  let momHigh = null, momLow = null, momBars = 0;
  let consHigh = null, consLow = null, consBars = 0;
  let p1 = null, p2 = null, breakoutBar = null;
  let zoneHit = false, traded = false;
  let slPrice = null, initialSLPrice = null;
  let positionSize = 0, positionAvgPrice = null, activeTrade = null;

  const trades = [];
  const events = [];
  const barStates = [];
  const commRate = cfg.commissionPct / 100.0;

  function closeTrade(exitPrice, exitTime, reason) {
    if (!activeTrade || positionSize <= 0) return;
    const exitCommission = exitPrice * positionSize * cfg.pointValue * commRate;
    const totalCommission = activeTrade.entryBrokerage + exitCommission;
    const grossPnl = (exitPrice - activeTrade.entryPrice) * positionSize * cfg.pointValue;
    const netPnl = grossPnl - totalCommission;
    activeTrade.exitTime = exitTime;
    activeTrade.exitPrice = exitPrice;
    activeTrade.exitReason = reason;
    activeTrade.grossPnl = Number(grossPnl.toFixed(2));
    activeTrade.commission = Number(totalCommission.toFixed(2));
    activeTrade.netPnl = Number(netPnl.toFixed(2));
    activeTrade.status = "CLOSED";
    events.push({
      barIndex: candles.length - 1,
      date: exitTime,
      type: "EXIT",
      detail: `EXIT (${reason}) @ ${exitPrice} | Net PnL: Rs ${netPnl.toFixed(2)}`,
    });
    positionSize = 0;
    positionAvgPrice = null;
    activeTrade = null;
  }

  for (let barIndex = 0; barIndex < candles.length; barIndex++) {
    const bar = candles[barIndex];
    const { open, high, low, close } = bar;
    const { dateKey, hhmm, barCloseHHMM } = parseISTBarTimes(bar.date);

    if (currentDate !== null && dateKey !== currentDate) {
      if (positionSize > 0 && activeTrade) {
        const prevBar = candles[barIndex - 1];
        closeTrade(prevBar.close, prevBar.date, "Day End");
      }
      phase = 0;
      momHigh = null; momLow = null; momBars = 0;
      consHigh = null; consLow = null; consBars = 0;
      p1 = null; p2 = null; breakoutBar = null;
      zoneHit = false; traded = false; slPrice = null; initialSLPrice = null;
    }
    currentDate = dateKey;

    if (positionSize > 0 && slPrice !== null) {
      if (open <= slPrice) {
        closeTrade(roundToMintick(open - cfg.slippageTicks * mintick, mintick), bar.date, "Stop Loss (Gap)");
      } else if (low <= slPrice) {
        closeTrade(
          roundToMintick(slPrice - cfg.slippageTicks * mintick, mintick),
          bar.date,
          activeTrade && slPrice > initialSLPrice ? "Trailing SL" : "Initial SL",
        );
      }
    }

    const isOpenBar = hhmm === 915;
    const ph = phase;
    let enteredThisBar = false;

    if (isOpenBar) {
      phase = 1; momHigh = high; momLow = low; momBars = 1;
      consHigh = null; consLow = null; consBars = 0; p1 = null; p2 = null; breakoutBar = null;
      zoneHit = false; traded = false;
      events.push({ barIndex, date: bar.date, type: "OPEN_BAR", detail: `9:15 Mom range [${low} - ${high}]` });
    }

    if (ph === 1 && !isOpenBar) {
      if (high > momHigh) {
        if (momBars < cfg.maxMomBars) {
          momHigh = high; momLow = Math.min(momLow, low); momBars += 1;
        } else {
          phase = 5;
        }
      } else {
        phase = 2; consBars = 0;
        events.push({ barIndex, date: bar.date, type: "PHASE_2", detail: `Consolidation started (Mom ${momLow}-${momHigh}, ${momBars} bars)` });
      }
    }

    if (phase === 2 && !isOpenBar) {
      const depthLimit = momHigh - cfg.maxConsRetr * (momHigh - momLow);
      const consLowNow = Math.min(consLow ?? low, low);
      if (consLowNow < depthLimit) {
        phase = 5;
      } else {
        const breakLevel = cfg.useMomHighForP1 ? Math.max(consHigh ?? high, momHigh) : consHigh;
        if (consBars >= cfg.minConsBars && breakLevel !== null && close > breakLevel) {
          p1 = breakLevel; p2 = high; breakoutBar = barIndex; phase = 3;
          events.push({ barIndex, date: bar.date, type: "BREAKOUT", detail: `P1 break at ${p1}, initial P2=${p2}` });
        } else {
          consHigh = Math.max(consHigh ?? high, high);
          consLow = consLowNow;
          consBars += 1;
          if (consBars > cfg.maxConsBars) phase = 5;
        }
      }
    }

    if (ph === 3) {
      if (high > p2) p2 = high;
      else {
        phase = 4;
        events.push({ barIndex, date: bar.date, type: "PHASE_4", detail: `Pullback toward 0.786 started (P1=${p1}, P2=${p2})` });
      }
    }

    let zoneStart = null;
    let zoneFloor = null;
    if (phase === 4 && !isOpenBar) {
      const legRange = p2 - p1;
      zoneStart = p2 - nearMin * legRange;
      zoneFloor = p2 - cfg.zoneEndFib * legRange;

      if (low <= zoneStart) {
        if (!zoneHit) {
          events.push({ barIndex, date: bar.date, type: "ZONE_HIT", detail: `Reached ~0.786 band [${zoneFloor.toFixed(2)} - ${zoneStart.toFixed(2)}]` });
        }
        zoneHit = true;
      }

      const canEnter = !traded && barCloseHHMM < cfg.lastEntry && positionSize === 0;
      if (close < zoneFloor) {
        phase = 5;
        events.push({ barIndex, date: bar.date, type: "DEAD", detail: `Closed below ${cfg.zoneEndFib} fib floor (${zoneFloor.toFixed(2)})` });
      } else if (canEnter && barIndex - breakoutBar >= 2 && isMorningStar786(candles, barIndex)) {
        const starLow = Math.min(candles[barIndex - 2].low, candles[barIndex - 1].low, low);
        const retrStar = legRange > 0 ? (p2 - starLow) / legRange : 0;
        const in0786Band = retrStar >= nearMin && retrStar <= nearMax;
        const legPct = p1 > 0 ? (legRange / p1) * 100 : 0;
        const breadth = niftyBreadthByTime ? (niftyBreadthByTime.get(bar.date) ?? 0.5) : 0.5;

        if (in0786Band && legPct <= maxLegPct && breadth >= minBreadth) {
          const sl = roundToMintick(starLow - cfg.slBuffer, mintick);
          const estEntry = close + mintick;
          const estExit = sl - mintick;
          const rps = (estEntry - estExit) * cfg.pointValue + (estEntry + estExit) * cfg.pointValue * commRate;
          const qty = rps > 0 ? Math.floor(cfg.riskPerTrade / rps) : 0;

          if (sl < close && qty >= 1) {
            initialSLPrice = sl;
            slPrice = sl;
            const fillPrice = roundToMintick(close + cfg.slippageTicks * mintick, mintick);
            positionSize = qty;
            positionAvgPrice = fillPrice;
            traded = true;
            phase = 5;
            enteredThisBar = true;
            const entryBrokerage = fillPrice * qty * cfg.pointValue * commRate;
            activeTrade = {
              symbol,
              entryTime: bar.date,
              entryBarIndex: barIndex,
              entryPrice: fillPrice,
              signalClose: close,
              qty,
              initialSL: sl,
              slPrice: sl,
              initialRisk: Number((fillPrice - sl).toFixed(4)),
              p1,
              p2,
              zoneStart: Number(zoneStart.toFixed(2)),
              zoneFloor: Number(zoneFloor.toFixed(2)),
              referenceLow: starLow,
              fibSLRatio: Number(retrStar.toFixed(3)),
              achievedR: 0,
              lockedR: null,
              entryBrokerage: Number(entryBrokerage.toFixed(2)),
              exitTime: null,
              exitPrice: null,
              exitReason: null,
              grossPnl: 0,
              commission: Number(entryBrokerage.toFixed(2)),
              netPnl: Number((-entryBrokerage).toFixed(2)),
              status: "OPEN",
            };
            trades.push(activeTrade);
            events.push({
              barIndex,
              date: bar.date,
              type: "ENTRY_LONG",
              detail: `MORNING STAR ~0.786 (${retrStar.toFixed(3)}) LONG ${qty} @ ${fillPrice} | Star SL=${sl}`,
            });
          }
        }
      } else if (high > p2) {
        if (cfg.extendP2) {
          p2 = high;
          zoneHit = false;
        } else {
          phase = 5;
        }
      }
    }

    if (positionSize > 0 && !enteredThisBar && initialSLPrice !== null) {
      const entryPrice = positionAvgPrice;
      const initialRisk = entryPrice - initialSLPrice;
      if (initialRisk > 0) {
        const achievedR = (high - entryPrice) / initialRisk;
        activeTrade.achievedR = Number(Math.max(activeTrade.achievedR, achievedR).toFixed(2));
        let lockedR = null;
        if (achievedR >= 1.5) lockedR = 0.0;
        if (achievedR >= 2.0) lockedR = Math.floor(achievedR) - 1.0;
        if (lockedR !== null) {
          const newSL = roundToMintick(entryPrice + lockedR * initialRisk, mintick);
          if (newSL > slPrice) {
            slPrice = newSL;
            activeTrade.slPrice = slPrice;
            activeTrade.lockedR = lockedR;
            events.push({
              barIndex,
              date: bar.date,
              type: "TRAIL_UP",
              detail: `Trailing SL moved to ${slPrice} (${lockedR}R locked)`,
            });
          }
        }
      }
      if (barCloseHHMM >= cfg.squareOff && positionSize > 0) {
        closeTrade(roundToMintick(close - cfg.slippageTicks * mintick, mintick), bar.date, "Square-off");
      }
    }

    barStates.push({
      barIndex,
      date: bar.date,
      phase,
      p1,
      p2,
      zoneStart: p1 !== null && p2 !== null ? p2 - nearMin * (p2 - p1) : null,
      zoneEnd: p1 !== null && p2 !== null ? p2 - cfg.zoneEndFib * (p2 - p1) : null,
      zoneHit,
      slPrice: positionSize > 0 ? slPrice : null,
      entryPrice: positionSize > 0 ? positionAvgPrice : null,
    });
  }

  const lastCandle = candles[candles.length - 1] || null;
  if (activeTrade && activeTrade.status === "OPEN" && lastCandle) {
    updateOpenTradeMark(activeTrade, lastCandle.close, cfg);
  }
  const lastState = barStates[barStates.length - 1] || {
    phase: 0, p1: null, p2: null, zoneStart: null, zoneEnd: null, zoneHit: false,
  };
  return {
    symbol,
    candleCount: candles.length,
    lastBar: lastCandle,
    phase: lastState.phase,
    phaseLabel: PHASE_LABELS[lastState.phase] || "Unknown",
    momHigh, momLow, momBars, consBars,
    p1: lastState.p1,
    p2: lastState.p2,
    zoneStart: lastState.zoneStart,
    zoneEnd: lastState.zoneEnd,
    zoneHit: lastState.zoneHit,
    inTrade: Boolean(activeTrade && activeTrade.status === "OPEN"),
    traded,
    activeTrade,
    trades,
    events,
    tickSize: mintick,
    barStates,
  };
}

/**
 * Evaluate a symbol under the selected variation.
 * "original" runs src/strategy.mjs untouched; other presets apply config patches / filters.
 */
export function evaluateVariationStrategy(symbol, candles, options = {}) {
  const variation = getVariation(options.variationId || "original");
  const baseConfig = options.config || {};
  const effectiveCfg = getEffectiveConfig(baseConfig, variation.id);

  if (variation.id === "original") {
    return evaluateSymbolStrategy(symbol, candles, {
      config: effectiveCfg,
      tickSize: options.tickSize,
    });
  }

  if (variation.patternMode === "morning_star_786") {
    const mintick = options.tickSize > 0 ? options.tickSize : 0.05;
    return evaluateMorningStar786(
      symbol,
      candles,
      effectiveCfg,
      mintick,
      variation.filters,
      options.niftyBreadthByTime || null,
    );
  }

  const res = evaluateSymbolStrategy(symbol, candles, {
    config: effectiveCfg,
    tickSize: options.tickSize,
  });

  if (!variation.filters || res.trades.length === 0) {
    return res;
  }

  const { maxLegPct = Infinity, minBreadth = 0 } = variation.filters;
  const breadthMap = options.niftyBreadthByTime;
  const kept = [];
  const rejectedReasons = [];

  for (const t of res.trades) {
    const legPct = t.p1 > 0 ? ((t.p2 - t.p1) / t.p1) * 100 : 0;
    const breadth = breadthMap ? (breadthMap.get(t.entryTime) ?? 0.5) : 0.5;
    if (legPct > maxLegPct) {
      rejectedReasons.push(`Skipped ${symbol}: Leg ${legPct.toFixed(2)}% > max ${maxLegPct}%`);
    } else if (breadth < minBreadth) {
      rejectedReasons.push(`Skipped ${symbol}: Nifty50 breadth ${(breadth * 100).toFixed(0)}% < ${(minBreadth * 100).toFixed(0)}%`);
    } else {
      kept.push(t);
    }
  }

  if (kept.length === res.trades.length) {
    return res;
  }

  // Clean out rejected trade markers/lines so chart & feed accurately reflect skipped entry
  const cleanedEvents = res.events.filter(
    (ev) => !["ENTRY_LONG", "TRAIL_UP", "EXIT"].includes(ev.type),
  );
  for (const msg of rejectedReasons) {
    cleanedEvents.push({
      barIndex: res.trades[0]?.entryBarIndex ?? 0,
      date: res.trades[0]?.entryTime ?? res.lastBar?.date ?? "",
      type: "FILTERED_OUT",
      detail: msg,
    });
  }
  const cleanedBarStates = res.barStates.map((bs) => ({
    ...bs,
    slPrice: null,
    entryPrice: null,
  }));

  return {
    ...res,
    inTrade: false,
    traded: false,
    activeTrade: null,
    trades: kept,
    events: cleanedEvents,
    barStates: cleanedBarStates,
  };
}
