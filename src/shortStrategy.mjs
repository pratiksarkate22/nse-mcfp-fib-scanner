/**
 * Exact 1:1 INVERSE (SHORT-side) port of MCFP FibSL:
 * "NSE 5m Momentum-Consolidation Fib Pullback (Short) - Fib SL + Dynamic Trail"
 */
import {
  DEFAULT_CONFIG,
  PHASE_LABELS,
  fibSLRatio,
  roundToMintick,
  parseISTBarTimes,
} from "./strategy.mjs";

export const SHORT_PHASE_LABELS = {
  0: "Waiting Open",
  1: "Down Momentum",
  2: "Consolidation",
  3: "Post-Breakdown Run",
  4: "Fib Bounce Zone",
  5: "Finished / Dead",
};

/**
 * Evaluate the Short-side MCFP FibSL strategy over sorted 5m candles for a single symbol.
 * Exact inverse of evaluateSymbolStrategy() in src/strategy.mjs.
 */
export function evaluateShortSymbolStrategy(symbol, candles, options = {}) {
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

  let positionSize = 0;
  let positionAvgPrice = null;
  let activeTrade = null;

  const trades = [];
  const events = [];
  const barStates = [];

  function closeTrade(exitPrice, exitTime, reason) {
    if (!activeTrade || positionSize <= 0) return;
    const commissionRate = cfg.commissionPct / 100.0;
    const exitCommission = exitPrice * positionSize * cfg.pointValue * commissionRate;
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

    // Prevent cross-day carry-over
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

    // 1. Intrabar stop-loss check for open SHORT position (price rising hits SL)
    if (positionSize > 0 && slPrice !== null) {
      if (open >= slPrice) {
        const exitPrice = roundToMintick(open + cfg.slippageTicks * mintick, mintick);
        closeTrade(exitPrice, bar.date, "Stop Loss (Gap)");
      } else if (high >= slPrice) {
        const exitPrice = roundToMintick(slPrice + cfg.slippageTicks * mintick, mintick);
        closeTrade(
          exitPrice,
          bar.date,
          activeTrade && slPrice < initialSLPrice ? "Trailing SL" : "Initial SL",
        );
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
      events.push({
        barIndex,
        date: bar.date,
        type: "OPEN_BAR",
        side: "SHORT",
        detail: `9:15 Down Mom range [${low} - ${high}]`,
      });
    }

    // ── PHASE 1: INITIAL DOWNWARD MOMENTUM ──
    if (ph === 1 && !isOpenBar) {
      if (low < momLow) {
        if (momBars < cfg.maxMomBars) {
          momLow = low;
          momHigh = Math.max(momHigh, high);
          momBars += 1;
        } else {
          phase = 5;
          events.push({
            barIndex,
            date: bar.date,
            type: "DEAD",
            side: "SHORT",
            detail: `Down momentum exceeded maxMomBars (${cfg.maxMomBars})`,
          });
        }
      } else {
        phase = 2;
        consBars = 0;
        events.push({
          barIndex,
          date: bar.date,
          type: "PHASE_2",
          side: "SHORT",
          detail: `Consolidation started (Mom ${momLow}-${momHigh}, ${momBars} bars)`,
        });
      }
    }

    // ── PHASE 2: CONSOLIDATION ──
    if (phase === 2 && !isOpenBar) {
      const depthLimit = momLow + cfg.maxConsRetr * (momHigh - momLow);
      const consHighNow = Math.max(consHigh ?? high, high);

      if (consHighNow > depthLimit) {
        phase = 5;
        events.push({
          barIndex,
          date: bar.date,
          type: "DEAD",
          side: "SHORT",
          detail: `Consolidation retraced above ${(cfg.maxConsRetr * 100).toFixed(0)}% limit (${depthLimit.toFixed(2)})`,
        });
      } else {
        const breakLevel = cfg.useMomHighForP1
          ? Math.min(consLow ?? low, momLow)
          : consLow;

        const isBreak = consBars >= cfg.minConsBars && breakLevel !== null && close < breakLevel;

        if (isBreak) {
          p1 = breakLevel;
          p2 = low;
          breakoutBar = barIndex;
          phase = 3;
          events.push({
            barIndex,
            date: bar.date,
            type: "BREAKOUT",
            side: "SHORT",
            detail: `SHORT P1 break at ${p1}, initial P2=${p2}`,
          });
        } else {
          consLow = Math.min(consLow ?? low, low);
          consHigh = consHighNow;
          consBars += 1;

          if (consBars > cfg.maxConsBars) {
            phase = 5;
            events.push({
              barIndex,
              date: bar.date,
              type: "DEAD",
              side: "SHORT",
              detail: `Consolidation exceeded maxConsBars (${cfg.maxConsBars})`,
            });
          }
        }
      }
    }

    // ── PHASE 3: POST-BREAKDOWN RUN ──
    if (ph === 3) {
      if (low < p2) {
        p2 = low;
      } else {
        phase = 4;
        events.push({
          barIndex,
          date: bar.date,
          type: "PHASE_4",
          side: "SHORT",
          detail: `Bounce pullback started (P1=${p1}, P2=${p2})`,
        });
      }
    }

    // ── PHASE 4: FIBONACCI BOUNCE PULLBACK ──
    let zoneStart = null;
    let zoneCeil = null;
    if (phase === 4 && !isOpenBar) {
      const legRange = p1 - p2; // > 0 for downward leg
      zoneStart = p2 + cfg.zoneStartFib * legRange;
      zoneCeil = p2 + cfg.zoneEndFib * legRange;

      if (high >= zoneStart) {
        if (!zoneHit) {
          events.push({
            barIndex,
            date: bar.date,
            type: "ZONE_HIT",
            side: "SHORT",
            detail: `Entered SHORT Fib bounce zone [${zoneStart.toFixed(2)} - ${zoneCeil.toFixed(2)}]`,
          });
        }
        zoneHit = true;
      }

      const canEnter = !traded && barCloseHHMM < cfg.lastEntry && positionSize === 0;

      if (close > zoneCeil) {
        phase = 5;
        events.push({
          barIndex,
          date: bar.date,
          type: "DEAD",
          side: "SHORT",
          detail: `Closed above ${cfg.zoneEndFib} fib ceiling (${zoneCeil.toFixed(2)})`,
        });
      } else if (zoneHit && close < open && canEnter) {
        // Search backward for nearest higher high, excluding breakdown candle
        let referenceHigh = null;
        const eligibleBars = barIndex - breakoutBar - 1;
        if (eligibleBars > 0) {
          for (let offset = 1; offset <= eligibleBars; offset++) {
            if (candles[barIndex - offset].high > high) {
              referenceHigh = candles[barIndex - offset].high;
              break;
            }
          }
        }

        if (referenceHigh === null) {
          phase = 5;
          events.push({
            barIndex,
            date: bar.date,
            type: "DEAD",
            side: "SHORT",
            detail: "Bearish reversal in zone but no prior higher referenceHigh found",
          });
        } else {
          const retrHigh = legRange > 0 ? (referenceHigh - p2) / legRange : 1.0;
          const fibR = fibSLRatio(retrHigh);
          const slBase = cfg.useFibSL && fibR !== null ? p2 + fibR * legRange : referenceHigh;
          const sl = roundToMintick(slBase + cfg.slBuffer, mintick);

          const estimatedEntry = close - mintick;
          const estimatedExit = sl + mintick;
          const commissionRate = cfg.commissionPct / 100.0;

          const priceRisk = estimatedExit - estimatedEntry;
          const brokeragePerShare = (estimatedEntry + estimatedExit) * cfg.pointValue * commissionRate;
          const riskPerShare = priceRisk * cfg.pointValue + brokeragePerShare;

          const qty = riskPerShare > 0 ? Math.floor(cfg.riskPerTrade / riskPerShare) : 0;

          if (sl > close && qty >= 1) {
            initialSLPrice = sl;
            slPrice = sl;
            const fillPrice = roundToMintick(close - cfg.slippageTicks * mintick, mintick);

            positionSize = qty;
            positionAvgPrice = fillPrice;
            traded = true;
            phase = 5;
            enteredThisBar = true;

            const entryBrokerage = fillPrice * qty * cfg.pointValue * commissionRate;
            activeTrade = {
              symbol,
              side: "SHORT",
              entryTime: bar.date,
              entryBarIndex: barIndex,
              entryPrice: fillPrice,
              signalClose: close,
              qty,
              initialSL: sl,
              slPrice: sl,
              initialRisk: Number((sl - fillPrice).toFixed(4)),
              p1,
              p2,
              zoneStart: Number(zoneStart.toFixed(2)),
              zoneFloor: Number(zoneCeil.toFixed(2)),
              referenceHigh,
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
              type: "ENTRY_SHORT",
              side: "SHORT",
              detail: `SHORT ${qty} @ ${fillPrice} | SL=${sl} (fib ${fibR ?? "raw"}) | Risk=${(sl - fillPrice).toFixed(2)}/sh`,
            });
          } else {
            events.push({
              barIndex,
              date: bar.date,
              type: "ENTRY_SKIPPED",
              side: "SHORT",
              detail: `Signal valid but qty=${qty} or sl(${sl}) <= close(${close})`,
            });
          }
        }
      } else if (low < p2) {
        if (cfg.extendP2) {
          p2 = low;
          zoneHit = false;
        } else {
          phase = 5;
          events.push({
            barIndex,
            date: bar.date,
            type: "DEAD",
            side: "SHORT",
            detail: `New low ${low} < P2 with extendP2=false`,
          });
        }
      }
    }

    // ── DYNAMIC R-MULTIPLE TRAILING STOP (SHORT) & SQUARE-OFF ──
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
            slPrice = newSL;
            activeTrade.slPrice = slPrice;
            activeTrade.lockedR = lockedR;
            events.push({
              barIndex,
              date: bar.date,
              type: "TRAIL_DOWN",
              side: "SHORT",
              detail: `Trailing SL moved down to ${slPrice} (${lockedR}R locked, low=${low} = ${achievedR.toFixed(2)}R)`,
            });
          }
        }
      }

      if (barCloseHHMM >= cfg.squareOff && positionSize > 0) {
        const exitPrice = roundToMintick(close + cfg.slippageTicks * mintick, mintick);
        closeTrade(exitPrice, bar.date, "Square-off");
      }
    }

    const plotZoneStart = p1 !== null && p2 !== null ? p2 + cfg.zoneStartFib * (p1 - p2) : null;
    const plotZoneEnd = p1 !== null && p2 !== null ? p2 + cfg.zoneEndFib * (p1 - p2) : null;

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

  const lastCandle = candles[candles.length - 1] || null;
  if (activeTrade && activeTrade.status === "OPEN" && lastCandle) {
    updateOpenShortTradeMark(activeTrade, lastCandle.close, cfg);
  }

  const lastState = barStates[barStates.length - 1] || {
    phase: 0,
    p1: null,
    p2: null,
    zoneStart: null,
    zoneEnd: null,
    zoneHit: false,
  };

  return {
    symbol,
    side: "SHORT",
    candleCount: candles.length,
    lastBar: lastCandle,
    phase: lastState.phase,
    phaseLabel: SHORT_PHASE_LABELS[lastState.phase] || PHASE_LABELS[lastState.phase] || "Unknown",
    momHigh,
    momLow,
    momBars,
    consBars,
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

export function updateOpenShortTradeMark(trade, ltp, config = DEFAULT_CONFIG) {
  if (!trade || trade.status !== "OPEN" || !Number.isFinite(ltp) || ltp <= 0) return trade;
  const commissionRate = (config.commissionPct ?? 0.03) / 100.0;
  const pointValue = config.pointValue ?? 1;
  const grossPnl = (trade.entryPrice - ltp) * trade.qty * pointValue;
  const estExitComm = ltp * trade.qty * pointValue * commissionRate;
  const totalComm = trade.entryBrokerage + estExitComm;
  const netPnl = grossPnl - totalComm;
  const risk = trade.initialSL - trade.entryPrice;
  trade.ltp = ltp;
  trade.grossPnl = Number(grossPnl.toFixed(2));
  trade.commission = Number(totalComm.toFixed(2));
  trade.netPnl = Number(netPnl.toFixed(2));
  trade.liveR = risk > 0 ? Number(((trade.entryPrice - ltp) / risk).toFixed(2)) : 0;
  return trade;
}
