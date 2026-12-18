import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.resolve(__dirname, "..", "data");

/**
 * Parse a simple CSV line handling quoted fields.
 */
function parseCsvLine(line) {
  const fields = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      fields.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

function readCsvObjects(filePath) {
  const raw = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];
  const headers = parseCsvLine(lines[0]);
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const vals = parseCsvLine(lines[i]);
    const obj = {};
    for (let j = 0; j < headers.length; j++) {
      obj[headers[j]] = vals[j] ?? "";
    }
    rows.push(obj);
  }
  return rows;
}

export function buildInstrumentsCatalog() {
  const n500Path = path.join(DATA_DIR, "ind_nifty500list.csv");
  const n50Path = path.join(DATA_DIR, "ind_nifty50list.csv");
  const kitePath = path.join(DATA_DIR, "kite_nse_instruments.csv");
  const outPath = path.join(DATA_DIR, "nifty500_instruments.json");

  const n500Rows = readCsvObjects(n500Path);
  const n50Rows = fs.existsSync(n50Path) ? readCsvObjects(n50Path) : [];
  const n50Set = new Set(n50Rows.map((r) => r.Symbol));

  const kiteRows = readCsvObjects(kitePath);
  const kiteBySymbol = new Map();
  for (const row of kiteRows) {
    if (row.exchange === "NSE" && row.segment === "NSE" && row.instrument_type === "EQ") {
      kiteBySymbol.set(row.tradingsymbol, row);
    }
  }

  const instruments = [];
  const missing = [];

  for (const row of n500Rows) {
    const symbol = row.Symbol;
    const series = row.Series || "EQ";
    if (!symbol || series === "DUMMY") continue;
    const kite = kiteBySymbol.get(symbol) || kiteBySymbol.get(`${symbol}-${series}`);
    if (!kite) {
      missing.push(symbol);
    }
    const kiteSymbol = kite ? kite.tradingsymbol : symbol;
    instruments.push({
      symbol,
      kiteSymbol,
      kiteId: `NSE:${kiteSymbol}`,
      series,
      companyName: row["Company Name"] || kite?.name || symbol,
      industry: row.Industry || "Unknown",
      isin: row["ISIN Code"] || "",
      instrumentToken: kite ? Number(kite.instrument_token) : null,
      exchangeToken: kite ? Number(kite.exchange_token) : null,
      tickSize: kite ? Number(kite.tick_size) || 0.05 : 0.05,
      lotSize: kite ? Number(kite.lot_size) || 1 : 1,
      isNifty50: n50Set.has(symbol),
    });
  }

  const payload = {
    generatedAt: new Date().toISOString(),
    summary: {
      total: instruments.length,
      nifty50Count: instruments.filter((x) => x.isNifty50).length,
      matchedTokens: instruments.filter((x) => x.instrumentToken !== null).length,
      missing,
    },
    instruments,
  };

  fs.writeFileSync(outPath, JSON.stringify(payload, null, 2));
  return payload;
}

export function loadInstrumentsCatalog() {
  const outPath = path.join(DATA_DIR, "nifty500_instruments.json");
  if (!fs.existsSync(outPath)) {
    return buildInstrumentsCatalog();
  }
  return JSON.parse(fs.readFileSync(outPath, "utf8"));
}
