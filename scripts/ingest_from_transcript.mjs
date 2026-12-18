import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadInstrumentsCatalog } from "../src/instruments.mjs";
import { ScannerDB } from "../src/db.mjs";

const convIds = process.argv.slice(2);
if (convIds.length === 0) {
  convIds.push("a06aa4a1-0332-478f-9522-ebdb28198a98");
}

const serverUrl = process.env.SCANNER_URL || "http://127.0.0.1:3456";
const catalog = loadInstrumentsCatalog();
const byToken = new Map();
for (const inst of catalog.instruments) {
  if (inst.instrumentToken) byToken.set(inst.instrumentToken, inst.symbol);
}

function maybeParse(v) {
  if (typeof v !== "string") return v;
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
}

const candlesBySymbol = {};
const quotesMap = {};

for (const conversationId of convIds) {
  const logsDir = path.resolve(
    process.env.HOME || "/data/user/0/ai.antigem/files/home",
    ".gemini/antigravity-cli/brain",
    conversationId,
    ".system_generated/logs"
  );
  const compactPath = path.join(logsDir, "transcript.jsonl");
  const fullPath = path.join(logsDir, "transcript_full.jsonl");
  if (!fs.existsSync(compactPath)) {
    console.error(`Missing transcript for ${conversationId}`);
    continue;
  }

  const compactLines = fs.readFileSync(compactPath, "utf8").split(/\r?\n/).filter(Boolean);
  const fullLines = fs.existsSync(fullPath)
    ? fs.readFileSync(fullPath, "utf8").split(/\r?\n/).filter(Boolean)
    : compactLines;

  const steps = compactLines.map((line, idx) => {
    const obj = JSON.parse(line);
    if (obj.truncated_fields && fullLines[idx]) {
      return JSON.parse(fullLines[idx]);
    }
    return obj;
  });

  let pendingCalls = [];
  for (const step of steps) {
    if (step.type === "PLANNER_RESPONSE" && Array.isArray(step.tool_calls)) {
      pendingCalls = [...step.tool_calls];
      continue;
    }
    if (step.type === "GENERIC" && pendingCalls.length > 0) {
      const tc = pendingCalls.shift();
      if (tc?.name !== "call_mcp_tool") continue;
      const args = tc.arguments || tc.args || {};
      const serverName = maybeParse(args.ServerName);
      const toolName = maybeParse(args.ToolName);
      if (serverName !== "kite" || toolName !== "market") continue;

      const mArgs = maybeParse(args.Arguments) || {};
      let content = step.content || "";
      const fileRefMatch = /saved to: file:\/\/([^\s\n]+)/.exec(content);
      if (fileRefMatch && fs.existsSync(fileRefMatch[1])) {
        content = fs.readFileSync(fileRefMatch[1], "utf8");
      }
      const jsonStart = content.indexOf("{");
      if (jsonStart === -1) continue;
      let parsed;
      try {
        parsed = JSON.parse(content.slice(jsonStart));
      } catch {
        continue;
      }

      if (mArgs.mode === "historical" && Array.isArray(parsed.data)) {
        const sym = byToken.get(Number(mArgs.instrument_token));
        if (sym && parsed.data.length > 0) {
          candlesBySymbol[sym] = parsed.data;
        }
      } else if (["ohlc", "quote", "ltp"].includes(mArgs.mode) && parsed.data && typeof parsed.data === "object") {
        Object.assign(quotesMap, parsed.data);
      }
    }
  }
}

const histSymbols = Object.keys(candlesBySymbol);
const quoteSymbols = Object.keys(quotesMap);

const db = new ScannerDB();
if (histSymbols.length > 0) {
  const stats = db.upsertCandles(candlesBySymbol);
  const tradeDate = stats.tradeDates[stats.tradeDates.length - 1] || "2026-12-18";
  db.logScanRun(tradeDate, "kite-mcp-historical", stats.symbolsCount, `Synced ${histSymbols.length} symbols`);
  console.log("DB upserted candles:", stats);
}
if (quoteSymbols.length > 0) {
  const updated = db.upsertQuotes(quotesMap);
  console.log("DB upserted quotes:", updated);
}

// Notify running server if available so SSE updates live browsers
try {
  if (histSymbols.length > 0) {
    await fetch(`${serverUrl}/api/ingest`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: "kite-mcp-historical", candles: candlesBySymbol }),
    });
  }
} catch {
  // Server optional when running offline
}
