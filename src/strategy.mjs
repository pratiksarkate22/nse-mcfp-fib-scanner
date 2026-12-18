/**
 * Exact 1:1 port of Pine Script v6:
 * "NSE 5m Momentum-Consolidation Fib Pullback (Long) - Fib SL + Dynamic Trail" (MCFP FibSL)
 */

export const DEFAULT_CONFIG = {
  riskPerTrade: 500.0,
  useFibSL: true,
  slBuffer: 0.0,
  maxMomBars: 3,
  maxConsRetr: 0.6,
  minConsBars: 1,
  maxConsBars: 12,
  useMomHighForP1: true,
  zoneStartFib: 0.5,
  zoneEndFib: 0.786,
  extendP2: true,
  lastEntry: 1200,
  squareOff: 1500,
  commissionPct: 0.03,
  slippageTicks: 1,
  pointValue: 1,
};

export const PHASE_LABELS = {
  0: "Waiting Open",
  1: "Initial Momentum",
  2: "Consolidation",
  3: "Post-Breakout Run",
  4: "Fib Pullback Zone",
  5: "Finished / Dead",
};

export function roundToMintick(value, mintick) {
  if (!Number.isFinite(value)) return value;
  const tick = mintick > 0 ? mintick : 0.05;
  const rounded = Math.round(value / tick) * tick;
  return Number(rounded.toFixed(6));
}

export function fibSLRatio(retr) {
  if (retr <= 0.236) return 0.236;
  if (retr <= 0.382) return 0.382;
  if (retr <= 0.5) return 0.5;
  if (retr <= 0.618) return 0.618;
  if (retr <= 0.786) return 0.786;
  if (retr <= 1.0) return 1.0;
  return null;
}

/**
 * Parse IST bar open & close HHMM from ISO timestamp like "2026-12-18T09:15:00+05:30"
 * or Date/epoch. Assumes 5-minute candle close = open + 5m.
 */
export function parseISTBarTimes(dateStr) {
  // Fast deterministic parse for "+05:30" ISO strings returned by Kite
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(dateStr || "");
  if (match) {
    const dateKey = match[1];
    const h = Number(match[2]);
    const m = Number(match[3]);
    const hhmm = h * 100 + m;
    const totalCloseMin = h * 60 + m + 5;
    const ch = Math.floor(totalCloseMin / 60);
    const cm = totalCloseMin % 60;
    const barCloseHHMM = ch * 100 + cm;
    return { dateKey, hhmm, barCloseHHMM };
  }
  const d = new Date(dateStr);
  // Convert to IST (+05:30)
  const ist = new Date(d.getTime() + 330 * 60 * 1000);
  const dateKey = ist.toISOString().slice(0, 10);
  const h = ist.getUTCHours();
  const m = ist.getUTCMinutes();
  const hhmm = h * 100 + m;
  const closeIst = new Date(ist.getTime() + 5 * 60 * 1000);
  const barCloseHHMM = closeIst.getUTCHours() * 100 + closeIst.getUTCMinutes();
  return { dateKey, hhmm, barCloseHHMM };
}

/**
 * Evaluate the MCFP FibSL strategy over a sorted list of 5-minute candles for a single symbol.
 * Each candle: { date, open, high, low, close, volume }
 */
export function evaluateSymbolStrategy(symbol, candles, options = {}) {
  const cfg = { ...DEFAULT_CONFIG, ...options.config };
  const mintick = options.tickSize > 0 ? options.tickSize : 0.05;

  if (cfg.zoneEndFib <= cfg.zoneStartFib) {
    throw new Error("Entry zone end must be deeper than entry zone start.");
  }

  let phase = 0;
  let currentDate = null;

  let momHigh = null;
  let momLow = null;
  let momBars = 0;

  let consHigh = null;
  let consLow = null;
  let consBars = 0;

  let p1 = null;
  let p2 = null;
  let breakoutBar = null;

  let zoneHit = false;
  let traded = false;

  let slPrice = null;
  let initialSLPrice = null;

  // Simulated position state (mirrors TradingView strategy.* state)
  let positionSize = 0;
  let positionAvgPrice = null;
  let activeTrade = null;

  const trades = [];
  const events = [];
  const barStates = [];

  for (let barIndex = 0; barIndex < candles.length; barIndex++) {
    const bar = candles[barIndex];
    const { open, high, low, close } = bar;
    const { dateKey, hhmm, barCloseHHMM } = parseISTBarTimes(bar.date);

    // Prevent cross-day carry-over if multi-day candles are supplied without 09:15 open
    if (currentDate !== null && dateKey !== currentDate) {
      if (positionSize > 0 && activeTrade) {
        const prevBar = candles[barIndex - 1];
        closeTrade(prevBar.close, prevBar.date, "Day End");
      }
      phase = 0;
      momHigh = null;
      momLow = null;
      momBars = 0;
      consHigh = null;
      consLow = null;
      consBars = 0;
      p1 = null;
      p2 = null;
      breakoutBar = null;
      zoneHit = false;
      traded = false;
      slPrice = null;
      initialSLPrice = null;
    }
    currentDate = dateKey;

    // 1. Intrabar stop-loss check for open position from previous bar
    if (positionSize > 0 && slPrice !== null) {
      if (open <= slPrice) {
        const exitPrice = roundToMintick(open - cfg.slippageTicks * mintick, mintick);
        closeTrade(exitPrice, bar.date, "Stop Loss (Gap)");
      } else if (low <= slPrice) {
        const exitPrice = roundToMintick(slPrice - cfg.slippageTicks * mintick, mintick);
        closeTrade(exitPrice, bar.date, activeTrade && slPrice > initialSLPrice ? "Trailing SL" : "Initial SL");
      }
    }

    const isOpenBar = hhmm === 915;
    const ph = phase;
    let enteredThisBar = false;

    // ── DAILY RESET ──
    if (isOpenBar) {
      phase = 1;
      momHigh = high;
      momLow = low;
      momBars = 1;

      consHigh = null;
      consLow = null;
      consBars = 0;

      p1 = null;
      p2 = null;
      breakoutBar = null;

      zoneHit = false;
      traded = false;
      events.push({ barIndex, date: bar.date, type: "OPEN_BAR", detail: `9:15 Mom range [${low} - ${high}]` });
    }

    // ── PHASE 1: INITIAL MOMENTUM ──
    if (ph === 1 && !isOpenBar) {
      if (high > momHigh) {
        if (momBars < cfg.maxMomBars) {
          momHigh = high;
          momLow = Math.min(momLow, low);
          momBars += 1;
        } else {
          phase = 5;
          events.push({ barIndex, date: bar.date, type: "DEAD", detail: `Momentum exceeded maxMomBars (${cfg.maxMomBars})` });
        }
      } else {
        phase = 2;
        consBars = 0;
        events.push({ barIndex, date: bar.date, type: "PHASE_2", detail: `Consolidation started (Mom ${momLow}-${momHigh}, ${momBars} bars)` });
      }
    }

    // ── PHASE 2: CONSOLIDATION ──
    if (phase === 2 && !isOpenBar) {
      const depthLimit = momHigh - cfg.maxConsRetr * (momHigh - momLow);
      const consLowNow = Math.min(consLow ?? low, low);

      if (consLowNow < depthLimit) {
        phase = 5;
        events.push({ barIndex, date: bar.date, type: "DEAD", detail: `Consolidation retraced below ${(cfg.maxConsRetr * 100).toFixed(0)}% limit (${depthLimit.toFixed(2)})` });
      } else {
        const breakLevel = cfg.useMomHighForP1
          ? Math.max(consHigh ?? high, momHigh)
          : consHigh;

        const isBreak = consBars >= cfg.minConsBars && breakLevel !== null && close > breakLevel;

        if (isBreak) {
          p1 = breakLevel;
          p2 = high;
          breakoutBar = barIndex;
          phase = 3;
          events.push({ barIndex, date: bar.date, type: "BREAKOUT", detail: `P1 break at ${p1}, initial P2=${p2}` });
        } else {
          consHigh = Math.max(consHigh ?? high, high);
          consLow = consLowNow;
          consBars += 1;

          if (consBars > cfg.maxConsBars) {
            phase = 5;
            events.push({ barIndex, date: bar.date, type: "DEAD", detail: `Consolidation exceeded maxConsBars (${cfg.maxConsBars})` });
          }
        }
      }
    }

    // ── PHASE 3: RUN AFTER P1 BREAK ──
    if (ph === 3) {
      if (high > p2) {
        p2 = high;
      } else {
        phase = 4;
        events.push({ barIndex, date: bar.date, type: "PHASE_4", detail: `Pullback phase started (P1=${p1}, P2=${p2})` });
      }
    }

    // ── PHASE 4: FIBONACCI PULLBACK ──
    let zoneStart = null;
    let zoneFloor = null;
    if (phase === 4 && !isOpenBar) {
      const legRange = p2 - p1;
      zoneStart = p2 - cfg.zoneStartFib * legRange;
      zoneFloor = p2 - cfg.zoneEndFib * legRange;

      if (low <= zoneStart) {
        if (!zoneHit) {
          events.push({ barIndex, date: bar.date, type: "ZONE_HIT", detail: `Entered Fib zone [${zoneFloor.toFixed(2)} - ${zoneStart.toFixed(2)}]` });
        }
        zoneHit = true;
      }

      const canEnter = !traded && barCloseHHMM < cfg.lastEntry && positionSize === 0;

      if (close < zoneFloor) {
        phase = 5;
        events.push({ barIndex, date: bar.date, type: "DEAD", detail: `Closed below ${cfg.zoneEndFib} fib floor (${zoneFloor.toFixed(2)})` });
      } else if (zoneHit && close > open && canEnter) {
        // Search backward for nearest lower low, excluding breakout candle
        let referenceLow = null;
        const eligibleBars = barIndex - breakoutBar - 1;
        if (eligibleBars > 0) {
          for (let offset = 1; offset <= eligibleBars; offset++) {
            if (candles[barIndex - offset].low < low) {
              referenceLow = candles[barIndex - offset].low;
              break;
            }
          }
        }

        if (referenceLow === null) {
          phase = 5;
          events.push({ barIndex, date: bar.date, type: "DEAD", detail: "Bullish reversal in zone but no prior lower referenceLow found" });
        } else {
          const retrLow = legRange > 0 ? (p2 - referenceLow) / legRange : 1.0;
          const fibR = fibSLRatio(retrLow);
          const slBase = cfg.useFibSL && fibR !== null ? p2 - fibR * legRange : referenceLow;
          const sl = roundToMintick(slBase - cfg.slBuffer, mintick);

          const estimatedEntry = close + mintick;
          const estimatedExit = sl - mintick;
          const commissionRate = cfg.commissionPct / 100.0;

          const priceRisk = estimatedEntry - estimatedExit;
          const brokeragePerShare = (estimatedEntry + estimatedExit) * cfg.pointValue * commissionRate;
          const riskPerShare = priceRisk * cfg.pointValue + brokeragePerShare;

          const qty = riskPerShare > 0 ? Math.floor(cfg.riskPerTrade / riskPerShare) : 0;

          if (sl < close && qty >= 1) {
            initialSLPrice = sl;
            slPrice = sl;
            const fillPrice = roundToMintick(close + cfg.slippageTicks * mintick, mintick);

            positionSize = qty;
            positionAvgPrice = fillPrice;
            traded = true;
            phase = 5;
            enteredThisBar = true;

            const entryBrokerage = fillPrice * qty * cfg.pointValue * commissionRate;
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
              referenceLow,
              fibSLRatio: fibR,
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
              detail: `LONG ${qty} @ ${fillPrice} | SL=${sl} (fib ${fibR ?? "raw"}) | Risk=${(fillPrice - sl).toFixed(2)}/sh`,
            });
          } else {
            events.push({
              barIndex,
              date: bar.date,
              type: "ENTRY_SKIPPED",
              detail: `Signal valid but qty=${qty} or sl(${sl}) >= close(${close})`,
            });
          }
        }
      } else if (high > p2) {
        if (cfg.extendP2) {
          p2 = high;
          zoneHit = false;
        } else {
          phase = 5;
          events.push({ barIndex, date: bar.date, type: "DEAD", detail: `New high ${high} > P2 with extendP2=false` });
        }
      }
    }

    // ── DYNAMIC R-MULTIPLE TRAILING STOP & SQUARE-OFF (runs on bars AFTER entry fill) ──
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
              detail: `Trailing SL moved to ${slPrice} (${lockedR}R locked, high=${high} = ${achievedR.toFixed(2)}R)`,
            });
          }
        }
      }

      if (barCloseHHMM >= cfg.squareOff && positionSize > 0) {
        const exitPrice = roundToMintick(close - cfg.slippageTicks * mintick, mintick);
        closeTrade(exitPrice, bar.date, "Square-off");
      }
    }

    // Recompute live zone levels for plotting even in phase 3/4
    const plotZoneStart = p1 !== null && p2 !== null ? p2 - cfg.zoneStartFib * (p2 - p1) : null;
    const plotZoneEnd = p1 !== null && p2 !== null ? p2 - cfg.zoneEndFib * (p2 - p1) : null;

    barStates.push({
      barIndex,
      date: bar.date,
      phase,
      p1,
      p2,
      zoneStart: plotZoneStart,
      zoneEnd: plotZoneEnd,
      zoneHit,
      slPrice: positionSize > 0 ? slPrice : null,
      entryPrice: positionSize > 0 ? positionAvgPrice : null,
    });
  }

  // Update unrealized PnL for any still-open trade using the latest candle's close
  const lastCandle = candles[candles.length - 1] || null;
  if (activeTrade && activeTrade.status === "OPEN" && lastCandle) {
    updateOpenTradeMark(activeTrade, lastCandle.close, cfg);
  }

  function closeTrade(exitPrice, exitTime, reason) {
    if (!activeTrade || positionSize <= 0) return;
    const commissionRate = cfg.commissionPct / 100.0;
    const exitCommission = exitPrice * positionSize * cfg.pointValue * commissionRate;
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

  const lastState = barStates[barStates.length - 1] || {
    phase: 0,
    p1: null,
    p2: null,
    zoneStart: null,
    zoneEnd: null,
    zoneHit: false,
    slPrice: null,
    entryPrice: null,
  };

  return {
    symbol,
    tickSize: mintick,
    candleCount: candles.length,
    lastBar: lastCandle,
    phase: lastState.phase,
    phaseLabel: PHASE_LABELS[lastState.phase] || "Unknown",
    momHigh,
    momLow,
    momBars,
    consHigh,
    consLow,
    consBars,
    p1,
    p2,
    zoneStart: lastState.zoneStart,
    zoneEnd: lastState.zoneEnd,
    zoneHit,
    traded,
    inTrade: positionSize > 0,
    activeTrade: trades.find((t) => t.status === "OPEN") || null,
    trades,
    events,
    barStates,
  };
}

export function updateOpenTradeMark(trade, ltp, cfg = DEFAULT_CONFIG) {
  if (!trade || trade.status !== "OPEN" || !Number.isFinite(ltp)) return trade;
  const commissionRate = cfg.commissionPct / 100.0;
  const estExitComm = ltp * trade.qty * cfg.pointValue * commissionRate;
  const grossPnl = (ltp - trade.entryPrice) * trade.qty * cfg.pointValue;
  const netPnl = grossPnl - trade.entryBrokerage - estExitComm;
  const liveR = trade.initialRisk > 0 ? (ltp - trade.entryPrice) / trade.initialRisk : 0;
  trade.ltp = ltp;
  trade.liveR = Number(liveR.toFixed(2));
  trade.grossPnl = Number(grossPnl.toFixed(2));
  trade.commission = Number((trade.entryBrokerage + estExitComm).toFixed(2));
  trade.netPnl = Number(netPnl.toFixed(2));
  return trade;
}
