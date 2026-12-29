import { spawn, execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DEFAULT_HISTORICAL_INTERVAL_MS = 400; // ~2.5 req/s (safely under Kite's 3 req/s limit)

export function getISTNow(nowMs = Date.now()) {
  const ist = new Date(nowMs + 330 * 60 * 1000);
  const yyyy = ist.getUTCFullYear();
  const mm = String(ist.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(ist.getUTCDate()).padStart(2, "0");
  const hh = String(ist.getUTCHours()).padStart(2, "0");
  const min = String(ist.getUTCMinutes()).padStart(2, "0");
  const sec = String(ist.getUTCSeconds()).padStart(2, "0");
  return {
    dateKey: `${yyyy}-${mm}-${dd}`,
    timeStr: `${hh}:${min}:${sec}`,
    hhmm: ist.getUTCHours() * 100 + ist.getUTCMinutes(),
    dayOfWeek: ist.getUTCDay(),
  };
}

export function resolveKiteBin() {
  if (process.env.KITE_BIN && fs.existsSync(process.env.KITE_BIN)) {
    return process.env.KITE_BIN;
  }
  const isWin = process.platform === "win32";
  const exe = isWin ? "kite.exe" : "kite";
  const home = os.homedir();
  const candidates = isWin
    ? [
        path.join(process.env.LOCALAPPDATA || "", "Programs", "kite", exe),
        path.join(home, ".local", "bin", exe),
        path.join(home, ".kite", "bin", exe),
        path.join(home, "scoop", "shims", exe),
      ]
    : [
        path.join(home, ".local", "bin", exe),
        path.join(home, ".cargo", "bin", exe),
        "/data/user/0/ai.antigem/files/usr/bin/kite",
        "/usr/local/bin/kite",
      ];

  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p;
  }
  // Fallback to PATH lookup
  return exe;
}

export function buildKiteEnv() {
  const env = { ...process.env };
  if (!env.SSL_CERT_FILE) {
    const certCandidates = [
      env.PREFIX ? path.join(env.PREFIX, "etc", "tls", "cert.pem") : "",
      "/data/user/0/ai.antigem/files/usr/etc/tls/cert.pem",
      "/data/data/ai.antigem/files/usr/etc/tls/cert.pem",
      "/data/data/com.termux/files/usr/etc/tls/cert.pem",
    ];
    for (const c of certCandidates) {
      if (c && fs.existsSync(c)) {
        env.SSL_CERT_FILE = c;
        break;
      }
    }
  }
  return env;
}

export function buildKiteInvocation(bin, args) {
  if (process.platform === "win32" || fs.existsSync("/etc/resolv.conf")) {
    return { cmd: bin, args };
  }
  const env = process.env;
  const prefix = env.PREFIX || "";
  const prootCandidates = [
    prefix ? path.join(prefix, "bin", "proot") : "",
    "/data/user/0/ai.antigem/files/usr/bin/proot",
    "/data/data/ai.antigem/files/usr/bin/proot",
    "/data/data/com.termux/files/usr/bin/proot",
  ];
  const resolvCandidates = [
    prefix ? path.join(prefix, "etc", "resolv.conf") : "",
    "/data/user/0/ai.antigem/files/usr/etc/resolv.conf",
    "/data/data/ai.antigem/files/usr/etc/resolv.conf",
    "/data/data/com.termux/files/usr/etc/resolv.conf",
  ];
  const certCandidates = [
    env.SSL_CERT_FILE || "",
    prefix ? path.join(prefix, "etc", "tls", "cert.pem") : "",
    "/data/user/0/ai.antigem/files/usr/etc/tls/cert.pem",
    "/data/data/ai.antigem/files/usr/etc/tls/cert.pem",
    "/data/data/com.termux/files/usr/etc/tls/cert.pem",
  ];

  const proot = prootCandidates.find((p) => p && fs.existsSync(p));
  const resolv = resolvCandidates.find((p) => p && fs.existsSync(p));
  const cert = certCandidates.find((p) => p && fs.existsSync(p));

  if (proot && resolv && cert) {
    return {
      cmd: proot,
      args: [
        "-b",
        `${resolv}:/etc/resolv.conf`,
        "-b",
        `${cert}:/etc/ssl/certs/ca-certificates.crt`,
        bin,
        ...args,
      ],
    };
  }
  return { cmd: bin, args };
}

function runKiteJson(args, { timeoutMs = 15000 } = {}) {
  const bin = resolveKiteBin();
  const inv = buildKiteInvocation(bin, ["--json", ...args]);
  return new Promise((resolve) => {
    execFile(
      inv.cmd,
      inv.args,
      { timeout: timeoutMs, maxBuffer: 25 * 1024 * 1024, env: buildKiteEnv() },
      (err, stdout, stderr) => {
      const rawOut = String(stdout || "").trim();
      const rawErr = String(stderr || "").trim();
      let parsed = null;
      if (rawOut) {
        try {
          parsed = JSON.parse(rawOut);
        } catch {
          parsed = null;
        }
      }
      if (err) {
        const notInstalled = err.code === "ENOENT";
        const errType = parsed?.error_type || parsed?.type || (notInstalled ? "NotInstalled" : "CliError");
        const errMsg = parsed?.message || parsed?.error || rawErr || err.message || "kite-cli failed";
        resolve({
          ok: false,
          notInstalled,
          exitCode: err.code ?? 1,
          errorType: errType,
          error: errMsg,
          data: parsed,
          stderr: rawErr,
        });
        return;
      }
      resolve({ ok: true, notInstalled: false, exitCode: 0, data: parsed, raw: rawOut, stderr: rawErr });
    });
  });
}

function isAuthError(res) {
  const text = `${res?.errorType || ""} ${res?.error || ""} ${res?.stderr || ""}`;
  return /TokenException|session.*expired|not logged|kite auth login|unauthorized|invalid.*token/i.test(text);
}

function isCloudflareError(res) {
  const text = `${res?.errorType || ""} ${res?.error || ""} ${res?.stderr || ""}`;
  return /CloudflareBlocked|Cloudflare blocked/i.test(text);
}

export async function checkKiteSession({ live = true } = {}) {
  const bin = resolveKiteBin();
  const args = live ? ["doctor"] : ["doctor", "--no-live"];
  const res = await runKiteJson(args, { timeoutMs: 12000 });
  const doc = res.data || {};
  const installed = !res.notInstalled;
  const userId = doc?.auth?.user_id?.value || null;
  const hasToken = Boolean(doc?.auth?.access_token?.present);
  const apiOk = live ? Boolean(doc?.api?.ok ?? doc?.ok) : hasToken;
  const loggedIn = installed && hasToken && (live ? apiOk && doc?.ok !== false : true);

  let error = null;
  if (!installed) {
    error = "kite-cli binary not found. Install from https://github.com/zerodha/kite-cli";
  } else if (!hasToken) {
    error = "Not logged in — run `kite auth login`";
  } else if (live && !loggedIn) {
    error = doc?.api?.error || doc?.api?.reason || res.error || "Kite session expired — run `kite auth login`";
  }

  return {
    installed,
    binary: bin,
    version: doc?.version || null,
    loggedIn,
    hasToken,
    userId,
    configPath: doc?.config?.path || null,
    apiRoot: doc?.api_root || null,
    tickerUrl: doc?.ticker_url || null,
    needsLogin: installed && !loggedIn,
    error,
    checkedAt: new Date().toISOString(),
  };
}

export function launchKiteLogin() {
  const bin = resolveKiteBin();
  const command = `"${bin}" auth login`;

  if (process.platform === "win32") {
    try {
      // Spawn an interactive native CMD window running `kite auth login` on the host machine
      const child = spawn("cmd.exe", ["/c", "start", "Kite Auth Login", "cmd.exe", "/k", `${bin} auth login`], {
        detached: true,
        stdio: "ignore",
        windowsHide: false,
      });
      child.unref();
      return {
        ok: true,
        launched: true,
        platform: "win32",
        command: "kite auth login",
        message: "Opened interactive Kite Auth Login terminal window on host PC.",
      };
    } catch (err) {
      return {
        ok: true,
        launched: false,
        platform: "win32",
        command: "kite auth login",
        message: `Could not open terminal automatically (${err.message}). Run \`kite auth login\` manually.`,
      };
    }
  }

  if (process.platform === "darwin") {
    try {
      const child = spawn(
        "osascript",
        ["-e", `tell application "Terminal" to do script "${bin.replace(/"/g, '\\"')} auth login"`, "-e", 'tell application "Terminal" to activate'],
        { detached: true, stdio: "ignore" },
      );
      child.unref();
      return {
        ok: true,
        launched: true,
        platform: "darwin",
        command: "kite auth login",
        message: "Opened Terminal.app running `kite auth login`.",
      };
    } catch (err) {
      return {
        ok: true,
        launched: false,
        platform: "darwin",
        command: "kite auth login",
        message: `Could not open Terminal automatically (${err.message}). Run \`kite auth login\` manually.`,
      };
    }
  }

  // Linux desktop vs Termux / headless
  const hasDisplay = Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
  if (hasDisplay) {
    for (const [term, args] of [
      ["x-terminal-emulator", ["-e", bin, "auth", "login"]],
      ["gnome-terminal", ["--", bin, "auth", "login"]],
      ["konsole", ["-e", bin, "auth", "login"]],
      ["xterm", ["-e", bin, "auth", "login"]],
    ]) {
      try {
        const child = spawn(term, args, { detached: true, stdio: "ignore" });
        child.unref();
        return {
          ok: true,
          launched: true,
          platform: "linux",
          command: "kite auth login",
          message: `Opened ${term} running \`kite auth login\`.`,
        };
      } catch {
        // try next terminal
      }
    }
  }

  return {
    ok: true,
    launched: false,
    platform: process.platform,
    command: "kite auth login",
    rawCommand: command,
    message: "Interactive terminal launch is not available on headless/Termux hosts. Run `kite auth login` in your terminal — this dashboard auto-detects login within seconds.",
  };
}

export function parseKiteTimestampToBucket(ts, fallbackNowMs = Date.now()) {
  if (ts !== null && ts !== undefined && ts !== "") {
    if (typeof ts === "number" && Number.isFinite(ts)) {
      const ms = ts > 1e12 ? ts : ts * 1000;
      const t = getISTNow(ms);
      const [h, m] = t.timeStr.split(":").map(Number);
      const bMin = Math.floor(m / 5) * 5;
      return {
        dateKey: t.dateKey,
        hhmm: h * 100 + m,
        bucketHHMM: h * 100 + bMin,
        bucketIso: `${t.dateKey}T${String(h).padStart(2, "0")}:${String(bMin).padStart(2, "0")}:00+05:30`,
      };
    }
    const s = String(ts).trim();
    const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(s);
    if (m) {
      const dateKey = m[1];
      const h = Number(m[2]);
      const min = Number(m[3]);
      // Treat UTC 'Z' strings explicitly
      if (s.endsWith("Z")) {
        const ms = Date.parse(s);
        if (Number.isFinite(ms)) return parseKiteTimestampToBucket(ms, fallbackNowMs);
      }
      const bMin = Math.floor(min / 5) * 5;
      return {
        dateKey,
        hhmm: h * 100 + min,
        bucketHHMM: h * 100 + bMin,
        bucketIso: `${dateKey}T${String(h).padStart(2, "0")}:${String(bMin).padStart(2, "0")}:00+05:30`,
      };
    }
    const ms = Date.parse(s);
    if (Number.isFinite(ms)) return parseKiteTimestampToBucket(ms, fallbackNowMs);
  }
  return parseKiteTimestampToBucket(fallbackNowMs, fallbackNowMs);
}

export function buildHistoryDateWindow(range = "5d", nowMs = Date.now()) {
  const validRange = ["1d", "5d", "1mo", "100d"].includes(range) ? range : "5d";
  const today = getISTNow(nowMs);
  const daysBack = validRange === "1d" ? 0 : validRange === "5d" ? 7 : validRange === "1mo" ? 32 : 99;
  const start = getISTNow(nowMs - daysBack * 86400 * 1000);
  const toTime = today.hhmm < 1530 && today.hhmm >= 915 ? today.timeStr : "15:30:00";
  return {
    range: validRange,
    from: `${start.dateKey} 09:15:00`,
    to: `${today.dateKey} ${toTime}`,
  };
}

export function normalizeKiteCandles(raw) {
  const rows = Array.isArray(raw) ? raw : Array.isArray(raw?.candles) ? raw.candles : [];
  const byBucket = new Map();

  for (const row of rows) {
    let ts, o, h, l, c, v;
    if (Array.isArray(row)) {
      [ts, o, h, l, c, v] = row;
    } else if (row && typeof row === "object") {
      ts = row.date || row.timestamp || row.time;
      o = row.open;
      h = row.high;
      l = row.low;
      c = row.close;
      v = row.volume;
    } else {
      continue;
    }

    const open = Number(o);
    const high = Number(h);
    const low = Number(l);
    const close = Number(c);
    if (!Number.isFinite(open) || !Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(close)) {
      continue;
    }
    const parsed = parseKiteTimestampToBucket(ts);
    if (!parsed || parsed.hhmm < 915 || parsed.hhmm >= 1530) continue;

    const vol = Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0;
    const existing = byBucket.get(parsed.bucketIso);
    if (!existing) {
      byBucket.set(parsed.bucketIso, {
        date: parsed.bucketIso,
        open: Number(open.toFixed(4)),
        high: Number(high.toFixed(4)),
        low: Number(low.toFixed(4)),
        close: Number(close.toFixed(4)),
        volume: vol,
      });
    } else {
      existing.high = Number(Math.max(existing.high, high).toFixed(4));
      existing.low = Number(Math.min(existing.low, low).toFixed(4));
      existing.close = Number(close.toFixed(4));
      existing.volume += vol;
    }
  }

  return Array.from(byBucket.values()).sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Live WebSocket tick streamer backed by `kite --json stream ticks`.
 * Aggregates real-time ticks into exact 5-minute OHLCV candles (`source = 'kite'`).
 */
export class KiteCliStreamer {
  constructor({ db, catalog, onUpdate, onSessionChange }) {
    this.db = db;
    this.catalog = catalog;
    this.onUpdate = onUpdate;
    this.onSessionChange = onSessionChange;

    this.proc = null;
    this.flushTimer = null;
    this.running = false;
    this.connected = false;
    this.ticksReceived = 0;
    this.lastTickAt = null;
    this.lastFlushAt = null;
    this.lastMatchedCount = 0;
    this.lastError = null;
    this.needsLogin = false;

    this.tokenToSymbol = new Map();
    this.pendingQuotes = new Map();
    this.pendingCandles = new Map();
    this.barState = new Map(); // symbol -> { bucketIso, open, high, low, close, startTotalVol, lastTotalVol }
    this.rebuildTokenMap();
  }

  rebuildTokenMap() {
    this.tokenToSymbol.clear();
    for (const inst of this.catalog.instruments) {
      if (inst.instrumentToken) {
        this.tokenToSymbol.set(Number(inst.instrumentToken), inst.symbol);
      }
    }
  }

  getStatus() {
    return {
      running: this.running,
      connected: this.connected,
      tokensCount: this.tokenToSymbol.size,
      ticksReceived: this.ticksReceived,
      lastTickAt: this.lastTickAt,
      lastFlushAt: this.lastFlushAt,
      lastMatchedCount: this.lastMatchedCount,
      lastError: this.lastError,
      needsLogin: this.needsLogin,
      source: "kite-cli-ws",
    };
  }

  async start() {
    if (this.running) return this.getStatus();
    this.rebuildTokenMap();
    const tokens = Array.from(this.tokenToSymbol.keys());
    if (tokens.length === 0) {
      this.lastError = "No instrument tokens found in nifty500_instruments.json";
      return this.getStatus();
    }

    const bin = resolveKiteBin();
    this.lastError = null;
    this.needsLogin = false;
    this.running = true;
    this.connected = false;

    const args = [
      "--json",
      "stream",
      "ticks",
      "--tokens",
      tokens.join(","),
      "--mode",
      "full",
      "--limit",
      "0",
      "--timeout-seconds",
      "0",
    ];

    let stdoutBuf = "";
    let stderrBuf = "";

    const inv = buildKiteInvocation(bin, args);
    const proc = spawn(inv.cmd, inv.args, { stdio: ["ignore", "pipe", "pipe"], env: buildKiteEnv() });
    this.proc = proc;

    proc.stdout.on("data", (chunk) => {
      stdoutBuf += chunk.toString("utf8");
      let nlIdx;
      while ((nlIdx = stdoutBuf.indexOf("\n")) !== -1) {
        const line = stdoutBuf.slice(0, nlIdx).trim();
        stdoutBuf = stdoutBuf.slice(nlIdx + 1);
        if (!line) continue;
        this.handleStreamLine(line);
      }
    });

    proc.stderr.on("data", (chunk) => {
      const txt = chunk.toString("utf8");
      stderrBuf += txt;
      if (stderrBuf.length > 4000) stderrBuf = stderrBuf.slice(-4000);
      if (/streaming|connected/i.test(txt)) {
        this.connected = true;
      }
    });

    proc.on("error", (err) => {
      this.running = false;
      this.connected = false;
      this.proc = null;
      this.lastError = err.code === "ENOENT" ? "kite-cli not installed" : err.message;
      this.stopFlushTimer();
      this.onSessionChange?.(this.getStatus());
    });

    proc.on("close", (code) => {
      this.stopFlushTimer();
      this.flush();
      const wasRunning = this.running;
      this.running = false;
      this.connected = false;
      this.proc = null;
      if (code !== 0 && wasRunning) {
        if (isAuthError({ error: this.lastError, stderr: stderrBuf })) {
          this.needsLogin = true;
          this.lastError = "Kite session expired — run `kite auth login`";
        } else if (isCloudflareError({ error: this.lastError, stderr: stderrBuf })) {
          this.lastError = "Cloudflare blocked Kite stream request — retry shortly";
        } else if (!this.lastError) {
          this.lastError = stderrBuf.trim().split("\n").pop() || `kite stream exited with code ${code}`;
        }
      }
      this.onSessionChange?.(this.getStatus());
    });

    this.flushTimer = setInterval(() => this.flush(), 2000);
    return this.getStatus();
  }

  stopFlushTimer() {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
  }

  stop() {
    this.running = false;
    this.connected = false;
    this.stopFlushTimer();
    if (this.proc) {
      try {
        this.proc.kill("SIGTERM");
      } catch {}
      this.proc = null;
    }
    this.flush();
    return this.getStatus();
  }

  handleStreamLine(line) {
    let tick;
    try {
      tick = JSON.parse(line);
    } catch {
      return;
    }

    if (tick.error || tick.error_type) {
      const msg = tick.message || tick.error || tick.error_type;
      this.lastError = msg;
      if (isAuthError({ errorType: tick.error_type, error: msg })) {
        this.needsLogin = true;
      }
      return;
    }

    const token = Number(tick.instrument_token);
    const symbol = this.tokenToSymbol.get(token);
    if (!symbol) return;

    const ltp = Number(tick.last_price);
    if (!Number.isFinite(ltp) || ltp <= 0) return;

    this.connected = true;
    this.ticksReceived++;
    this.lastTickAt = new Date().toISOString();

    const totalVol = Number(tick.volume_traded ?? tick.volume ?? 0) || 0;
    const ohlc = tick.ohlc || {};
    const ts = tick.exchange_timestamp || tick.last_trade_time || tick.timestamp || this.lastTickAt;

    this.pendingQuotes.set(symbol, {
      last_price: ltp,
      ohlc: {
        open: Number(ohlc.open) || ltp,
        high: Number(ohlc.high) || ltp,
        low: Number(ohlc.low) || ltp,
        close: Number(ohlc.close) || ltp,
      },
      volume: totalVol,
      timestamp: ts,
    });

    const parsed = parseKiteTimestampToBucket(ts);
    if (!parsed || parsed.hhmm < 915 || parsed.hhmm >= 1530) return;

    const prev = this.barState.get(symbol);
    let bar;
    if (prev && prev.bucketIso === parsed.bucketIso) {
      bar = {
        date: parsed.bucketIso,
        open: prev.open,
        high: Math.max(prev.high, ltp),
        low: Math.min(prev.low, ltp),
        close: ltp,
        volume: Math.max(0, totalVol - prev.startTotalVol),
      };
      this.barState.set(symbol, { ...bar, bucketIso: parsed.bucketIso, startTotalVol: prev.startTotalVol, lastTotalVol: totalVol });
    } else {
      const existing = this.db.getCandle(symbol, parsed.bucketIso);
      if (parsed.bucketHHMM === 915 && Number(ohlc.open) > 0) {
        bar = {
          date: parsed.bucketIso,
          open: Number(ohlc.open),
          high: Math.max(Number(ohlc.high) || ltp, ltp),
          low: Math.min(Number(ohlc.low) || ltp, ltp),
          close: ltp,
          volume: totalVol,
        };
      } else if (existing && existing.source === "kite") {
        bar = {
          date: parsed.bucketIso,
          open: existing.open,
          high: Math.max(existing.high, ltp),
          low: Math.min(existing.low, ltp),
          close: ltp,
          volume: existing.volume,
        };
      } else {
        const startVol = prev ? prev.lastTotalVol : totalVol;
        bar = {
          date: parsed.bucketIso,
          open: ltp,
          high: ltp,
          low: ltp,
          close: ltp,
          volume: Math.max(0, totalVol - startVol),
        };
      }
      this.barState.set(symbol, {
        ...bar,
        bucketIso: parsed.bucketIso,
        startTotalVol: prev ? prev.lastTotalVol : totalVol,
        lastTotalVol: totalVol,
      });
    }

    this.pendingCandles.set(symbol, [bar]);
  }

  flush() {
    if (this.pendingQuotes.size === 0 && this.pendingCandles.size === 0) return;

    const quotesObj = {};
    for (const [sym, q] of this.pendingQuotes.entries()) quotesObj[sym] = q;
    const quotesCount = this.pendingQuotes.size;
    this.pendingQuotes.clear();

    const candlesObj = {};
    for (const [sym, bars] of this.pendingCandles.entries()) candlesObj[sym] = bars;
    const candleSyms = this.pendingCandles.size;
    this.pendingCandles.clear();

    const quotesUpdated = quotesCount > 0 ? this.db.upsertQuotes(quotesObj) : 0;
    const candleStats = candleSyms > 0 ? this.db.upsertCandles(candlesObj, { source: "kite" }) : { candlesUpserted: 0, tradeDates: [] };

    if (this.barState.size > this.lastMatchedCount) {
      this.lastMatchedCount = this.barState.size;
    }
    this.lastFlushAt = new Date().toISOString();

    this.onUpdate?.({
      type: "kite-ws",
      quotesUpdated,
      candlesUpserted: candleStats.candlesUpserted || 0,
      tradeDate: candleStats.tradeDates?.[candleStats.tradeDates.length - 1] || getISTNow().dateKey,
    });
  }

  async snapshotOnce() {
    const t0 = Date.now();
    const instruments = this.catalog.instruments.map((i) => `NSE:${i.symbol}`);
    // Kite allows up to 500 instruments per quote call
    const res = await runKiteJson(["market", "quote", ...instruments.slice(0, 500)], { timeoutMs: 25000 });
    if (!res.ok) {
      this.lastError = res.error;
      if (isAuthError(res)) this.needsLogin = true;
      throw new Error(res.error);
    }

    const data = res.data || {};
    const quotesObj = {};
    const candlesObj = {};
    let tradeDate = getISTNow().dateKey;

    for (const [key, q] of Object.entries(data)) {
      const symbol = key.replace(/^NSE:/, "").trim();
      const ltp = Number(q?.last_price);
      if (!Number.isFinite(ltp) || ltp <= 0) continue;
      const ohlc = q.ohlc || {};
      const totalVol = Number(q.volume ?? 0) || 0;
      const ts = q.timestamp || q.last_trade_time || new Date().toISOString();
      quotesObj[symbol] = {
        last_price: ltp,
        ohlc: {
          open: Number(ohlc.open) || ltp,
          high: Number(ohlc.high) || ltp,
          low: Number(ohlc.low) || ltp,
          close: Number(ohlc.close) || ltp,
        },
        volume: totalVol,
        timestamp: ts,
      };
      const parsed = parseKiteTimestampToBucket(ts);
      if (parsed && parsed.hhmm >= 915 && parsed.hhmm < 1530) {
        tradeDate = parsed.dateKey;
        const existing = this.db.getCandle(symbol, parsed.bucketIso);
        if (!existing) {
          candlesObj[symbol] = [
            {
              date: parsed.bucketIso,
              open: parsed.bucketHHMM === 915 && Number(ohlc.open) > 0 ? Number(ohlc.open) : ltp,
              high: parsed.bucketHHMM === 915 ? Math.max(Number(ohlc.high) || ltp, ltp) : ltp,
              low: parsed.bucketHHMM === 915 ? Math.min(Number(ohlc.low) || ltp, ltp) : ltp,
              close: ltp,
              volume: parsed.bucketHHMM === 915 ? totalVol : 0,
            },
          ];
        }
      }
    }

    const quotesUpdated = this.db.upsertQuotes(quotesObj);
    const candleStats = Object.keys(candlesObj).length > 0 ? this.db.upsertCandles(candlesObj, { skipExisting: true, source: "kite" }) : { candlesUpserted: 0 };
    this.lastMatchedCount = quotesUpdated;
    this.lastFlushAt = new Date().toISOString();
    this.lastError = null;
    this.needsLogin = false;

    const elapsedMs = Date.now() - t0;
    this.db.logScanRun(tradeDate, "kite-quote", quotesUpdated, `Kite CLI snapshot (${elapsedMs}ms)`);
    this.onUpdate?.({
      type: "kite-quote",
      quotesUpdated,
      candlesUpserted: candleStats.candlesUpserted || 0,
      tradeDate,
      elapsedMs,
    });

    return { ok: true, quotesUpdated, candlesUpserted: candleStats.candlesUpserted || 0, matchedCount: quotesUpdated, elapsedMs };
  }
}

/**
 * Throttled historical 5m candle downloader backed exclusively by `kite-cli`.
 * Uses 1 request per stock (up to 100 calendar days per request) at ~2.5 req/s.
 */
export class KiteHistorySyncManager {
  constructor({ db, catalog, onProgress, onComplete, intervalMs = DEFAULT_HISTORICAL_INTERVAL_MS }) {
    this.db = db;
    this.catalog = catalog;
    this.onProgress = onProgress;
    this.onComplete = onComplete;
    this.intervalMs = intervalMs;
    this.cancelRequested = false;
    this.state = {
      running: false,
      range: "5d",
      from: null,
      to: null,
      total: 0,
      completed: 0,
      succeeded: 0,
      failed: 0,
      failedSymbols: [],
      elapsedMs: 0,
      etaSec: 0,
      needsLogin: false,
      lastFinishedAt: null,
      lastError: null,
      source: "kite-cli-historical",
    };
  }

  getStatus() {
    return { ...this.state, failedSymbols: this.state.failedSymbols.slice(0, 20) };
  }

  stop() {
    this.cancelRequested = true;
    return this.getStatus();
  }

  async syncAll({ range = "5d", skipExisting = false, symbols = null } = {}) {
    if (this.state.running) {
      return { skipped: true, reason: "already_running", status: this.getStatus() };
    }

    const window = buildHistoryDateWindow(range);
    const list = symbols
      ? this.catalog.instruments.filter((i) => symbols.includes(i.symbol))
      : this.catalog.instruments;

    const t0 = Date.now();
    this.cancelRequested = false;
    this.state = {
      running: true,
      range: window.range,
      from: window.from,
      to: window.to,
      total: list.length,
      completed: 0,
      succeeded: 0,
      failed: 0,
      failedSymbols: [],
      elapsedMs: 0,
      etaSec: Math.ceil((list.length * this.intervalMs) / 1000),
      needsLogin: false,
      lastFinishedAt: null,
      lastError: null,
      source: "kite-cli-historical",
    };

    let pendingCommit = {};
    let pendingCount = 0;

    const flush = () => {
      if (pendingCount === 0) return;
      const stats = this.db.upsertCandles(pendingCommit, { skipExisting, source: "kite" });
      pendingCommit = {};
      pendingCount = 0;
      this.state.elapsedMs = Date.now() - t0;
      const avgMs = this.state.completed > 0 ? this.state.elapsedMs / this.state.completed : this.intervalMs;
      this.state.etaSec = Math.max(0, Math.ceil(((this.state.total - this.state.completed) * avgMs) / 1000));
      this.onProgress?.({ ...this.getStatus(), tradeDates: stats.tradeDates });
    };

    try {
      for (let i = 0; i < list.length; i++) {
        if (this.cancelRequested) break;
        const inst = list[i];
        const callStart = Date.now();

        if (!inst.instrumentToken) {
          this.state.failed++;
          this.state.failedSymbols.push(inst.symbol);
          this.state.completed++;
          continue;
        }

        const res = await runKiteJson(
          [
            "historical",
            "candles",
            "--instrument-token",
            String(inst.instrumentToken),
            "--interval",
            "5minute",
            "--from",
            window.from,
            "--to",
            window.to,
          ],
          { timeoutMs: 20000 },
        );

        if (!res.ok) {
          this.state.failed++;
          this.state.failedSymbols.push(inst.symbol);
          this.state.lastError = res.error;
          if (isAuthError(res)) {
            this.state.needsLogin = true;
            this.state.completed++;
            flush();
            break;
          }
          if (isCloudflareError(res)) {
            this.state.completed++;
            flush();
            break;
          }
        } else {
          const bars = normalizeKiteCandles(res.data);
          if (bars.length > 0) {
            pendingCommit[inst.symbol] = bars;
            pendingCount++;
            this.state.succeeded++;
          } else {
            this.state.failed++;
            this.state.failedSymbols.push(inst.symbol);
          }
        }

        this.state.completed++;
        if (pendingCount >= 15 || this.state.completed % 20 === 0) {
          flush();
        }

        const spent = Date.now() - callStart;
        const waitMs = Math.max(0, this.intervalMs - spent);
        if (waitMs > 0 && i < list.length - 1 && !this.cancelRequested) {
          await new Promise((r) => setTimeout(r, waitMs));
        }
      }

      flush();
      const todayIST = getISTNow().dateKey;
      if (this.state.succeeded > 0) {
        this.db.logScanRun(
          todayIST,
          `kite-cli-${window.range}`,
          this.state.succeeded,
          `Kite synced ${this.state.succeeded}/${this.state.total} stocks (${window.from.slice(0, 10)}..${window.to.slice(0, 10)})`,
        );
      }
      this.state.elapsedMs = Date.now() - t0;
      this.state.etaSec = 0;
      this.state.lastFinishedAt = new Date().toISOString();
      this.state.running = false;
      this.onComplete?.(this.getStatus());
      return { ok: !this.state.needsLogin && this.state.succeeded > 0, status: this.getStatus() };
    } catch (err) {
      this.state.lastError = err.message || String(err);
      this.state.running = false;
      this.onComplete?.(this.getStatus());
      throw err;
    }
  }
}
