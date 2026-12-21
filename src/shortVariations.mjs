/**
 * Short-side variations wrapper mirroring src/variations.mjs (inverse breadth: declining >= minBearBreadth).
 */
import {
  evaluateShortSymbolStrategy,
  updateOpenShortTradeMark,
  SHORT_PHASE_LABELS,
} from "./shortStrategy.mjs";
import { getVariation, getEffectiveConfig } from "./variations.mjs";
import { roundToMintick, parseISTBarTimes } from "./strategy.mjs";

function isEveningStar786(candles, i) {
  if (i < 2) return false;
  const b1 = candles[i - 2]; // Bullish bounce into ~0.786
  const b2 = candles[i - 1]; // Small-body star near top
  const b3 = candles[i];     // Bearish confirmation closing below b1 midpoint
  const body1 = b1.close - b1.open;
  const range1 = b1.high - b1.low;
  const body2 = Math.abs(b2.close - b2.open);
  const body3 = b3.open - b3.close;
  if (body1 <= 0 || body3 <= 0) return false;
  const mid1 = (b1.open + b1.close) / 2;
  const smallStar = body2 <= Math.max(body1 * 0.55, range1 * 0.35) && body2 < body3;
  const confirmC3 = b3.close <= mid1 && b3.close < Math.min(b2.open, b2.close);
  return smallStar && confirmC3;
}

function evaluateEveningStar786(symbol, candles, cfg, mintick, filters, niftyBreadthByTime) {
  const nearMin = filters?.nearMin ?? 0.618;
  const nearMax = filters?.nearMax ?? 0.88;
  const maxLegPct = filters?.maxLegPct ?? 1.5;
  const minBearBreadth = filters?.minBreadth ?? 0.48;

  let phase = 0, currentDate = null;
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
    const grossPnl = (activeTrade.entryPrice - exitPrice) * positionSize * cfg.pointValue;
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
      side: "SHORT",
      detail: `SHORT EXIT (${reason}) @ ${exitPrice} | Net PnL: Rs ${netPnl.toFixed(2)}`,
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
      phase = 0; momHigh = null; momLow = null; momBars = 0;
      consHigh = null; consLow = null; consBars = 0;
      p1 = null; p2 = null; breakoutBar = null;
      zoneHit = false; traded = false; slPrice = null; initialSLPrice = null;
    }
    currentDate = dateKey;

    if (positionSize > 0 && slPrice !== null) {
      if (open >= slPrice) {
        closeTrade(roundToMintick(open + cfg.slippageTicks * mintick, mintick), bar.date, "Stop Loss (Gap)");
      } else if (high >= slPrice) {
        closeTrade(
          roundToMintick(slPrice + cfg.slippageTicks * mintick, mintick),
          bar.date,
          activeTrade && slPrice < initialSLPrice ? "Trailing SL" : "Initial SL",
        );
      }
    }

    const isOpenBar = hhmm === 915;
    const ph = phase;
    let enteredThisBar = false;

    if (isOpenBar) {
      phase = 1; momHigh = high; momLow = low; momBars = 1;
      consHigh = null; consLow = null; consBars = 0;
      p1 = null; p2 = null; breakoutBar = null; zoneHit = false; traded = false;
    }
    if (ph === 1 && !isOpenBar) {
      if (low < momLow) {
        if (momBars < cfg.maxMomBars) { momLow = low; momHigh = Math.max(momHigh, high); momBars += 1; }
        else phase = 5;
      } else { phase = 2; consBars = 0; }
    }
    if (phase === 2 && !isOpenBar) {
      const depthLimit = momLow + cfg.maxConsRetr * (momHigh - momLow);
      const consHighNow = Math.max(consHigh ?? high, high);
      if (consHighNow > depthLimit) phase = 5;
      else {
        const breakLevel = cfg.useMomHighForP1 ? Math.min(consLow ?? low, momLow) : consLow;
        if (consBars >= cfg.minConsBars && breakLevel !== null && close < breakLevel) {
          p1 = breakLevel; p2 = low; breakoutBar = barIndex; phase = 3;
          events.push({ barIndex, date: bar.date, type: "BREAKOUT", side: "SHORT", detail: `SHORT P1 break at ${p1}, initial P2=${p2}` });
        } else {
          consLow = Math.min(consLow ?? low, low);
          consHigh = consHighNow;
          consBars += 1;
          if (consBars > cfg.maxConsBars) phase = 5;
        }
      }
    }
    if (ph === 3) {
      if (low < p2) p2 = low;
      else phase = 4;
    }

    if (phase === 4 && !isOpenBar) {
      const legRange = p1 - p2;
      const zoneStart = p2 + nearMin * legRange;
      const zoneCeil = p2 + cfg.zoneEndFib * legRange;
      if (high >= zoneStart) {
        if (!zoneHit) events.push({ barIndex, date: bar.date, type: "ZONE_HIT", side: "SHORT", detail: `Reached SHORT ~0.786 band [${zoneStart.toFixed(2)} - ${zoneCeil.toFixed(2)}]` });
        zoneHit = true;
      }
      const canEnter = !traded && barCloseHHMM < cfg.lastEntry && positionSize === 0;
      if (close > zoneCeil) {
        phase = 5;
      } else if (canEnter && barIndex - breakoutBar >= 2 && isEveningStar786(candles, barIndex)) {
        const starHigh = Math.max(candles[barIndex - 2].high, candles[barIndex - 1].high, high);
        const retrStar = legRange > 0 ? (starHigh - p2) / legRange : 0;
        const legPct = p1 > 0 ? (legRange / p1) * 100 : 0;
        const bullBreadth = niftyBreadthByTime ? (niftyBreadthByTime.get(bar.date) ?? 0.5) : 0.5;
        const bearBreadth = 1 - bullBreadth;
        if (retrStar >= nearMin && retrStar <= nearMax && legPct <= maxLegPct && bearBreadth >= minBearBreadth) {
          const sl = roundToMintick(starHigh + cfg.slBuffer, mintick);
          const estEntry = close - mintick;
          const estExit = sl + mintick;
          const rps = (estExit - estEntry) * cfg.pointValue + (estEntry + estExit) * cfg.pointValue * commRate;
          const qty = rps > 0 ? Math.floor(cfg.riskPerTrade / rps) : 0;
          if (sl > close && qty >= 1) {
            initialSLPrice = sl;
            slPrice = sl;
            const fillPrice = roundToMintick(close - cfg.slippageTicks * mintick, mintick);
            positionSize = qty; positionAvgPrice = fillPrice; traded = true; phase = 5; enteredThisBar = true;
            const entryBrokerage = fillPrice * qty * cfg.pointValue * commRate;
            activeTrade = {
              symbol, side: "SHORT", entryTime: bar.date, entryBarIndex: barIndex,
              entryPrice: fillPrice, signalClose: close, qty, initialSL: sl, slPrice: sl,
              initialRisk: Number((sl - fillPrice).toFixed(4)), p1, p2,
              zoneStart: Number(zoneStart.toFixed(2)), zoneFloor: Number(zoneCeil.toFixed(2)),
              referenceHigh: starHigh, fibSLRatio: Number(retrStar.toFixed(3)),
              achievedR: 0, lockedR: null, entryBrokerage: Number(entryBrokerage.toFixed(2)),
              exitTime: null, exitPrice: null, exitReason: null, grossPnl: 0,
              commission: Number(entryBrokerage.toFixed(2)), netPnl: Number((-entryBrokerage).toFixed(2)),
              status: "OPEN",
            };
            trades.push(activeTrade);
            events.push({
              barIndex, date: bar.date, type: "ENTRY_SHORT", side: "SHORT",
              detail: `EVENING STAR ~0.786 (${retrStar.toFixed(3)}) SHORT ${qty} @ ${fillPrice} | Star SL=${sl}`,
            });
          }
        }
      } else if (low < p2) {
        if (cfg.extendP2) { p2 = low; zoneHit = false; }
        else phase = 5;
      }
    }

    if (positionSize > 0 && !enteredThisBar && initialSLPrice !== null) {
      const entryPrice = positionAvgPrice;
      const initialRisk = initialSLPrice - entryPrice;
      if (initialRisk > 0) {
        const achievedR = (entryPrice - low) / initialRisk;
        activeTrade.achievedR = Number(Math.max(activeTrade.achievedR, achievedR).toFixed(2));
        let lockedR = null;
        if (achievedR >= 1.5) lockedR = 0.0;
        if (achievedR >= 2.0) lockedR = Math.floor(achievedR) - 1.0;
        if (lockedR !== null) {
          const newSL = roundToMintick(entryPrice - lockedR * initialRisk, mintick);
          if (newSL < slPrice) {
            slPrice = newSL; activeTrade.slPrice = slPrice; activeTrade.lockedR = lockedR;
            events.push({ barIndex, date: bar.date, type: "TRAIL_DOWN", side: "SHORT", detail: `Trailing SL moved down to ${slPrice} (${lockedR}R locked)` });
          }
        }
      }
      if (barCloseHHMM >= cfg.squareOff && positionSize > 0) {
        closeTrade(roundToMintick(close + cfg.slippageTicks * mintick, mintick), bar.date, "Square-off");
      }
    }

    barStates.push({
      barIndex, date: bar.date, phase, p1, p2,
      zoneStart: p1 !== null && p2 !== null ? p2 + nearMin * (p1 - p2) : null,
      zoneEnd: p1 !== null && p2 !== null ? p2 + cfg.zoneEndFib * (p1 - p2) : null,
      zoneHit, slPrice: positionSize > 0 ? slPrice : null, entryPrice: positionSize > 0 ? positionAvgPrice : null,
    });
  }

  const lastCandle = candles[candles.length - 1] || null;
  if (activeTrade && activeTrade.status === "OPEN" && lastCandle) {
    updateOpenShortTradeMark(activeTrade, lastCandle.close, cfg);
  }
  const lastState = barStates[barStates.length - 1] || {
    phase: 0, p1: null, p2: null, zoneStart: null, zoneEnd: null, zoneHit: false,
  };
  return {
    symbol, side: "SHORT", candleCount: candles.length, lastBar: lastCandle,
    phase: lastState.phase, phaseLabel: SHORT_PHASE_LABELS[lastState.phase] || "Unknown",
    momHigh, momLow, momBars, consBars, p1: lastState.p1, p2: lastState.p2,
    zoneStart: lastState.zoneStart, zoneEnd: lastState.zoneEnd, zoneHit: lastState.zoneHit,
    inTrade: Boolean(activeTrade && activeTrade.status === "OPEN"), traded,
    activeTrade, trades, events, tickSize: mintick, barStates,
  };
}

export function evaluateShortVariationStrategy(symbol, candles, options = {}) {
  const variation = getVariation(options.variationId || "original");
  const effectiveCfg = getEffectiveConfig(options.config || {}, variation.id);

  if (variation.id === "original") {
    return evaluateShortSymbolStrategy(symbol, candles, {
      config: effectiveCfg,
      tickSize: options.tickSize,
    });
  }
  if (variation.patternMode === "morning_star_786") {
    const mintick = options.tickSize > 0 ? options.tickSize : 0.05;
    return evaluateEveningStar786(symbol, candles, effectiveCfg, mintick, variation.filters, options.niftyBreadthByTime || null);
  }

  const res = evaluateShortSymbolStrategy(symbol, candles, {
    config: effectiveCfg,
    tickSize: options.tickSize,
  });
  if (!variation.filters || res.trades.length === 0) return res;

  const { maxLegPct = Infinity, minBreadth = 0 } = variation.filters;
  const breadthMap = options.niftyBreadthByTime;
  const kept = [];
  const rejectedReasons = [];

  for (const t of res.trades) {
    const legPct = t.p1 > 0 ? ((t.p1 - t.p2) / t.p1) * 100 : 0;
    const bullBreadth = breadthMap ? (breadthMap.get(t.entryTime) ?? 0.5) : 0.5;
    const bearBreadth = 1 - bullBreadth; // declining Nifty 50 fraction favors SHORTs
    if (legPct > maxLegPct) {
      rejectedReasons.push(`Skipped SHORT ${symbol}: Leg ${legPct.toFixed(2)}% > max ${maxLegPct}%`);
    } else if (bearBreadth < minBreadth) {
      rejectedReasons.push(`Skipped SHORT ${symbol}: Nifty50 bearish breadth ${(bearBreadth * 100).toFixed(0)}% < ${(minBreadth * 100).toFixed(0)}%`);
    } else {
      kept.push(t);
    }
  }

  if (kept.length === res.trades.length) return res;

  const cleanedEvents = res.events.filter((ev) => !["ENTRY_SHORT", "TRAIL_DOWN", "EXIT"].includes(ev.type));
  for (const msg of rejectedReasons) {
    cleanedEvents.push({
      barIndex: res.trades[0]?.entryBarIndex ?? 0,
      date: res.trades[0]?.entryTime ?? res.lastBar?.date ?? "",
      type: "FILTERED_OUT",
      side: "SHORT",
      detail: msg,
    });
  }
  const cleanedBarStates = res.barStates.map((bs) => ({ ...bs, slPrice: null, entryPrice: null }));
  return { ...res, inTrade: false, traded: false, activeTrade: null, trades: kept, events: cleanedEvents, barStates: cleanedBarStates };
}
