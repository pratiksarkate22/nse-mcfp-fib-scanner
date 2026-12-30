import {
  createChart,
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  LineStyle,
  CrosshairMode,
  ColorType,
  createSeriesMarkers,
} from "/vendor/lightweight-charts.mjs";

const PAGE_SIZE = 50;

const state = {
  data: null,
  selectedSymbol: null,
  selectedSymbolDate: null,
  symbolDetail: null,
  phaseTab: "active",
  userPickedTab: false,
  search: "",
  date: "all",
  universe: "nifty500",
  variation: "original",
  showRules: true,
  alertsEnabled: true,
  chartMode: "strategy",
  lastWidgetSymbol: null,
  tradesLimit: PAGE_SIZE,
  scannerLimit: PAGE_SIZE,
  shortTradesLimit: PAGE_SIZE,
  shortScannerLimit: PAGE_SIZE,
  selectedSide: "long",
  shortPhaseTab: "active",
  shortSearch: "",
  tradeFilters: {},
  scannerFilters: {},
  shortTradeFilters: {},
  shortScannerFilters: {},
  tradeSort: { col: null, dir: "desc" },
  scannerSort: { col: null, dir: "asc" },
  shortTradeSort: { col: null, dir: "desc" },
  shortScannerSort: { col: null, dir: "asc" },
};

let stateAbort = null;
let symbolAbort = null;
let filterTimer = null;

const els = {
  dateSelect: document.getElementById("dateSelect"),
  universeSelect: document.getElementById("universeSelect"),
  sseStatus: document.getElementById("sseStatus"),
  kiteStatusBadge: document.getElementById("kiteStatusBadge"),
  kiteLoginBtn: document.getElementById("kiteLoginBtn"),
  kiteStreamBtn: document.getElementById("kiteStreamBtn"),
  kitePollBtn: document.getElementById("kitePollBtn"),
  historySync1dBtn: document.getElementById("historySync1dBtn"),
  historySyncBtn: document.getElementById("historySyncBtn"),
  historySync1mBtn: document.getElementById("historySync1mBtn"),
  historySync100dBtn: document.getElementById("historySync100dBtn"),
  kiteLoginModal: document.getElementById("kiteLoginModal"),
  kiteLoginBackdrop: document.getElementById("kiteLoginBackdrop"),
  closeKiteLoginBtn: document.getElementById("closeKiteLoginBtn"),
  kiteLoginStatusText: document.getElementById("kiteLoginStatusText"),
  copyKiteCmdBtn: document.getElementById("copyKiteCmdBtn"),
  relaunchKiteLoginBtn: document.getElementById("relaunchKiteLoginBtn"),
  checkKiteNowBtn: document.getElementById("checkKiteNowBtn"),
  alertsBtn: document.getElementById("alertsBtn"),
  testAlertBtn: document.getElementById("testAlertBtn"),
  alertToastContainer: document.getElementById("alertToastContainer"),
  refreshBtn: document.getElementById("refreshBtn"),
  configBtn: document.getElementById("configBtn"),
  configModal: document.getElementById("configModal"),
  configBackdrop: document.getElementById("configBackdrop"),
  closeConfigBtn: document.getElementById("closeConfigBtn"),
  configForm: document.getElementById("configForm"),
  kpiLongs: document.getElementById("kpiLongs"),
  kpiLongsMeta: document.getElementById("kpiLongsMeta"),
  kpiPnl: document.getElementById("kpiPnl"),
  kpiPnlMeta: document.getElementById("kpiPnlMeta"),
  kpiPhase4: document.getElementById("kpiPhase4"),
  kpiPhase3: document.getElementById("kpiPhase3"),
  kpiPhase12: document.getElementById("kpiPhase12"),
  kpiPhase12Meta: document.getElementById("kpiPhase12Meta"),
  kpiCoverage: document.getElementById("kpiCoverage"),
  kpiLastSync: document.getElementById("kpiLastSync"),
  tradesBody: document.getElementById("tradesBody"),
  tradesWrap: document.getElementById("tradesWrap"),
  tradesSortRow: document.getElementById("tradesSortRow"),
  tradesFilterRow: document.getElementById("tradesFilterRow"),
  tradesFooter: document.getElementById("tradesFooter"),
  tradesCountInfo: document.getElementById("tradesCountInfo"),
  tradesMoreBtn: document.getElementById("tradesMoreBtn"),
  clearTradeFiltersBtn: document.getElementById("clearTradeFiltersBtn"),
  streamStatus: document.getElementById("streamStatus"),
  scannerBody: document.getElementById("scannerBody"),
  scannerWrap: document.getElementById("scannerWrap"),
  scannerSortRow: document.getElementById("scannerSortRow"),
  scannerFilterRow: document.getElementById("scannerFilterRow"),
  scannerFooter: document.getElementById("scannerFooter"),
  scannerCountInfo: document.getElementById("scannerCountInfo"),
  scannerMoreBtn: document.getElementById("scannerMoreBtn"),
  clearScannerFiltersBtn: document.getElementById("clearScannerFiltersBtn"),
  phaseTabs: document.getElementById("phaseTabs"),
  searchInput: document.getElementById("searchInput"),
  chartTitle: document.getElementById("chartTitle"),
  chartMeta: document.getElementById("chartMeta"),
  chartModeTabs: document.getElementById("chartModeTabs"),
  chartLegendBar: document.getElementById("chartLegendBar"),
  fitChartBtn: document.getElementById("fitChartBtn"),
  chartHud: document.getElementById("chartHud"),
  lwChartContainer: document.getElementById("lwChartContainer"),
  tvWidgetContainer: document.getElementById("tvWidgetContainer"),
  eventsTitle: document.getElementById("eventsTitle"),
  eventsSub: document.getElementById("eventsSub"),
  eventsList: document.getElementById("eventsList"),
  variationTabs: document.getElementById("variationTabs"),
  toggleRulesBtn: document.getElementById("toggleRulesBtn"),
  variationRulesBox: document.getElementById("variationRulesBox"),
  varRuleTitle: document.getElementById("varRuleTitle"),
  varRuleBadge: document.getElementById("varRuleBadge"),
  varRuleSummary: document.getElementById("varRuleSummary"),
  varRuleBacktest: document.getElementById("varRuleBacktest"),
  varRuleGrid: document.getElementById("varRuleGrid"),
  emptyDbBanner: document.getElementById("emptyDbBanner"),
  emptyDbText: document.getElementById("emptyDbText"),
  bannerLoginBtn: document.getElementById("bannerLoginBtn"),
  bannerSync5dBtn: document.getElementById("bannerSync5dBtn"),
  bannerSync1mBtn: document.getElementById("bannerSync1mBtn"),
  // Short side elements
  kpiShorts: document.getElementById("kpiShorts"),
  kpiShortsMeta: document.getElementById("kpiShortsMeta"),
  kpiShortPnl: document.getElementById("kpiShortPnl"),
  kpiShortPnlMeta: document.getElementById("kpiShortPnlMeta"),
  kpiShortPhase4: document.getElementById("kpiShortPhase4"),
  kpiShortPhase3: document.getElementById("kpiShortPhase3"),
  kpiShortPhase12: document.getElementById("kpiShortPhase12"),
  kpiShortPhase12Meta: document.getElementById("kpiShortPhase12Meta"),
  kpiShortZoneHit: document.getElementById("kpiShortZoneHit"),
  shortTradesBody: document.getElementById("shortTradesBody"),
  shortTradesWrap: document.getElementById("shortTradesWrap"),
  shortTradesSortRow: document.getElementById("shortTradesSortRow"),
  shortTradesFilterRow: document.getElementById("shortTradesFilterRow"),
  shortTradesFooter: document.getElementById("shortTradesFooter"),
  shortTradesCountInfo: document.getElementById("shortTradesCountInfo"),
  shortTradesMoreBtn: document.getElementById("shortTradesMoreBtn"),
  clearShortTradeFiltersBtn: document.getElementById("clearShortTradeFiltersBtn"),
  shortScannerBody: document.getElementById("shortScannerBody"),
  shortScannerWrap: document.getElementById("shortScannerWrap"),
  shortScannerSortRow: document.getElementById("shortScannerSortRow"),
  shortScannerFilterRow: document.getElementById("shortScannerFilterRow"),
  shortScannerFooter: document.getElementById("shortScannerFooter"),
  shortScannerCountInfo: document.getElementById("shortScannerCountInfo"),
  shortScannerMoreBtn: document.getElementById("shortScannerMoreBtn"),
  clearShortScannerFiltersBtn: document.getElementById("clearShortScannerFiltersBtn"),
  shortPhaseTabs: document.getElementById("shortPhaseTabs"),
  shortSearchInput: document.getElementById("shortSearchInput"),
};

function fmtNum(n, d = 2) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return "—";
  return Number(n).toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d });
}

function fmtTime(iso) {
  if (!iso) return "—";
  const m = /T(\d{2}:\d{2})/.exec(iso);
  return m ? m[1] : iso.slice(0, 16);
}

function fmtDateTime(iso) {
  if (!iso) return "—";
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(iso);
  return m ? `${m[1]} ${m[2]}` : iso.slice(0, 16);
}

function recomputeSummaryFromTrades(d) {
  const trades = d.trades || [];
  let openCount = 0;
  let closedCount = 0;
  let winners = 0;
  let realized = 0;
  let unrealized = 0;
  for (const t of trades) {
    if (t.status === "OPEN") {
      openCount++;
      unrealized += t.netPnl || 0;
    } else {
      closedCount++;
      realized += t.netPnl || 0;
      if ((t.netPnl || 0) > 0) winners++;
    }
  }
  d.summary.totalLongTrades = trades.length;
  d.summary.openTradesCount = openCount;
  d.summary.closedTradesCount = closedCount;
  d.summary.winnersCount = winners;
  d.summary.realizedPnl = Number(realized.toFixed(2));
  d.summary.unrealizedPnl = Number(unrealized.toFixed(2));
  d.summary.netPnl = Number((realized + unrealized).toFixed(2));

  if (d.shortSummary) {
    const sTrades = d.shortTrades || [];
    let sOpen = 0, sClosed = 0, sWin = 0, sReal = 0, sUnrl = 0;
    for (const t of sTrades) {
      if (t.status === "OPEN") { sOpen++; sUnrl += t.netPnl || 0; }
      else { sClosed++; sReal += t.netPnl || 0; if ((t.netPnl || 0) > 0) sWin++; }
    }
    d.shortSummary.totalShortTrades = sTrades.length;
    d.shortSummary.openTradesCount = sOpen;
    d.shortSummary.closedTradesCount = sClosed;
    d.shortSummary.winnersCount = sWin;
    d.shortSummary.realizedPnl = Number(sReal.toFixed(2));
    d.shortSummary.unrealizedPnl = Number(sUnrl.toFixed(2));
    d.shortSummary.netPnl = Number((sReal + sUnrl).toFixed(2));
  }
}

function updateStreamBadge(text, show = true) {
  if (!els.streamStatus) return;
  els.streamStatus.textContent = text;
  els.streamStatus.classList.toggle("hidden", !show);
}

function applyAutoPhaseTab(data) {
  if (state.userPickedTab) return;
  const activeCount = (data.symbols || []).filter((s) => s.inTrade || (s.phase >= 1 && s.phase <= 4)).length;
  const zoneHitCount = (data.symbols || []).filter((s) => s.zoneHit).length;
  const desiredTab = activeCount > 0 ? "active" : zoneHitCount > 0 ? "zone_hit" : "scanned";
  if (state.phaseTab !== desiredTab) {
    state.phaseTab = desiredTab;
    for (const t of els.phaseTabs.querySelectorAll(".tab")) {
      t.classList.toggle("active", t.dataset.phase === desiredTab);
    }
  }
}

function ensureInitialSymbolSelected(data) {
  if (state.selectedSymbol) return;
  if (data.trades.length > 0) {
    selectSymbol(data.trades[0].symbol, false, data.trades[0].tradeDate, "long");
  } else if (data.shortTrades?.length > 0) {
    selectSymbol(data.shortTrades[0].symbol, false, data.shortTrades[0].tradeDate, "short");
  } else {
    const firstActive =
      data.symbols.find((s) => s.candleCount > 0 && s.zoneHit) ||
      data.symbols.find((s) => s.candleCount > 0 && s.phase === 4) ||
      data.symbols.find((s) => s.candleCount > 0);
    if (firstActive) selectSymbol(firstActive.symbol, false, null, "long");
  }
}

async function fetchState() {
  if (stateAbort) {
    stateAbort.abort();
    stateAbort = null;
  }
  const ac = new AbortController();
  stateAbort = ac;

  if (state.date === "all") {
    const params = new URLSearchParams({
      universe: state.universe,
      variation: state.variation,
    });
    updateStreamBadge("Loading latest day...", true);
    try {
      const res = await fetch(`/api/state/stream?${params}`, { signal: ac.signal });
      if (!res.ok || !res.body) throw new Error("Stream unavailable");
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let rafPending = false;
      const scheduleProgressRender = () => {
        if (rafPending) return;
        rafPending = true;
        requestAnimationFrame(() => {
          rafPending = false;
          if (state.data && stateAbort === ac) {
            recomputeSummaryFromTrades(state.data);
            renderKpis();
            renderTrades();
            renderShortTrades();
            if (!state.selectedSymbol) renderGlobalEvents();
          }
        });
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let nlIdx;
        while ((nlIdx = buf.indexOf("\n")) !== -1) {
          const line = buf.slice(0, nlIdx).trim();
          buf = buf.slice(nlIdx + 1);
          if (!line) continue;
          const msg = JSON.parse(line);
          if (msg.type === "snapshot" || msg.type === "first") {
            state.data = msg.state;
            applyAutoPhaseTab(state.data);
            renderAll();
            ensureInitialSymbolSelected(state.data);
            if (msg.type === "first" && msg.totalDays > 1) {
              updateStreamBadge(`Streaming ${msg.dayIndex}/${msg.totalDays} days...`, true);
            } else {
              updateStreamBadge("", false);
            }
          } else if (msg.type === "day" && state.data) {
            if (msg.trades?.length) state.data.trades.push(...msg.trades);
            if (msg.shortTrades?.length) {
              if (!state.data.shortTrades) state.data.shortTrades = [];
              state.data.shortTrades.push(...msg.shortTrades);
            }
            if (msg.events?.length) {
              state.data.events.push(...msg.events);
              if (state.data.events.length > 200) {
                state.data.events.sort((a, b) => String(b.date).localeCompare(String(a.date)));
                state.data.events.length = 150;
              }
            }
            if (msg.shortEvents?.length) {
              if (!state.data.shortEvents) state.data.shortEvents = [];
              state.data.shortEvents.push(...msg.shortEvents);
              if (state.data.shortEvents.length > 200) {
                state.data.shortEvents.sort((a, b) => String(b.date).localeCompare(String(a.date)));
                state.data.shortEvents.length = 150;
              }
            }
            state.data.summary.daysCount = msg.dayIndex;
            updateStreamBadge(`Streaming ${msg.dayIndex}/${msg.totalDays} days...`, true);
            scheduleProgressRender();
          } else if (msg.type === "done") {
            if (state.data) {
              state.data.trades.sort((a, b) => {
                if (a.status !== b.status) return a.status === "OPEN" ? -1 : 1;
                return String(b.entryTime).localeCompare(String(a.entryTime));
              });
              if (state.data.shortTrades) {
                state.data.shortTrades.sort((a, b) => {
                  if (a.status !== b.status) return a.status === "OPEN" ? -1 : 1;
                  return String(b.entryTime).localeCompare(String(a.entryTime));
                });
              }
              state.data.events.sort((a, b) => String(b.date).localeCompare(String(a.date)));
              state.data.events = state.data.events.slice(0, 150);
              if (state.data.shortEvents) {
                state.data.shortEvents.sort((a, b) => String(b.date).localeCompare(String(a.date)));
                state.data.shortEvents = state.data.shortEvents.slice(0, 150);
              }
              recomputeSummaryFromTrades(state.data);
              renderKpis();
              renderTrades();
              renderShortTrades();
              if (!state.selectedSymbol) renderGlobalEvents();
            }
            updateStreamBadge("", false);
          }
        }
      }
    } catch (err) {
      if (err.name === "AbortError") return;
      updateStreamBadge("Load error", true);
    }
    return;
  }

  // Single-date fast fetch
  updateStreamBadge("", false);
  const params = new URLSearchParams({
    universe: state.universe,
    variation: state.variation,
  });
  if (state.date) params.set("date", state.date);
  try {
    const res = await fetch(`/api/state?${params}`, { signal: ac.signal });
    const data = await res.json();
    state.data = data;
    if (!state.date && data.tradeDate) state.date = data.tradeDate;
    applyAutoPhaseTab(data);
    renderAll();
    if (state.selectedSymbol) {
      await selectSymbol(state.selectedSymbol, false, state.selectedSymbolDate);
    } else {
      ensureInitialSymbolSelected(data);
    }
  } catch (err) {
    if (err.name === "AbortError") return;
  }
}

function renderVariationRules() {
  const v = state.data?.variation;
  if (!v || !els.variationRulesBox) return;

  for (const btn of els.variationTabs?.querySelectorAll(".tab") || []) {
    btn.classList.toggle("active", btn.dataset.variation === v.id);
  }

  els.varRuleTitle.textContent = v.name;
  els.varRuleBadge.textContent = v.badge || "Variation";
  els.varRuleBadge.className = `pill ${
    v.badgeType === "positive" ? "pill-open" : v.badgeType === "warn" ? "pill-p4" : "pill-p2"
  }`;
  els.varRuleSummary.textContent = v.summary || "";

  if (v.backtest22d) {
    const b = v.backtest22d;
    const pnlText = `${b.netPnl >= 0 ? "+" : "-"}₹${fmtNum(Math.abs(b.netPnl), 0)}`;
    let html =
      `<b>Long</b> ${b.trades}t &bull; ${b.wrPct.toFixed(1)}% &bull; ` +
      `<span class="${b.netPnl >= 0 ? "pos" : "neg"}">${pnlText}</span> &bull; PF ${b.pf.toFixed(2)}`;
    if (v.shortBacktest23d) {
      const sb = v.shortBacktest23d;
      const sPnl = `${sb.netPnl >= 0 ? "+" : "-"}₹${fmtNum(Math.abs(sb.netPnl), 0)}`;
      html +=
        ` &nbsp;|&nbsp; <b>Short</b> ${sb.trades}t &bull; ${sb.wrPct.toFixed(1)}% &bull; ` +
        `<span class="${sb.netPnl >= 0 ? "pos" : "neg"}">${sPnl}</span> &bull; PF ${sb.pf.toFixed(2)}`;
    }
    els.varRuleBacktest.innerHTML = html;
  }

  els.varRuleGrid.innerHTML = (v.rules || [])
    .map(
      (r) => `
      <div class="rule-chip">
        <div class="rule-chip-k">${r.k}</div>
        <div class="rule-chip-v">${r.v}</div>
      </div>`
    )
    .join("");

  els.variationRulesBox.classList.toggle("hidden", !state.showRules);
}

function renderKpis() {
  const d = state.data;
  if (!d) return;
  const s = d.summary;
  els.kpiLongs.textContent = String(s.totalLongTrades);
  els.kpiLongsMeta.textContent = `${s.openTradesCount} open • ${s.closedTradesCount} closed (${s.winnersCount} wins)`;

  els.kpiPnl.textContent = `${s.netPnl >= 0 ? "+" : ""}₹${fmtNum(s.netPnl)}`;
  els.kpiPnl.className = `kpi-value ${s.netPnl > 0 ? "pos" : s.netPnl < 0 ? "neg" : ""}`;
  els.kpiPnlMeta.textContent = `Realized ₹${fmtNum(s.realizedPnl)} • Unrl ₹${fmtNum(s.unrealizedPnl)}`;

  els.kpiPhase4.textContent = String(s.phaseCounts[4] || 0);
  els.kpiPhase3.textContent = String(s.phaseCounts[3] || 0);
  const p1 = s.phaseCounts[1] || 0;
  const p2 = s.phaseCounts[2] || 0;
  els.kpiPhase12.textContent = String(p1 + p2);
  els.kpiPhase12Meta.textContent = `${p1} mom • ${p2} cons`;

  els.kpiCoverage.textContent = `${s.scannedCount} / ${s.totalUniverse}`;
  els.kpiLastSync.textContent = d.latestScan
    ? `Synced ${fmtTime(d.latestScan.created_at)} (${d.latestScan.source})`
    : "Waiting for Kite CLI feed";

  // Short side KPIs
  const ss = d.shortSummary;
  if (ss && els.kpiShorts) {
    els.kpiShorts.textContent = String(ss.totalShortTrades);
    els.kpiShortsMeta.textContent = `${ss.openTradesCount} open • ${ss.closedTradesCount} closed (${ss.winnersCount} wins)`;
    els.kpiShortPnl.textContent = `${ss.netPnl >= 0 ? "+" : ""}₹${fmtNum(ss.netPnl)}`;
    els.kpiShortPnl.className = `kpi-value ${ss.netPnl > 0 ? "pos" : ss.netPnl < 0 ? "neg" : ""}`;
    els.kpiShortPnlMeta.textContent = `Realized ₹${fmtNum(ss.realizedPnl)} • Unrl ₹${fmtNum(ss.unrealizedPnl)}`;
    els.kpiShortPhase4.textContent = String(ss.phaseCounts?.[4] || 0);
    els.kpiShortPhase3.textContent = String(ss.phaseCounts?.[3] || 0);
    const sp1 = ss.phaseCounts?.[1] || 0;
    const sp2 = ss.phaseCounts?.[2] || 0;
    els.kpiShortPhase12.textContent = String(sp1 + sp2);
    els.kpiShortPhase12Meta.textContent = `${sp1} down • ${sp2} cons`;
    const sZh = (d.shortSymbols || []).filter((x) => x.zoneHit).length;
    els.kpiShortZoneHit.textContent = String(sZh);
  }
}

function updateTabCountsFor(tabGroupEl, rows) {
  if (!tabGroupEl) return;
  let active = 0, zoneHit = 0, scanned = 0;
  const byP = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const s of rows) {
    if (s.candleCount > 0) scanned++;
    if (s.inTrade || (s.phase >= 1 && s.phase <= 4)) active++;
    if (s.zoneHit) zoneHit++;
    if (byP[s.phase] !== undefined) byP[s.phase]++;
  }
  const labels = {
    active: `Active Setup (${active})`,
    zone_hit: `Zone Hit (${zoneHit})`,
    scanned: `Scanned (${scanned})`,
    4: `Phase 4 (${byP[4]})`,
    3: `Phase 3 (${byP[3]})`,
    2: `Phase 2 (${byP[2]})`,
    1: `Phase 1 (${byP[1]})`,
    5: `Phase 5 (${byP[5]})`,
    all: `All (${rows.length})`,
  };
  for (const btn of tabGroupEl.querySelectorAll(".tab[data-phase]")) {
    const key = btn.dataset.phase;
    if (labels[key]) btn.textContent = labels[key];
  }
}

function updatePhaseTabCounts() {
  updateTabCountsFor(els.phaseTabs, state.data?.symbols || []);
  updateTabCountsFor(els.shortPhaseTabs, state.data?.shortSymbols || []);
}

function renderEmptyDbBanner() {
  if (!els.emptyDbBanner || !state.data) return;
  const scanned = state.data.summary?.scannedCount || 0;
  const hs = state.data.historySync || state.data.kite?.historySync || {};
  const session = state.data.kite?.session || {};

  if (session.checkedAt && !session.loggedIn) {
    els.emptyDbBanner.classList.remove("hidden");
    els.emptyDbText.innerHTML = session.installed
      ? `Kite CLI login required (daily 2FA) &mdash; click <b>Login to Kite</b> or run <code>kite auth login</code> in terminal.`
      : `<code>kite-cli</code> not installed on host &mdash; install from <b>github.com/zerodha/kite-cli</b>, then run <code>kite auth login</code>.`;
    els.bannerLoginBtn?.classList.remove("hidden");
    return;
  }

  els.bannerLoginBtn?.classList.add("hidden");
  if (hs.running) {
    els.emptyDbBanner.classList.remove("hidden");
    const eta = hs.etaSec ? ` &bull; ETA ~${hs.etaSec}s` : "";
    els.emptyDbText.innerHTML =
      `Syncing exact Kite 5m candles (${hs.range || "5d"}) &mdash; <b>${hs.completed || 0}/${hs.total || 500}</b> stocks${eta}`;
    return;
  }
  if (scanned === 0) {
    els.emptyDbBanner.classList.remove("hidden");
    els.emptyDbText.innerHTML =
      `No 5-minute candles in local <code>data/scanner.db</code> yet. Click <b>Sync 5D</b>, <b>Sync 1M</b>, or <b>Sync 100D</b> to fetch exact Kite 5m data.`;
    return;
  }
  els.emptyDbBanner.classList.add("hidden");
}

function renderAll() {
  const d = state.data;
  if (!d) return;

  renderVariationRules();
  renderEmptyDbBanner();

  // Populate date dropdown with "All Dates (History)" + individual stored dates
  const dates = d.availableDates.length ? d.availableDates : [];
  els.dateSelect.innerHTML =
    `<option value="all" ${d.tradeDate === "all" ? "selected" : ""}>All Dates (History)</option>` +
    dates
      .map((dt) => `<option value="${dt}" ${dt === d.tradeDate ? "selected" : ""}>${dt}</option>`)
      .join("");

  renderKpis();
  updatePhaseTabCounts();
  renderKiteStatus(d.kite);
  renderTrades();
  renderScanner();
  renderShortTrades();
  renderShortScanner();
  if (!state.selectedSymbol) renderGlobalEvents();
}

function renderKiteStatus(kite) {
  if (!kite || !els.kiteStatusBadge) return;
  const session = kite.session || {};
  const streamer = kite.streamer || {};

  if (!session.installed) {
    els.kiteStatusBadge.textContent = "Kite CLI: Missing";
    els.kiteStatusBadge.className = "status-pill offline";
    els.kiteStatusBadge.title = session.error || "Install zerodha/kite-cli";
    els.kiteLoginBtn.className = "btn btn-primary";
    els.kiteStreamBtn.textContent = "Start Kite WS";
    els.kiteStreamBtn.className = "btn btn-secondary";
    return;
  }

  if (!session.loggedIn) {
    els.kiteStatusBadge.textContent = "Kite: Login Needed";
    els.kiteStatusBadge.className = "status-pill offline";
    els.kiteStatusBadge.title = session.error || "Run kite auth login";
    els.kiteLoginBtn.textContent = "Login to Kite";
    els.kiteLoginBtn.className = "btn btn-primary";
  } else if (streamer.running) {
    els.kiteStatusBadge.textContent = streamer.connected
      ? `Kite Live (WS): ${streamer.lastMatchedCount || 0}/500 (${streamer.ticksReceived || 0} ticks)`
      : `Kite WS: Connecting...`;
    els.kiteStatusBadge.className = "status-pill live";
    els.kiteStatusBadge.title = `User: ${session.userId || "ok"} | Source: kite-cli WebSocket`;
    els.kiteLoginBtn.textContent = `Kite: ${session.userId || "OK"}`;
    els.kiteLoginBtn.className = "btn btn-secondary";
  } else {
    els.kiteStatusBadge.textContent = `Kite Ready (${session.userId || "OK"})`;
    els.kiteStatusBadge.className = "status-pill live";
    els.kiteStatusBadge.title = streamer.lastError || "Click Start Kite WS for real-time ticks";
    els.kiteLoginBtn.textContent = `Kite: ${session.userId || "OK"}`;
    els.kiteLoginBtn.className = "btn btn-secondary";
  }

  els.kiteStreamBtn.textContent = streamer.running ? "Stop Kite WS" : "Start Kite WS";
  els.kiteStreamBtn.className = streamer.running ? "btn btn-primary" : "btn btn-secondary";
}

function hasActiveFilters(obj) {
  return Object.values(obj).some((v) => v !== undefined && v !== null && String(v).trim() !== "");
}

function updateSortIndicators(rowEl, sortObj) {
  if (!rowEl) return;
  for (const th of rowEl.querySelectorAll("th.sortable")) {
    th.classList.remove("sort-asc", "sort-desc");
    if (th.dataset.sort === sortObj.col) {
      th.classList.add(sortObj.dir === "asc" ? "sort-asc" : "sort-desc");
    }
  }
}

function compareValues(a, b, dir) {
  const mul = dir === "asc" ? 1 : -1;
  if (a === null || a === undefined) return 1;
  if (b === null || b === undefined) return -1;
  if (typeof a === "number" && typeof b === "number") return (a - b) * mul;
  return String(a).localeCompare(String(b)) * mul;
}

function renderTrades() {
  const raw = state.data?.trades || [];
  const f = state.tradeFilters;
  els.clearTradeFiltersBtn?.classList.toggle("hidden", !hasActiveFilters(f));
  updateSortIndicators(els.tradesSortRow, state.tradeSort);

  let filtered = raw.filter((t) => {
    if (f.symbol && !t.symbol.toLowerCase().includes(f.symbol.toLowerCase())) return false;
    if (f.entryTime && !fmtDateTime(t.entryTime).toLowerCase().includes(f.entryTime.toLowerCase())) return false;
    if (f.minQty && t.qty < Number(f.minQty)) return false;
    if (f.minEntry && t.entryPrice < Number(f.minEntry)) return false;
    if (f.fibSL && !String(t.fibSLRatio ?? "raw").toLowerCase().includes(f.fibSL.toLowerCase())) return false;
    if (f.trailed === "yes" && !(t.slPrice > t.initialSL)) return false;
    if (f.trailed === "no" && t.slPrice > t.initialSL) return false;
    const curPrice = t.status === "OPEN" ? t.ltp ?? t.entryPrice : t.exitPrice;
    if (f.minExit && (curPrice ?? -Infinity) < Number(f.minExit)) return false;
    if (f.minR && (t.achievedR ?? -Infinity) < Number(f.minR)) return false;
    if (f.pnlSign === "win" && !(t.netPnl > 0)) return false;
    if (f.pnlSign === "loss" && t.netPnl > 0) return false;
    if (f.status) {
      if (f.status === "OPEN" && t.status !== "OPEN") return false;
      if (f.status !== "OPEN" && t.exitReason !== f.status) return false;
    }
    return true;
  });

  if (state.tradeSort.col) {
    const { col, dir } = state.tradeSort;
    filtered = [...filtered].sort((a, b) => {
      const av = col === "exitPrice" ? (a.status === "OPEN" ? a.ltp ?? a.entryPrice : a.exitPrice) : a[col];
      const bv = col === "exitPrice" ? (b.status === "OPEN" ? b.ltp ?? b.entryPrice : b.exitPrice) : b[col];
      return compareValues(av, bv, dir);
    });
  }

  if (filtered.length === 0) {
    els.tradesBody.innerHTML = `<tr><td colspan="10" class="empty-cell">No Long trades match current filter for ${state.data?.tradeDate || "today"}.</td></tr>`;
    els.tradesFooter?.classList.add("hidden");
    return;
  }

  const shown = filtered.slice(0, state.tradesLimit);
  const showFullDate = state.data?.tradeDate === "all";
  els.tradesBody.innerHTML = shown
    .map((t) => {
      const isOpen = t.status === "OPEN";
      const curPrice = isOpen ? t.ltp ?? t.entryPrice : t.exitPrice;
      const rText = isOpen
        ? `${fmtNum(t.liveR ?? 0)}R (max ${fmtNum(t.achievedR)}R${t.lockedR !== null ? ` / lock ${t.lockedR}R` : ""})`
        : `max ${fmtNum(t.achievedR)}R${t.lockedR !== null ? ` / lock ${t.lockedR}R` : ""}`;
      const pnlClass = t.netPnl > 0 ? "pos" : t.netPnl < 0 ? "neg" : "";
      const slMoved = t.slPrice > t.initialSL;
      const selectedClass = state.selectedSymbol === t.symbol && (!showFullDate || state.selectedSymbolDate === t.tradeDate) ? "selected" : "";

      return `
        <tr data-symbol="${t.symbol}" data-date="${t.tradeDate || ""}" class="${selectedClass}">
          <td class="sym-cell">${t.symbol}</td>
          <td>${showFullDate ? fmtDateTime(t.entryTime) : fmtTime(t.entryTime)}</td>
          <td>${t.qty}</td>
          <td>${fmtNum(t.entryPrice)}</td>
          <td>${fmtNum(t.initialSL)} <span class="hint">(${t.fibSLRatio ?? "raw"})</span></td>
          <td class="${slMoved ? "pos" : ""}">${fmtNum(t.slPrice)}</td>
          <td>${fmtNum(curPrice)}</td>
          <td>${rText}</td>
          <td class="${pnlClass}">${t.netPnl >= 0 ? "+" : ""}₹${fmtNum(t.netPnl)}</td>
          <td>
            <span class="pill ${isOpen ? "pill-open" : "pill-closed"}">
              ${isOpen ? "OPEN LONG" : t.exitReason || "CLOSED"}
            </span>
          </td>
        </tr>
      `;
    })
    .join("");

  const remaining = filtered.length - shown.length;
  if (remaining > 0) {
    els.tradesFooter?.classList.remove("hidden");
    els.tradesCountInfo.textContent = `Showing ${shown.length} of ${filtered.length} trades`;
    els.tradesMoreBtn.textContent = `Load more (${remaining} left)`;
  } else {
    els.tradesFooter?.classList.toggle("hidden", filtered.length <= PAGE_SIZE);
    if (els.tradesCountInfo) els.tradesCountInfo.textContent = `Showing all ${filtered.length} trades`;
    els.tradesMoreBtn?.classList.add("hidden");
  }
  if (remaining > 0) els.tradesMoreBtn?.classList.remove("hidden");
}

function renderScanner() {
  const all = state.data?.symbols || [];
  const q = state.search.trim().toLowerCase();
  const f = state.scannerFilters;
  els.clearScannerFiltersBtn?.classList.toggle("hidden", !hasActiveFilters(f) && !q);
  updateSortIndicators(els.scannerSortRow, state.scannerSort);

  let filtered = all.filter((s) => {
    if (state.phaseTab === "active") {
      if (!(s.inTrade || (s.phase >= 1 && s.phase <= 4))) return false;
    } else if (state.phaseTab === "zone_hit") {
      if (!s.zoneHit) return false;
    } else if (state.phaseTab === "scanned") {
      if (s.candleCount <= 0) return false;
    } else if (state.phaseTab !== "all") {
      if (s.phase !== Number(state.phaseTab)) return false;
    }
    if (q) {
      const hay = `${s.symbol} ${s.companyName} ${s.industry}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (f.symbol && !s.symbol.toLowerCase().includes(f.symbol.toLowerCase())) return false;
    if (f.industry && !(s.industry || "").toLowerCase().includes(f.industry.toLowerCase())) return false;
    if (f.phase !== undefined && f.phase !== "" && s.phase !== Number(f.phase)) return false;
    if (f.minBars && s.candleCount < Number(f.minBars)) return false;
    if (f.hasMom) {
      const momTxt = s.momLow !== null && s.momHigh !== null ? `${s.momLow}-${s.momHigh}` : "";
      if (!momTxt.includes(f.hasMom)) return false;
    }
    if (f.minP1 && (s.p1 === null || s.p1 < Number(f.minP1))) return false;
    if (f.minP2 && (s.p2 === null || s.p2 < Number(f.minP2))) return false;
    if (f.zoneHit === "yes" && !s.zoneHit) return false;
    if (f.zoneHit === "no" && s.zoneHit) return false;
    if (f.minLtp && (s.ltp === null || s.ltp < Number(f.minLtp))) return false;
    if (f.stateFilter === "in_trade" && !s.inTrade) return false;
    if (f.stateFilter === "zone_hit" && !s.zoneHit) return false;
    if (f.stateFilter === "traded" && !s.traded) return false;
    if (f.stateFilter === "no_bars" && s.candleCount > 0) return false;
    return true;
  });

  if (state.scannerSort.col) {
    const { col, dir } = state.scannerSort;
    filtered = [...filtered].sort((a, b) => {
      if (col === "stateSort") {
        const score = (x) => (x.inTrade ? 4 : x.zoneHit && x.phase === 4 ? 3 : x.traded ? 2 : x.zoneHit ? 1 : 0);
        return compareValues(score(a), score(b), dir);
      }
      return compareValues(a[col], b[col], dir);
    });
  } else {
    // Default sort: inTrade first, then active Phase 4 zoneHit, then phase 4 -> 3 -> 2 -> 1 -> 5 -> 0
    const phaseOrder = { 4: 1, 3: 2, 2: 3, 1: 4, 5: 5, 0: 6 };
    filtered.sort((a, b) => {
      if (a.inTrade !== b.inTrade) return a.inTrade ? -1 : 1;
      const azh = a.phase === 4 && a.zoneHit;
      const bzh = b.phase === 4 && b.zoneHit;
      if (azh !== bzh) return azh ? -1 : 1;
      const pa = phaseOrder[a.phase] ?? 9;
      const pb = phaseOrder[b.phase] ?? 9;
      if (pa !== pb) return pa - pb;
      if (a.zoneHit !== b.zoneHit) return a.zoneHit ? -1 : 1;
      return a.symbol.localeCompare(b.symbol);
    });
  }

  const shown = filtered.slice(0, state.scannerLimit);
  if (shown.length === 0) {
    els.scannerBody.innerHTML = `<tr><td colspan="10" class="empty-cell">No symbols match current filter.</td></tr>`;
    els.scannerFooter?.classList.add("hidden");
    return;
  }

  els.scannerBody.innerHTML = shown
    .map((s) => {
      const momRange = s.momLow !== null && s.momHigh !== null ? `${fmtNum(s.momLow)}–${fmtNum(s.momHigh)}` : "—";
      const zoneRange = s.zoneEnd !== null && s.zoneStart !== null ? `${fmtNum(s.zoneEnd)}–${fmtNum(s.zoneStart)}` : "—";
      let stateTxt = s.lastBarTime ? `Bar ${fmtTime(s.lastBarTime)}` : "No bars";
      if (s.inTrade) stateTxt = `IN LONG TRADE`;
      else if (s.traded) stateTxt = `Traded today${s.zoneHit ? ' <span class="zone-hit-tag">ZH</span>' : ""}`;
      else if (s.zoneHit && s.phase === 4) stateTxt = `Zone Hit! Watching bull candle`;
      else if (s.zoneHit) stateTxt = `Zone Hit (Closed)`;

      return `
        <tr data-symbol="${s.symbol}" class="${state.selectedSymbol === s.symbol ? "selected" : ""}">
          <td class="sym-cell">${s.symbol}${s.isNifty50 ? '<span class="n50-tag">N50</span>' : ""}</td>
          <td class="text-col">${s.industry}</td>
          <td><span class="pill pill-p${s.phase}">P${s.phase}: ${s.phaseLabel}</span></td>
          <td>${s.candleCount}</td>
          <td>${momRange}</td>
          <td>${fmtNum(s.p1)}</td>
          <td>${fmtNum(s.p2)}</td>
          <td>${zoneRange}</td>
          <td>${fmtNum(s.ltp)}</td>
          <td class="text-col">${stateTxt}</td>
        </tr>
      `;
    })
    .join("");

  const remaining = filtered.length - shown.length;
  if (remaining > 0) {
    els.scannerFooter?.classList.remove("hidden");
    els.scannerCountInfo.textContent = `Showing ${shown.length} of ${filtered.length} symbols`;
    els.scannerMoreBtn.textContent = `Load more (${remaining} left)`;
    els.scannerMoreBtn?.classList.remove("hidden");
  } else {
    els.scannerFooter?.classList.toggle("hidden", filtered.length <= PAGE_SIZE);
    if (els.scannerCountInfo) els.scannerCountInfo.textContent = `Showing all ${filtered.length} symbols`;
    els.scannerMoreBtn?.classList.add("hidden");
  }
}

function renderGlobalEvents() {
  const combined = [
    ...(state.data?.events || []).map((ev) => ({ ...ev, side: ev.side || "LONG" })),
    ...(state.data?.shortEvents || []).map((ev) => ({ ...ev, side: ev.side || "SHORT" })),
  ].sort((a, b) => String(b.date).localeCompare(String(a.date)));

  els.eventsTitle.textContent = "Live Signal Feed (Long & Short)";
  els.eventsSub.textContent = "Recent breakouts, Fib zone/bounce hits, entries & trailing stops";
  if (combined.length === 0) {
    els.eventsList.innerHTML = `<div class="empty-cell">No strategy events recorded yet.</div>`;
    return;
  }
  els.eventsList.innerHTML = combined
    .slice(0, 50)
    .map(
      (ev) => `
      <div class="event-item ${ev.type}" data-symbol="${ev.symbol}" data-side="${ev.side.toLowerCase()}" data-date="${ev.tradeDate || ""}">
        <div class="event-top">
          <span><span class="side-badge ${ev.side === "SHORT" ? "side-short" : "side-long"}">${ev.side}</span> ${ev.symbol} &bull; ${ev.type}</span>
          <span>${fmtTime(ev.date)}</span>
        </div>
        <div class="event-detail">${ev.detail}</div>
      </div>`
    )
    .join("");
  for (const el of els.eventsList.querySelectorAll(".event-item[data-symbol]")) {
    el.addEventListener("click", () =>
      selectSymbol(el.dataset.symbol, true, el.dataset.date || null, el.dataset.side || "long")
    );
  }
}

function highlightSelectedRows() {
  const showFullDate = state.data?.tradeDate === "all";
  for (const tbody of [els.tradesBody, els.scannerBody, els.shortTradesBody, els.shortScannerBody]) {
    if (!tbody) continue;
    for (const row of tbody.querySelectorAll("tr.selected")) row.classList.remove("selected");
  }
  if (!state.selectedSymbol) return;
  const esc = CSS.escape(state.selectedSymbol);
  const tBody = state.selectedSide === "short" ? els.shortTradesBody : els.tradesBody;
  const sBody = state.selectedSide === "short" ? els.shortScannerBody : els.scannerBody;
  if (tBody) {
    for (const row of tBody.querySelectorAll(`tr[data-symbol="${esc}"]`)) {
      if (!showFullDate || row.dataset.date === state.selectedSymbolDate) row.classList.add("selected");
    }
  }
  const sr = sBody?.querySelector(`tr[data-symbol="${esc}"]`);
  if (sr) sr.classList.add("selected");
}

async function selectSymbol(symbol, scrollIntoView = false, tradeDateOverride = null, sideOverride = null) {
  if (symbolAbort) symbolAbort.abort();
  const ac = new AbortController();
  symbolAbort = ac;

  const side = (sideOverride || state.selectedSide || "long").toLowerCase() === "short" ? "short" : "long";
  state.selectedSide = side;
  state.selectedSymbol = symbol;
  const resolvedDate =
    tradeDateOverride ||
    (state.date && state.date !== "all" ? state.date : state.data?.availableDates?.[0] || "");
  state.selectedSymbolDate = resolvedDate;
  highlightSelectedRows();
  if (scrollIntoView) {
    document.getElementById("inspectorSection").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  els.chartMeta.textContent = `Loading ${symbol} [${side.toUpperCase()}] (${resolvedDate})...`;

  const params = new URLSearchParams({ variation: state.variation, side });
  if (resolvedDate) params.set("date", resolvedDate);
  let detail;
  try {
    const res = await fetch(`/api/symbol/${encodeURIComponent(symbol)}?${params}`, { signal: ac.signal });
    detail = await res.json();
  } catch (err) {
    if (err.name === "AbortError") return;
    els.chartMeta.textContent = `Failed to load ${symbol}`;
    return;
  }
  if (symbolAbort !== ac) return;
  state.symbolDetail = detail;

  const ev = detail.evaluation;
  const sideLabel = (detail.side || side).toUpperCase();
  els.chartTitle.innerHTML = `${detail.symbol} <span class="side-badge ${sideLabel === "SHORT" ? "side-short" : "side-long"}">${sideLabel}</span> — 5m (${detail.tradeDate})`;
  els.chartMeta.textContent =
    `Phase ${ev.phase} (${ev.phaseLabel}) • Tick ₹${ev.tickSize} • P1: ${fmtNum(ev.p1)} • P2: ${fmtNum(ev.p2)}`;

  els.eventsTitle.textContent = `${detail.symbol} Event Log`;
  els.eventsSub.textContent = `${ev.events.length} strategy milestones today`;
  if (ev.events.length === 0) {
    els.eventsList.innerHTML = `<div class="empty-cell">No milestones yet for ${detail.symbol}.</div>`;
  } else {
    els.eventsList.innerHTML = [...ev.events]
      .reverse()
      .map(
        (item) => `
        <div class="event-item ${item.type}">
          <div class="event-top">
            <span>${item.type}</span>
            <span>${fmtTime(item.date)}</span>
          </div>
          <div class="event-detail">${item.detail}</div>
        </div>`
      )
      .join("");
  }

  drawChart(detail);
  if (scrollIntoView) {
    document.getElementById("inspectorSection").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
}

const istTimeFmt = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const istDateTimeFmt = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function toEpochSec(iso) {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

class FibZonePrimitive {
  constructor() {
    this._chart = null;
    this._series = null;
    this._requestUpdate = null;
    this._segments = [];
    this._rects = [];
  }

  attached({ chart, series, requestUpdate }) {
    this._chart = chart;
    this._series = series;
    this._requestUpdate = requestUpdate;
  }

  detached() {
    this._chart = null;
    this._series = null;
    this._requestUpdate = null;
  }

  setSegments(segments) {
    this._segments = segments || [];
    this._requestUpdate?.();
  }

  updateAllViews() {
    this._rects = [];
    if (!this._chart || !this._series || !this._segments.length) return;
    const ts = this._chart.timeScale();
    for (const seg of this._segments) {
      const x1 = ts.logicalToCoordinate(seg.i1 - 0.5);
      const x2 = ts.logicalToCoordinate(seg.i2 + 0.5);
      const y1 = this._series.priceToCoordinate(seg.top);
      const y2 = this._series.priceToCoordinate(seg.bottom);
      if (x1 === null || x2 === null || y1 === null || y2 === null) continue;
      this._rects.push({
        x: Math.min(x1, x2),
        w: Math.max(2, Math.abs(x2 - x1)),
        y: Math.min(y1, y2),
        h: Math.max(2, Math.abs(y2 - y1)),
      });
    }
  }

  paneViews() {
    const rects = this._rects;
    return [
      {
        zOrder: () => "bottom",
        renderer: () => ({
          draw(target) {
            if (!rects.length) return;
            target.useMediaCoordinateSpace(({ context: ctx }) => {
              ctx.save();
              ctx.fillStyle = "rgba(245, 158, 11, 0.14)";
              ctx.strokeStyle = "rgba(245, 158, 11, 0.35)";
              ctx.lineWidth = 1;
              for (const r of rects) {
                ctx.fillRect(r.x, r.y, r.w, r.h);
                ctx.strokeRect(r.x, r.y, r.w, r.h);
              }
              ctx.restore();
            });
          },
        }),
      },
    ];
  }
}

const tvChart = {
  chart: null,
  candleSeries: null,
  volumeSeries: null,
  p2Series: null,
  p1Series: null,
  zoneTopSeries: null,
  zoneBotSeries: null,
  entrySeries: null,
  slSeries: null,
  markersPlugin: null,
  fibPrimitive: null,
  priceLines: [],
  barByTime: new Map(),
  lastRenderedKey: null,
  resizeObserver: null,
};

function destroyLightweightChart() {
  if (tvChart.resizeObserver) {
    tvChart.resizeObserver.disconnect();
    tvChart.resizeObserver = null;
  }
  if (tvChart.chart) {
    tvChart.chart.remove();
    tvChart.chart = null;
  }
  tvChart.candleSeries = null;
  tvChart.volumeSeries = null;
  tvChart.p2Series = null;
  tvChart.p1Series = null;
  tvChart.zoneTopSeries = null;
  tvChart.zoneBotSeries = null;
  tvChart.entrySeries = null;
  tvChart.slSeries = null;
  tvChart.markersPlugin = null;
  tvChart.fibPrimitive = null;
  tvChart.priceLines = [];
  tvChart.barByTime.clear();
  tvChart.lastRenderedKey = null;
}

function updateChartHud(entry) {
  if (!els.chartHud) return;
  if (!entry) {
    els.chartHud.textContent = "Hover candle for OHLCV & Fib levels";
    return;
  }
  const { candle, st } = entry;
  const parts = [
    `<b>${fmtTime(candle.date)}</b>`,
    `O:${fmtNum(candle.open)} H:${fmtNum(candle.high)} L:${fmtNum(candle.low)} C:${fmtNum(candle.close)}`,
  ];
  if (candle.volume) parts.push(`V:${Number(candle.volume).toLocaleString("en-IN")}`);
  if (st) parts.push(`P${st.phase}`);
  if (st?.p1 != null) parts.push(`P1:${fmtNum(st.p1)}`);
  if (st?.p2 != null) parts.push(`P2:${fmtNum(st.p2)}`);
  if (st?.zoneStart != null && st?.zoneEnd != null) {
    parts.push(`Zone:${fmtNum(st.zoneEnd)}-${fmtNum(st.zoneStart)}`);
  }
  if (st?.entryPrice != null) parts.push(`Entry:${fmtNum(st.entryPrice)}`);
  if (st?.slPrice != null) parts.push(`SL:${fmtNum(st.slPrice)}`);
  els.chartHud.innerHTML = parts.join(" &nbsp;|&nbsp; ");
}

function ensureLightweightChart() {
  if (tvChart.chart) return tvChart.chart;
  const host = els.lwChartContainer;
  host.innerHTML = "";
  const rect = host.getBoundingClientRect();
  const chart = createChart(host, {
    width: Math.max(300, rect.width || 600),
    height: Math.max(300, rect.height || 430),
    layout: {
      background: { type: ColorType.Solid, color: "#0d1117" },
      textColor: "#94a3b8",
      fontFamily: "Inter, -apple-system, BlinkMacSystemFont, sans-serif",
      fontSize: 11,
    },
    grid: {
      vertLines: { color: "rgba(31, 42, 64, 0.45)" },
      horzLines: { color: "rgba(31, 42, 64, 0.45)" },
    },
    crosshair: {
      mode: CrosshairMode.Normal,
      vertLine: { color: "rgba(148, 163, 184, 0.45)", labelBackgroundColor: "#1e293b" },
      horzLine: { color: "rgba(148, 163, 184, 0.45)", labelBackgroundColor: "#1e293b" },
    },
    localization: {
      timeFormatter: (sec) => istDateTimeFmt.format(new Date(sec * 1000)),
    },
    rightPriceScale: {
      borderColor: "#1f2a40",
      scaleMargins: { top: 0.08, bottom: 0.2 },
    },
    timeScale: {
      borderColor: "#1f2a40",
      timeVisible: true,
      secondsVisible: false,
      rightOffset: 4,
      tickMarkFormatter: (sec) => istTimeFmt.format(new Date(sec * 1000)),
    },
  });

  const candleSeries = chart.addSeries(CandlestickSeries, {
    upColor: "#10b981",
    downColor: "#ef4444",
    borderUpColor: "#10b981",
    borderDownColor: "#ef4444",
    wickUpColor: "#10b981",
    wickDownColor: "#ef4444",
  });

  const volumeSeries = chart.addSeries(HistogramSeries, {
    priceFormat: { type: "volume" },
    priceScaleId: "volume",
    lastValueVisible: false,
    priceLineVisible: false,
  });
  chart.priceScale("volume").applyOptions({
    scaleMargins: { top: 0.82, bottom: 0 },
  });

  const overlayOpts = (color, lineStyle, lineWidth = 1, title = "", showLast = false) => ({
    color,
    lineStyle,
    lineWidth,
    title,
    lastValueVisible: showLast,
    priceLineVisible: false,
    crosshairMarkerVisible: false,
  });

  const p2Series = chart.addSeries(LineSeries, overlayOpts("#10b981", LineStyle.Dashed, 1));
  const p1Series = chart.addSeries(LineSeries, overlayOpts("#94a3b8", LineStyle.Dashed, 1));
  const zoneTopSeries = chart.addSeries(LineSeries, overlayOpts("#f59e0b", LineStyle.Dotted, 1));
  const zoneBotSeries = chart.addSeries(LineSeries, overlayOpts("#06b6d4", LineStyle.Dotted, 1));
  const entrySeries = chart.addSeries(LineSeries, overlayOpts("#3b82f6", LineStyle.Solid, 2, "Entry", true));
  const slSeries = chart.addSeries(LineSeries, overlayOpts("#ef4444", LineStyle.Solid, 2, "Trail SL", true));

  const fibPrimitive = new FibZonePrimitive();
  candleSeries.attachPrimitive(fibPrimitive);
  const markersPlugin = createSeriesMarkers(candleSeries, []);

  chart.subscribeCrosshairMove((param) => {
    if (!param || !param.time) {
      const latest = Array.from(tvChart.barByTime.values()).pop() || null;
      updateChartHud(latest);
      return;
    }
    const found = tvChart.barByTime.get(param.time);
    if (found) updateChartHud(found);
  });

  tvChart.resizeObserver = new ResizeObserver((entries) => {
    for (const e of entries) {
      if (e.contentRect.width > 0 && e.contentRect.height > 0 && tvChart.chart) {
        tvChart.chart.applyOptions({
          width: Math.floor(e.contentRect.width),
          height: Math.floor(e.contentRect.height),
        });
      }
    }
  });
  tvChart.resizeObserver.observe(host);

  Object.assign(tvChart, {
    chart,
    candleSeries,
    volumeSeries,
    p2Series,
    p1Series,
    zoneTopSeries,
    zoneBotSeries,
    entrySeries,
    slSeries,
    fibPrimitive,
    markersPlugin,
  });
  return chart;
}

function renderTvWidget(symbol) {
  const host = els.tvWidgetContainer;
  if (!host) return;
  const clean = (symbol || "").replace(/^NSE:/, "").trim();
  if (!clean) {
    host.innerHTML = `<div class="chart-empty">Select a symbol to open the TradingView Widget.</div>`;
    return;
  }
  if (state.lastWidgetSymbol === clean && host.children.length > 0) return;
  state.lastWidgetSymbol = clean;

  host.innerHTML = "";
  const wrap = document.createElement("div");
  wrap.className = "tradingview-widget-container tv-widget-wrap";
  const inner = document.createElement("div");
  inner.className = "tradingview-widget-container__widget tv-widget-wrap";
  const script = document.createElement("script");
  script.type = "text/javascript";
  script.src = "https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js";
  script.async = true;
  script.textContent = JSON.stringify({
    autosize: true,
    symbol: `NSE:${clean}`,
    interval: "5",
    timezone: "Asia/Kolkata",
    theme: "dark",
    style: "1",
    locale: "en",
    backgroundColor: "#0d1117",
    gridColor: "rgba(31, 42, 64, 0.45)",
    hide_top_toolbar: false,
    hide_side_toolbar: false,
    allow_symbol_change: true,
    save_image: false,
    support_host: "https://www.tradingview.com",
  });
  wrap.appendChild(inner);
  wrap.appendChild(script);
  host.appendChild(wrap);
}

function syncChartModeVisibility() {
  const isWidget = state.chartMode === "widget";
  els.lwChartContainer.classList.toggle("hidden", isWidget);
  els.tvWidgetContainer.classList.toggle("hidden", !isWidget);
  els.chartLegendBar.classList.toggle("hidden", isWidget);
  els.fitChartBtn.classList.toggle("hidden", isWidget);
  if (isWidget && state.selectedSymbol) {
    renderTvWidget(state.selectedSymbol);
  }
}

function drawChart(detail) {
  syncChartModeVisibility();
  if (state.chartMode === "widget") {
    renderTvWidget(detail?.symbol || state.selectedSymbol);
    return;
  }

  const candles = detail?.candles || [];
  const barStates = detail?.evaluation?.barStates || [];
  if (candles.length === 0) {
    destroyLightweightChart();
    els.lwChartContainer.innerHTML = `<div class="chart-empty">No 5-minute candles stored for this symbol yet.</div>`;
    updateChartHud(null);
    return;
  }

  const chart = ensureLightweightChart();
  const cData = [];
  const vData = [];
  const p2Data = [];
  const p1Data = [];
  const zTopData = [];
  const zBotData = [];
  const entryData = [];
  const slData = [];
  const zoneSegments = [];

  tvChart.barByTime.clear();
  const indexToTime = new Map();
  let lastT = -Infinity;
  let activeSeg = null;

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const t = toEpochSec(c.date);
    if (t === null || t <= lastT) continue;
    lastT = t;

    const mappedIdx = cData.length;
    const st = barStates[i] || null;
    indexToTime.set(i, t);
    tvChart.barByTime.set(t, { candle: c, st });

    const bull = c.close >= c.open;
    cData.push({ time: t, open: c.open, high: c.high, low: c.low, close: c.close });
    vData.push({
      time: t,
      value: Number(c.volume || 0),
      color: bull ? "rgba(16, 185, 129, 0.35)" : "rgba(239, 68, 68, 0.35)",
    });

    const showLevels = st && (st.phase === 3 || st.phase === 4);
    p2Data.push(showLevels && st.p2 != null ? { time: t, value: st.p2 } : { time: t });
    p1Data.push(showLevels && st.p1 != null ? { time: t, value: st.p1 } : { time: t });

    const inPhase4 = st && st.phase === 4 && st.zoneStart != null && st.zoneEnd != null;
    zTopData.push(inPhase4 ? { time: t, value: st.zoneStart } : { time: t });
    zBotData.push(inPhase4 ? { time: t, value: st.zoneEnd } : { time: t });

    if (inPhase4) {
      if (
        activeSeg &&
        activeSeg.top === st.zoneStart &&
        activeSeg.bottom === st.zoneEnd &&
        activeSeg.i2 === mappedIdx - 1
      ) {
        activeSeg.i2 = mappedIdx;
      } else {
        if (activeSeg) zoneSegments.push(activeSeg);
        activeSeg = { i1: mappedIdx, i2: mappedIdx, top: st.zoneStart, bottom: st.zoneEnd };
      }
    } else if (activeSeg) {
      zoneSegments.push(activeSeg);
      activeSeg = null;
    }

    entryData.push(st?.entryPrice != null ? { time: t, value: st.entryPrice } : { time: t });
    slData.push(st?.slPrice != null ? { time: t, value: st.slPrice } : { time: t });
  }
  if (activeSeg) zoneSegments.push(activeSeg);

  tvChart.candleSeries.setData(cData);
  tvChart.volumeSeries.setData(vData);
  tvChart.p2Series.setData(p2Data);
  tvChart.p1Series.setData(p1Data);
  tvChart.zoneTopSeries.setData(zTopData);
  tvChart.zoneBotSeries.setData(zBotData);
  tvChart.entrySeries.setData(entryData);
  tvChart.slSeries.setData(slData);
  tvChart.fibPrimitive.setSegments(zoneSegments);

  // Clear old price lines and add active setup/trade lines
  for (const pl of tvChart.priceLines) {
    try { tvChart.candleSeries.removePriceLine(pl); } catch {}
  }
  tvChart.priceLines = [];

  const ev = detail.evaluation || {};
  const addLevelLine = (price, color, title, style = LineStyle.Dashed) => {
    if (price === null || price === undefined || !Number.isFinite(Number(price))) return;
    tvChart.priceLines.push(
      tvChart.candleSeries.createPriceLine({
        price: Number(price),
        color,
        lineWidth: 1,
        lineStyle: style,
        axisLabelVisible: true,
        title,
      }),
    );
  };

  if (ev.phase === 3 || ev.phase === 4) {
    addLevelLine(ev.p2, "#10b981", "P2", LineStyle.Dashed);
    addLevelLine(ev.p1, "#94a3b8", "P1", LineStyle.Dashed);
  }
  if (ev.phase === 4 && ev.p1 != null && ev.p2 != null) {
    const cfg = detail.effectiveConfig || state.data?.effectiveConfig || state.data?.config || { zoneStartFib: 0.5, zoneEndFib: 0.786 };
    const isShort = (detail.side || ev.side) === "SHORT";
    const zTop = isShort
      ? ev.p2 + cfg.zoneStartFib * (ev.p1 - ev.p2)
      : ev.p2 - cfg.zoneStartFib * (ev.p2 - ev.p1);
    const zBot = isShort
      ? ev.p2 + cfg.zoneEndFib * (ev.p1 - ev.p2)
      : ev.p2 - cfg.zoneEndFib * (ev.p2 - ev.p1);
    addLevelLine(zTop, "#f59e0b", String(cfg.zoneStartFib), LineStyle.Dotted);
    addLevelLine(zBot, "#06b6d4", String(cfg.zoneEndFib), LineStyle.Dotted);
  }

  // Event & Trade markers sorted strictly ascending by time
  const markerRows = [];
  for (const item of ev.events || []) {
    const t = indexToTime.get(item.barIndex) ?? toEpochSec(item.date);
    if (!t || !tvChart.barByTime.has(t)) continue;
    if (item.type === "BREAKOUT") {
      const isShort = item.side === "SHORT" || (detail.side === "SHORT");
      markerRows.push({
        time: t,
        position: isShort ? "aboveBar" : "belowBar",
        color: "#06b6d4",
        shape: isShort ? "arrowDown" : "arrowUp",
        text: isShort ? "BD" : "BO",
      });
    } else if (item.type === "ZONE_HIT") {
      markerRows.push({ time: t, position: "belowBar", color: "#f59e0b", shape: "circle", text: "Fib" });
    } else if (item.type === "ENTRY_LONG") {
      markerRows.push({ time: t, position: "belowBar", color: "#3b82f6", shape: "arrowUp", text: "LONG" });
    } else if (item.type === "ENTRY_SHORT") {
      markerRows.push({ time: t, position: "aboveBar", color: "#ef4444", shape: "arrowDown", text: "SHORT" });
    } else if (item.type === "TRAIL_UP" || item.type === "SL_TRAIL") {
      markerRows.push({ time: t, position: "belowBar", color: "#fb923c", shape: "circle", text: "SL↑" });
    } else if (item.type === "TRAIL_DOWN") {
      markerRows.push({ time: t, position: "aboveBar", color: "#fb923c", shape: "circle", text: "SL↓" });
    } else if (item.type === "EXIT") {
      const win = !/Net PnL:\s*Rs\s*-/i.test(item.detail || "");
      markerRows.push({
        time: t,
        position: "aboveBar",
        color: win ? "#10b981" : "#ef4444",
        shape: "arrowDown",
        text: "EXIT",
      });
    }
  }
  markerRows.sort((a, b) => a.time - b.time);
  tvChart.markersPlugin.setMarkers(markerRows);

  const viewKey = `${detail.symbol}|${detail.tradeDate}|${detail.side || "LONG"}`;
  if (tvChart.lastRenderedKey !== viewKey) {
    tvChart.lastRenderedKey = viewKey;
    chart.timeScale().fitContent();
  }

  const latest = Array.from(tvChart.barByTime.values()).pop() || null;
  updateChartHud(latest);
}

// Config modal
function openConfigModal() {
  const cfg = state.data?.config;
  if (!cfg) return;
  for (const el of els.configForm.elements) {
    if (!el.name) continue;
    el.value = String(cfg[el.name] ?? "");
  }
  els.configModal.classList.remove("hidden");
}

els.configBtn.addEventListener("click", openConfigModal);
els.closeConfigBtn.addEventListener("click", () => els.configModal.classList.add("hidden"));
els.configBackdrop.addEventListener("click", () => els.configModal.classList.add("hidden"));

els.configForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const payload = {};
  for (const el of els.configForm.elements) {
    if (!el.name) continue;
    if (el.value === "true" || el.value === "false") {
      payload[el.name] = el.value === "true";
    } else {
      payload[el.name] = Number(el.value);
    }
  }
  await fetch("/api/config", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  els.configModal.classList.add("hidden");
  await fetchState();
});

els.dateSelect.addEventListener("change", () => {
  state.date = els.dateSelect.value;
  state.selectedSymbol = null;
  state.selectedSymbolDate = null;
  fetchState();
});
els.universeSelect.addEventListener("change", () => {
  state.universe = els.universeSelect.value;
  fetchState();
});
els.refreshBtn.addEventListener("click", fetchState);

function playAlertTone(type) {
  if (!state.alertsEnabled) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs = type === "ENTRY_LONG" ? [587.33, 880] : type === "TRAIL_UP" ? [659.25, 783.99] : [440, 329.63];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = f;
      gain.gain.setValueAtTime(0.08, now + idx * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.12 + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.12);
      osc.stop(now + idx * 0.12 + 0.2);
    });
  } catch {
    // AudioContext may require user interaction first
  }
}

function showAlertToast(al) {
  const el = document.createElement("div");
  el.className = `toast ${al.type || "ENTRY_LONG"}`;
  const label =
    al.type === "ENTRY_LONG"
      ? "NEW LONG ENTRY"
      : al.type === "ENTRY_SHORT"
        ? "NEW SHORT ENTRY"
        : al.type === "TRAIL_UP"
          ? "TRAILING SL UP"
          : al.type === "TRAIL_DOWN"
            ? "TRAILING SL DOWN"
            : "TRADE EXIT";
  const side = al.side || (al.type === "ENTRY_SHORT" || al.type === "TRAIL_DOWN" ? "short" : "long");
  const varTag = al.variationName ? ` <span class="hint">[${al.variationName}]</span>` : "";
  el.innerHTML = `
    <div class="toast-title">
      <span>${al.symbol} &bull; ${label}${varTag}</span>
      <span>${fmtTime(al.date)}</span>
    </div>
    <div class="toast-body">${al.detail || ""}</div>
  `;
  el.addEventListener("click", () => {
    if (al.variationId && al.variationId !== state.variation) {
      state.variation = al.variationId;
      state.selectedSymbol = al.symbol;
      state.selectedSymbolDate = al.tradeDate || null;
      state.selectedSide = side.toLowerCase();
      fetchState();
    } else {
      selectSymbol(al.symbol, true, al.tradeDate || null, side.toLowerCase());
    }
    el.remove();
  });
  els.alertToastContainer.prepend(el);
  setTimeout(() => el.remove(), 12000);
}

function fireTradeAlert(al) {
  showAlertToast(al);
  playAlertTone(al.type);
  if (state.alertsEnabled && "Notification" in window && Notification.permission === "granted") {
    const label =
      al.type === "ENTRY_LONG"
        ? "LONG Entry"
        : al.type === "ENTRY_SHORT"
          ? "SHORT Entry"
          : al.type === "TRAIL_UP"
            ? "Trailing SL Up"
            : al.type === "TRAIL_DOWN"
              ? "Trailing SL Down"
              : "Trade Exit";
    const prefix = al.variationName ? `[${al.variationName}] ` : "";
    new Notification(`${prefix}${al.symbol} — ${label}`, { body: al.detail || "" });
  }
}

let kitePollTimer = null;

function resetSyncButtons() {
  if (els.historySync1dBtn) { els.historySync1dBtn.disabled = false; els.historySync1dBtn.textContent = "Sync 1D"; }
  if (els.historySyncBtn) { els.historySyncBtn.disabled = false; els.historySyncBtn.textContent = "Sync 5D"; }
  if (els.historySync1mBtn) { els.historySync1mBtn.disabled = false; els.historySync1mBtn.textContent = "Sync 1M"; }
  if (els.historySync100dBtn) { els.historySync100dBtn.disabled = false; els.historySync100dBtn.textContent = "Sync 100D"; }
}

function stopKiteLoginPoll() {
  if (kitePollTimer) {
    clearInterval(kitePollTimer);
    kitePollTimer = null;
  }
}

function closeKiteLoginModal() {
  stopKiteLoginPoll();
  els.kiteLoginModal?.classList.add("hidden");
}

async function checkKiteLogin({ autoStart = true, closeOnSuccess = true } = {}) {
  try {
    const res = await fetch("/api/kite/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ autoStart, backfillToday: true }),
    });
    const data = await res.json();
    if (state.data) state.data.kite = data;
    renderKiteStatus(data);
    renderEmptyDbBanner();
    if (data.session?.loggedIn) {
      if (els.kiteLoginStatusText) {
        els.kiteLoginStatusText.textContent = `Signed in as ${data.session.userId || "Kite user"} — starting live WebSocket stream!`;
      }
      if (closeOnSuccess) {
        setTimeout(() => closeKiteLoginModal(), 600);
      }
      await fetchState();
    } else if (els.kiteLoginStatusText) {
      els.kiteLoginStatusText.textContent = data.session?.error || "Waiting for `kite auth login` to complete in terminal...";
    }
  } catch (err) {
    if (els.kiteLoginStatusText) els.kiteLoginStatusText.textContent = `Check failed: ${err.message}`;
  }
}

async function openKiteLoginModal(launch = true) {
  els.kiteLoginModal?.classList.remove("hidden");
  if (els.kiteLoginStatusText) els.kiteLoginStatusText.textContent = "Checking Kite CLI session...";
  if (launch) {
    try {
      const r = await fetch("/api/kite/login", { method: "POST" });
      const j = await r.json();
      if (els.kiteLoginStatusText) els.kiteLoginStatusText.textContent = j.message || "Run `kite auth login` in your terminal.";
    } catch {
      if (els.kiteLoginStatusText) els.kiteLoginStatusText.textContent = "Run `kite auth login` in your terminal.";
    }
  }
  stopKiteLoginPoll();
  kitePollTimer = setInterval(() => checkKiteLogin({ autoStart: true, closeOnSuccess: true }), 5000);
}

async function triggerHistorySync(range, btn) {
  const orig = btn.textContent;
  btn.disabled = true;
  btn.textContent = `Syncing (${range})...`;
  try {
    const res = await fetch("/api/history/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ range, async: true }),
    });
    if (res.status === 401) {
      const data = await res.json().catch(() => ({}));
      if (state.data && data.session) state.data.kite = data;
      renderKiteStatus(data);
      renderEmptyDbBanner();
      btn.textContent = orig;
      btn.disabled = false;
      openKiteLoginModal(false);
    }
  } catch {
    btn.textContent = orig;
    btn.disabled = false;
  }
}

els.historySync1dBtn?.addEventListener("click", () => triggerHistorySync("1d", els.historySync1dBtn));
els.historySyncBtn?.addEventListener("click", () => triggerHistorySync("5d", els.historySyncBtn));
els.historySync1mBtn?.addEventListener("click", () => triggerHistorySync("1mo", els.historySync1mBtn));
els.historySync100dBtn?.addEventListener("click", () => triggerHistorySync("100d", els.historySync100dBtn));
els.bannerSync5dBtn?.addEventListener("click", () => triggerHistorySync("5d", els.bannerSync5dBtn));
els.bannerSync1mBtn?.addEventListener("click", () => triggerHistorySync("1mo", els.bannerSync1mBtn));
els.bannerLoginBtn?.addEventListener("click", () => openKiteLoginModal(true));

els.kiteLoginBtn?.addEventListener("click", () => openKiteLoginModal(true));
els.closeKiteLoginBtn?.addEventListener("click", closeKiteLoginModal);
els.kiteLoginBackdrop?.addEventListener("click", closeKiteLoginModal);
els.relaunchKiteLoginBtn?.addEventListener("click", () => openKiteLoginModal(true));
els.checkKiteNowBtn?.addEventListener("click", () => checkKiteLogin({ autoStart: true, closeOnSuccess: true }));
els.copyKiteCmdBtn?.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText("kite auth login");
    els.copyKiteCmdBtn.textContent = "Copied!";
    setTimeout(() => (els.copyKiteCmdBtn.textContent = "Copy"), 1500);
  } catch {
    els.copyKiteCmdBtn.textContent = "Copy manually";
  }
});

els.alertsBtn.addEventListener("click", async () => {
  state.alertsEnabled = !state.alertsEnabled;
  if (state.alertsEnabled && "Notification" in window && Notification.permission === "default") {
    try {
      await Notification.requestPermission();
    } catch {}
  }
  els.alertsBtn.textContent = state.alertsEnabled ? "Alerts: ON" : "Alerts: MUTED";
  els.alertsBtn.className = state.alertsEnabled ? "btn btn-primary" : "btn btn-secondary";
});

els.testAlertBtn?.addEventListener("click", async () => {
  if ("Notification" in window && Notification.permission === "default") {
    try { await Notification.requestPermission(); } catch {}
  }
  await fetch("/api/alerts/test", { method: "POST" });
});

els.kitePollBtn?.addEventListener("click", async () => {
  els.kitePollBtn.disabled = true;
  els.kitePollBtn.textContent = "Quoting...";
  try {
    const res = await fetch("/api/kite/poll", { method: "POST" });
    const data = await res.json();
    if (res.status === 401) {
      openKiteLoginModal(false);
    } else {
      renderKiteStatus(data);
      await fetchState();
    }
  } catch {
    if (els.kiteStatusBadge) {
      els.kiteStatusBadge.textContent = "Kite Quote: Err";
      els.kiteStatusBadge.className = "status-pill offline";
    }
  } finally {
    els.kitePollBtn.disabled = false;
    els.kitePollBtn.textContent = "Quote 500";
  }
});

els.kiteStreamBtn?.addEventListener("click", async () => {
  const isRunning = state.data?.kite?.streamer?.running;
  const endpoint = isRunning ? "/api/kite/stop" : "/api/kite/start";
  const res = await fetch(endpoint, { method: "POST" });
  const data = await res.json();
  if (res.status === 401) {
    openKiteLoginModal(false);
    return;
  }
  if (state.data) state.data.kite = data;
  renderKiteStatus(data);
  await fetchState();
});
els.searchInput.addEventListener("input", () => {
  clearTimeout(filterTimer);
  filterTimer = setTimeout(() => {
    state.search = els.searchInput.value;
    state.scannerLimit = PAGE_SIZE;
    renderScanner();
  }, 120);
});

// Event delegation for fast table clicks (1 listener instead of 500)
els.tradesBody.addEventListener("click", (e) => {
  const row = e.target.closest("tr[data-symbol]");
  if (!row) return;
  selectSymbol(row.dataset.symbol, true, row.dataset.date || null, "long");
});
els.scannerBody.addEventListener("click", (e) => {
  const row = e.target.closest("tr[data-symbol]");
  if (!row) return;
  selectSymbol(row.dataset.symbol, true, null, "long");
});

function renderShortTrades() {
  if (!els.shortTradesBody) return;
  const raw = state.data?.shortTrades || [];
  const f = state.shortTradeFilters;
  els.clearShortTradeFiltersBtn?.classList.toggle("hidden", !hasActiveFilters(f));
  updateSortIndicators(els.shortTradesSortRow, state.shortTradeSort);

  let filtered = raw.filter((t) => {
    if (f.symbol && !t.symbol.toLowerCase().includes(f.symbol.toLowerCase())) return false;
    if (f.entryTime && !fmtDateTime(t.entryTime).toLowerCase().includes(f.entryTime.toLowerCase())) return false;
    if (f.minQty && t.qty < Number(f.minQty)) return false;
    if (f.minEntry && t.entryPrice < Number(f.minEntry)) return false;
    if (f.fibSL && !String(t.fibSLRatio ?? "raw").toLowerCase().includes(f.fibSL.toLowerCase())) return false;
    if (f.trailed === "yes" && !(t.slPrice < t.initialSL)) return false;
    if (f.trailed === "no" && t.slPrice < t.initialSL) return false;
    const curPrice = t.status === "OPEN" ? t.ltp ?? t.entryPrice : t.exitPrice;
    if (f.minExit && (curPrice ?? -Infinity) < Number(f.minExit)) return false;
    if (f.minR && (t.achievedR ?? -Infinity) < Number(f.minR)) return false;
    if (f.pnlSign === "win" && !(t.netPnl > 0)) return false;
    if (f.pnlSign === "loss" && t.netPnl > 0) return false;
    if (f.status) {
      if (f.status === "OPEN" && t.status !== "OPEN") return false;
      if (f.status !== "OPEN" && t.exitReason !== f.status) return false;
    }
    return true;
  });

  if (state.shortTradeSort.col) {
    const { col, dir } = state.shortTradeSort;
    filtered = [...filtered].sort((a, b) => {
      const av = col === "exitPrice" ? (a.status === "OPEN" ? a.ltp ?? a.entryPrice : a.exitPrice) : a[col];
      const bv = col === "exitPrice" ? (b.status === "OPEN" ? b.ltp ?? b.entryPrice : b.exitPrice) : b[col];
      return compareValues(av, bv, dir);
    });
  }

  if (filtered.length === 0) {
    els.shortTradesBody.innerHTML = `<tr><td colspan="10" class="empty-cell">No Short trades match current filter for ${state.data?.tradeDate || "today"}.</td></tr>`;
    els.shortTradesFooter?.classList.add("hidden");
    return;
  }

  const shown = filtered.slice(0, state.shortTradesLimit);
  const showFullDate = state.data?.tradeDate === "all";
  els.shortTradesBody.innerHTML = shown
    .map((t) => {
      const isOpen = t.status === "OPEN";
      const curPrice = isOpen ? t.ltp ?? t.entryPrice : t.exitPrice;
      const rText = isOpen
        ? `${fmtNum(t.liveR ?? 0)}R (max ${fmtNum(t.achievedR)}R${t.lockedR !== null ? ` / lock ${t.lockedR}R` : ""})`
        : `max ${fmtNum(t.achievedR)}R${t.lockedR !== null ? ` / lock ${t.lockedR}R` : ""}`;
      const pnlClass = t.netPnl > 0 ? "pos" : t.netPnl < 0 ? "neg" : "";
      const slMoved = t.slPrice < t.initialSL;
      const selectedClass = state.selectedSide === "short" && state.selectedSymbol === t.symbol && (!showFullDate || state.selectedSymbolDate === t.tradeDate) ? "selected" : "";

      return `
        <tr data-symbol="${t.symbol}" data-date="${t.tradeDate || ""}" class="${selectedClass}">
          <td class="sym-cell">${t.symbol}</td>
          <td>${showFullDate ? fmtDateTime(t.entryTime) : fmtTime(t.entryTime)}</td>
          <td>${t.qty}</td>
          <td>${fmtNum(t.entryPrice)}</td>
          <td>${fmtNum(t.initialSL)} <span class="hint">(${t.fibSLRatio ?? "raw"})</span></td>
          <td class="${slMoved ? "pos" : ""}">${fmtNum(t.slPrice)}</td>
          <td>${fmtNum(curPrice)}</td>
          <td>${rText}</td>
          <td class="${pnlClass}">${t.netPnl >= 0 ? "+" : ""}₹${fmtNum(t.netPnl)}</td>
          <td>
            <span class="pill ${isOpen ? "pill-open-short" : "pill-closed"}">
              ${isOpen ? "OPEN SHORT" : t.exitReason || "CLOSED"}
            </span>
          </td>
        </tr>
      `;
    })
    .join("");

  const remaining = filtered.length - shown.length;
  if (remaining > 0) {
    els.shortTradesFooter?.classList.remove("hidden");
    els.shortTradesCountInfo.textContent = `Showing ${shown.length} of ${filtered.length} short trades`;
    els.shortTradesMoreBtn.textContent = `Load more (${remaining} left)`;
    els.shortTradesMoreBtn?.classList.remove("hidden");
  } else {
    els.shortTradesFooter?.classList.toggle("hidden", filtered.length <= PAGE_SIZE);
    if (els.shortTradesCountInfo) els.shortTradesCountInfo.textContent = `Showing all ${filtered.length} short trades`;
    els.shortTradesMoreBtn?.classList.add("hidden");
  }
}

function renderShortScanner() {
  if (!els.shortScannerBody) return;
  const all = state.data?.shortSymbols || [];
  const q = state.shortSearch.trim().toLowerCase();
  const f = state.shortScannerFilters;
  els.clearShortScannerFiltersBtn?.classList.toggle("hidden", !hasActiveFilters(f) && !q);
  updateSortIndicators(els.shortScannerSortRow, state.shortScannerSort);

  let filtered = all.filter((s) => {
    if (state.shortPhaseTab === "active") {
      if (!(s.inTrade || (s.phase >= 1 && s.phase <= 4))) return false;
    } else if (state.shortPhaseTab === "zone_hit") {
      if (!s.zoneHit) return false;
    } else if (state.shortPhaseTab === "scanned") {
      if (s.candleCount <= 0) return false;
    } else if (state.shortPhaseTab !== "all") {
      if (s.phase !== Number(state.shortPhaseTab)) return false;
    }
    if (q) {
      const hay = `${s.symbol} ${s.companyName} ${s.industry}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (f.symbol && !s.symbol.toLowerCase().includes(f.symbol.toLowerCase())) return false;
    if (f.industry && !(s.industry || "").toLowerCase().includes(f.industry.toLowerCase())) return false;
    if (f.phase !== undefined && f.phase !== "" && s.phase !== Number(f.phase)) return false;
    if (f.minBars && s.candleCount < Number(f.minBars)) return false;
    if (f.hasMom) {
      const momTxt = s.momLow !== null && s.momHigh !== null ? `${s.momLow}-${s.momHigh}` : "";
      if (!momTxt.includes(f.hasMom)) return false;
    }
    if (f.minP1 && (s.p1 === null || s.p1 < Number(f.minP1))) return false;
    if (f.minP2 && (s.p2 === null || s.p2 < Number(f.minP2))) return false;
    if (f.zoneHit === "yes" && !s.zoneHit) return false;
    if (f.zoneHit === "no" && s.zoneHit) return false;
    if (f.minLtp && (s.ltp === null || s.ltp < Number(f.minLtp))) return false;
    if (f.stateFilter === "in_trade" && !s.inTrade) return false;
    if (f.stateFilter === "zone_hit" && !s.zoneHit) return false;
    if (f.stateFilter === "traded" && !s.traded) return false;
    if (f.stateFilter === "no_bars" && s.candleCount > 0) return false;
    return true;
  });

  if (state.shortScannerSort.col) {
    const { col, dir } = state.shortScannerSort;
    filtered = [...filtered].sort((a, b) => {
      if (col === "stateSort") {
        const score = (x) => (x.inTrade ? 4 : x.zoneHit && x.phase === 4 ? 3 : x.traded ? 2 : x.zoneHit ? 1 : 0);
        return compareValues(score(a), score(b), dir);
      }
      return compareValues(a[col], b[col], dir);
    });
  } else {
    const phaseOrder = { 4: 1, 3: 2, 2: 3, 1: 4, 5: 5, 0: 6 };
    filtered.sort((a, b) => {
      if (a.inTrade !== b.inTrade) return a.inTrade ? -1 : 1;
      const azh = a.phase === 4 && a.zoneHit;
      const bzh = b.phase === 4 && b.zoneHit;
      if (azh !== bzh) return azh ? -1 : 1;
      const pa = phaseOrder[a.phase] ?? 9;
      const pb = phaseOrder[b.phase] ?? 9;
      if (pa !== pb) return pa - pb;
      if (a.zoneHit !== b.zoneHit) return a.zoneHit ? -1 : 1;
      return a.symbol.localeCompare(b.symbol);
    });
  }

  const shown = filtered.slice(0, state.shortScannerLimit);
  if (shown.length === 0) {
    els.shortScannerBody.innerHTML = `<tr><td colspan="10" class="empty-cell">No short symbols match current filter.</td></tr>`;
    els.shortScannerFooter?.classList.add("hidden");
    return;
  }

  els.shortScannerBody.innerHTML = shown
    .map((s) => {
      const momRange = s.momLow !== null && s.momHigh !== null ? `${fmtNum(s.momLow)}–${fmtNum(s.momHigh)}` : "—";
      const zoneRange = s.zoneStart !== null && s.zoneEnd !== null ? `${fmtNum(s.zoneStart)}–${fmtNum(s.zoneEnd)}` : "—";
      let stateTxt = s.lastBarTime ? `Bar ${fmtTime(s.lastBarTime)}` : "No bars";
      if (s.inTrade) stateTxt = `IN SHORT TRADE`;
      else if (s.traded) stateTxt = `Shorted today${s.zoneHit ? ' <span class="zone-hit-tag">ZH</span>' : ""}`;
      else if (s.zoneHit && s.phase === 4) stateTxt = `Zone Hit! Watching red candle`;
      else if (s.zoneHit) stateTxt = `Zone Hit (Closed)`;

      return `
        <tr data-symbol="${s.symbol}" class="${state.selectedSide === "short" && state.selectedSymbol === s.symbol ? "selected" : ""}">
          <td class="sym-cell">${s.symbol}${s.isNifty50 ? '<span class="n50-tag">N50</span>' : ""}</td>
          <td class="text-col">${s.industry}</td>
          <td><span class="pill pill-p${s.phase}">P${s.phase}: ${s.phaseLabel}</span></td>
          <td>${s.candleCount}</td>
          <td>${momRange}</td>
          <td>${fmtNum(s.p1)}</td>
          <td>${fmtNum(s.p2)}</td>
          <td>${zoneRange}</td>
          <td>${fmtNum(s.ltp)}</td>
          <td class="text-col">${stateTxt}</td>
        </tr>
      `;
    })
    .join("");

  const remaining = filtered.length - shown.length;
  if (remaining > 0) {
    els.shortScannerFooter?.classList.remove("hidden");
    els.shortScannerCountInfo.textContent = `Showing ${shown.length} of ${filtered.length} short symbols`;
    els.shortScannerMoreBtn.textContent = `Load more (${remaining} left)`;
    els.shortScannerMoreBtn?.classList.remove("hidden");
  } else {
    els.shortScannerFooter?.classList.toggle("hidden", filtered.length <= PAGE_SIZE);
    if (els.shortScannerCountInfo) els.shortScannerCountInfo.textContent = `Showing all ${filtered.length} short symbols`;
    els.shortScannerMoreBtn?.classList.add("hidden");
  }
}

els.shortTradesBody?.addEventListener("click", (e) => {
  const row = e.target.closest("tr[data-symbol]");
  if (!row) return;
  selectSymbol(row.dataset.symbol, true, row.dataset.date || null, "short");
});
els.shortScannerBody?.addEventListener("click", (e) => {
  const row = e.target.closest("tr[data-symbol]");
  if (!row) return;
  selectSymbol(row.dataset.symbol, true, null, "short");
});
els.shortSearchInput?.addEventListener("input", () => {
  clearTimeout(filterTimer);
  filterTimer = setTimeout(() => {
    state.shortSearch = els.shortSearchInput.value;
    state.shortScannerLimit = PAGE_SIZE;
    renderShortScanner();
  }, 120);
});
els.shortPhaseTabs?.addEventListener("click", (e) => {
  const btn = e.target.closest(".tab");
  if (!btn) return;
  for (const t of els.shortPhaseTabs.querySelectorAll(".tab")) t.classList.remove("active");
  btn.classList.add("active");
  state.shortPhaseTab = btn.dataset.phase;
  state.shortScannerLimit = PAGE_SIZE;
  renderShortScanner();
});
els.shortTradesSortRow?.addEventListener("click", (e) => {
  const th = e.target.closest("th.sortable[data-sort]");
  if (!th) return;
  const col = th.dataset.sort;
  state.shortTradeSort = { col, dir: state.shortTradeSort.col === col && state.shortTradeSort.dir === "desc" ? "asc" : "desc" };
  renderShortTrades();
});
els.shortScannerSortRow?.addEventListener("click", (e) => {
  const th = e.target.closest("th.sortable[data-sort]");
  if (!th) return;
  const col = th.dataset.sort;
  state.shortScannerSort = { col, dir: state.shortScannerSort.col === col && state.shortScannerSort.dir === "asc" ? "desc" : "asc" };
  renderShortScanner();
});
els.clearShortTradeFiltersBtn?.addEventListener("click", () => {
  state.shortTradeFilters = {};
  state.shortTradesLimit = PAGE_SIZE;
  for (const el of els.shortTradesFilterRow?.querySelectorAll(".col-filter") || []) el.value = "";
  renderShortTrades();
});
els.clearShortScannerFiltersBtn?.addEventListener("click", () => {
  state.shortScannerFilters = {};
  state.shortSearch = "";
  state.shortScannerLimit = PAGE_SIZE;
  if (els.shortSearchInput) els.shortSearchInput.value = "";
  for (const el of els.shortScannerFilterRow?.querySelectorAll(".col-filter") || []) el.value = "";
  renderShortScanner();
});
els.shortTradesMoreBtn?.addEventListener("click", () => {
  state.shortTradesLimit += PAGE_SIZE;
  renderShortTrades();
});
els.shortScannerMoreBtn?.addEventListener("click", () => {
  state.shortScannerLimit += PAGE_SIZE;
  renderShortScanner();
});
els.shortTradesWrap?.addEventListener("scroll", () => {
  if (els.shortTradesWrap.scrollTop + els.shortTradesWrap.clientHeight >= els.shortTradesWrap.scrollHeight - 40) {
    if (!els.shortTradesMoreBtn?.classList.contains("hidden")) {
      state.shortTradesLimit += PAGE_SIZE;
      renderShortTrades();
    }
  }
});
els.shortScannerWrap?.addEventListener("scroll", () => {
  if (els.shortScannerWrap.scrollTop + els.shortScannerWrap.clientHeight >= els.shortScannerWrap.scrollHeight - 40) {
    if (!els.shortScannerMoreBtn?.classList.contains("hidden")) {
      state.shortScannerLimit += PAGE_SIZE;
      renderShortScanner();
    }
  }
});

// Column sorting
els.tradesSortRow?.addEventListener("click", (e) => {
  const th = e.target.closest("th.sortable[data-sort]");
  if (!th) return;
  const col = th.dataset.sort;
  state.tradeSort = {
    col,
    dir: state.tradeSort.col === col && state.tradeSort.dir === "desc" ? "asc" : "desc",
  };
  renderTrades();
});
els.scannerSortRow?.addEventListener("click", (e) => {
  const th = e.target.closest("th.sortable[data-sort]");
  if (!th) return;
  const col = th.dataset.sort;
  state.scannerSort = {
    col,
    dir: state.scannerSort.col === col && state.scannerSort.dir === "asc" ? "desc" : "asc",
  };
  renderScanner();
});

// Inline column filters (debounced)
function bindFilterRow(rowEl, filterObj, renderFn, limitKey) {
  if (!rowEl) return;
  const onChange = (e) => {
    const ctrl = e.target.closest(".col-filter[data-col]");
    if (!ctrl) return;
    const apply = () => {
      filterObj[ctrl.dataset.col] = ctrl.value.trim();
      state[limitKey] = PAGE_SIZE;
      renderFn();
    };
    if (ctrl.tagName === "SELECT") apply();
    else {
      clearTimeout(filterTimer);
      filterTimer = setTimeout(apply, 120);
    }
  };
  rowEl.addEventListener("input", onChange);
  rowEl.addEventListener("change", onChange);
}
bindFilterRow(els.tradesFilterRow, state.tradeFilters, renderTrades, "tradesLimit");
bindFilterRow(els.scannerFilterRow, state.scannerFilters, renderScanner, "scannerLimit");
bindFilterRow(els.shortTradesFilterRow, state.shortTradeFilters, renderShortTrades, "shortTradesLimit");
bindFilterRow(els.shortScannerFilterRow, state.shortScannerFilters, renderShortScanner, "shortScannerLimit");

els.clearTradeFiltersBtn?.addEventListener("click", () => {
  state.tradeFilters = {};
  state.tradesLimit = PAGE_SIZE;
  for (const el of els.tradesFilterRow?.querySelectorAll(".col-filter") || []) el.value = "";
  renderTrades();
});
els.clearScannerFiltersBtn?.addEventListener("click", () => {
  state.scannerFilters = {};
  state.search = "";
  state.scannerLimit = PAGE_SIZE;
  els.searchInput.value = "";
  for (const el of els.scannerFilterRow?.querySelectorAll(".col-filter") || []) el.value = "";
  renderScanner();
});

// Lazy load more button & infinite scroll near bottom
els.tradesMoreBtn?.addEventListener("click", () => {
  state.tradesLimit += PAGE_SIZE;
  renderTrades();
});
els.scannerMoreBtn?.addEventListener("click", () => {
  state.scannerLimit += PAGE_SIZE;
  renderScanner();
});
els.tradesWrap?.addEventListener("scroll", () => {
  if (els.tradesWrap.scrollTop + els.tradesWrap.clientHeight >= els.tradesWrap.scrollHeight - 40) {
    if (!els.tradesMoreBtn?.classList.contains("hidden")) {
      state.tradesLimit += PAGE_SIZE;
      renderTrades();
    }
  }
});
els.scannerWrap?.addEventListener("scroll", () => {
  if (els.scannerWrap.scrollTop + els.scannerWrap.clientHeight >= els.scannerWrap.scrollHeight - 40) {
    if (!els.scannerMoreBtn?.classList.contains("hidden")) {
      state.scannerLimit += PAGE_SIZE;
      renderScanner();
    }
  }
});

els.variationTabs?.addEventListener("click", (e) => {
  const btn = e.target.closest(".tab[data-variation]");
  if (!btn) return;
  const nextVar = btn.dataset.variation;
  if (nextVar === state.variation) return;
  state.variation = nextVar;
  state.selectedSymbol = null;
  state.selectedSymbolDate = null;
  state.tradesLimit = PAGE_SIZE;
  state.scannerLimit = PAGE_SIZE;
  state.shortTradesLimit = PAGE_SIZE;
  state.shortScannerLimit = PAGE_SIZE;
  for (const t of els.variationTabs.querySelectorAll(".tab")) t.classList.remove("active");
  btn.classList.add("active");
  fetchState();
});

els.toggleRulesBtn?.addEventListener("click", () => {
  state.showRules = !state.showRules;
  els.variationRulesBox?.classList.toggle("hidden", !state.showRules);
});

els.phaseTabs.addEventListener("click", (e) => {
  const btn = e.target.closest(".tab");
  if (!btn) return;
  for (const t of els.phaseTabs.querySelectorAll(".tab")) t.classList.remove("active");
  btn.classList.add("active");
  state.phaseTab = btn.dataset.phase;
  state.scannerLimit = PAGE_SIZE;
  state.userPickedTab = true;
  renderScanner();
});

els.chartModeTabs?.addEventListener("click", (e) => {
  const btn = e.target.closest(".tab");
  if (!btn) return;
  for (const t of els.chartModeTabs.querySelectorAll(".tab")) t.classList.remove("active");
  btn.classList.add("active");
  state.chartMode = btn.dataset.chartMode;
  if (state.symbolDetail) {
    drawChart(state.symbolDetail);
  } else {
    syncChartModeVisibility();
  }
});

els.fitChartBtn?.addEventListener("click", () => {
  tvChart.chart?.timeScale().fitContent();
});

window.addEventListener("resize", () => {
  if (tvChart.chart && els.lwChartContainer && state.chartMode === "strategy") {
    const rect = els.lwChartContainer.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      tvChart.chart.applyOptions({ width: Math.floor(rect.width), height: Math.floor(rect.height) });
    }
  }
});

function connectSSE() {
  const es = new EventSource("/api/stream");
  es.addEventListener("connected", () => {
    els.sseStatus.textContent = "Live SSE";
    els.sseStatus.className = "status-pill live";
  });
  es.addEventListener("update", () => {
    resetSyncButtons();
    fetchState();
  });
  es.addEventListener("kite_status", (e) => {
    try {
      const k = JSON.parse(e.data);
      if (state.data) state.data.kite = { ...(state.data.kite || {}), ...k };
      renderKiteStatus(state.data?.kite || k);
      renderEmptyDbBanner();
    } catch {}
  });
  es.addEventListener("history_progress", (e) => {
    try {
      const p = JSON.parse(e.data);
      if (p.running) {
        const label = `${p.completed}/${p.total}${p.etaSec ? ` (${p.etaSec}s)` : ""}`;
        if (p.range === "1d" && els.historySync1dBtn) els.historySync1dBtn.textContent = label;
        else if (p.range === "1mo" && els.historySync1mBtn) els.historySync1mBtn.textContent = label;
        else if (p.range === "100d" && els.historySync100dBtn) els.historySync100dBtn.textContent = label;
        else if (els.historySyncBtn) els.historySyncBtn.textContent = label;
        if (state.data) state.data.historySync = p;
        renderEmptyDbBanner();
        if (!state.data?.summary?.scannedCount || state.data.summary.scannedCount < 480) {
          fetchState();
        }
      }
    } catch {}
  });
  es.addEventListener("alert", (e) => {
    try {
      fireTradeAlert(JSON.parse(e.data));
    } catch {}
  });
  es.onerror = () => {
    els.sseStatus.textContent = "Reconnecting";
    els.sseStatus.className = "status-pill offline";
  };
}

connectSSE();
fetchState();
