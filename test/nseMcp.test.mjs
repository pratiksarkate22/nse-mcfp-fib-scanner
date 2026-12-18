import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ScannerDB } from "../src/db.mjs";
import { parseNseTimestampToBucket } from "../src/nseMcp.mjs";

test("parseNseTimestampToBucket floors IST timestamps into 5m buckets", () => {
  assert.deepEqual(parseNseTimestampToBucket("2026-12-18 09:16:27"), {
    dateKey: "2026-12-18",
    hhmm: 916,
    bucketHHMM: 915,
    bucketIso: "2026-12-18T09:15:00+05:30",
  });
  assert.deepEqual(parseNseTimestampToBucket("2026-12-18 09:24:59"), {
    dateKey: "2026-12-18",
    hhmm: 924,
    bucketHHMM: 920,
    bucketIso: "2026-12-18T09:20:00+05:30",
  });
  assert.deepEqual(parseNseTimestampToBucket("2026-12-18 16:00:27"), {
    dateKey: "2026-12-18",
    hhmm: 1600,
    bucketHHMM: 1600,
    bucketIso: "2026-12-18T16:00:00+05:30",
  });
});

test("ScannerDB migrates legacy candles table with source column and respects skipExisting/source", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mcfp-db-test-"));
  const dbPath = path.join(tmpDir, "test.sqlite");
  try {
    // Seed a legacy candles table without the `source` column
    const legacy = new DatabaseSync(dbPath);
    legacy.exec(`
      CREATE TABLE candles (
        symbol TEXT NOT NULL,
        trade_date TEXT NOT NULL,
        bar_time TEXT NOT NULL,
        open REAL NOT NULL,
        high REAL NOT NULL,
        low REAL NOT NULL,
        close REAL NOT NULL,
        volume REAL DEFAULT 0,
        PRIMARY KEY (symbol, bar_time)
      );
      INSERT INTO candles (symbol, trade_date, bar_time, open, high, low, close, volume)
      VALUES ('GRAPHITE', '2026-12-18', '2026-12-18T09:15:00+05:30', 100, 102, 99, 101, 5000);
    `);
    legacy.close();

    const db = new ScannerDB(dbPath);
    try {
      const migrated = db.getCandle("GRAPHITE", "2026-12-18T09:15:00+05:30");
      assert.ok(migrated);
      assert.equal(migrated.source, "kite");
      assert.equal(migrated.close, 101);

      // skipExisting: true preserves existing kite row
      db.upsertCandles(
        {
          GRAPHITE: [
            { date: "2026-12-18T09:15:00+05:30", open: 90, high: 95, low: 89, close: 92, volume: 10 },
            { date: "2026-12-18T09:20:00+05:30", open: 101, high: 104, low: 100, close: 103, volume: 200 },
          ],
        },
        { skipExisting: true, source: "yahoo" },
      );

      const kept = db.getCandle("GRAPHITE", "2026-12-18T09:15:00+05:30");
      assert.equal(kept.close, 101);
      assert.equal(kept.source, "kite");

      const insertedYahoo = db.getCandle("GRAPHITE", "2026-12-18T09:20:00+05:30");
      assert.equal(insertedYahoo.close, 103);
      assert.equal(insertedYahoo.source, "yahoo");

      // skipExisting: false updates existing row and stamps new source
      db.upsertCandles(
        {
          GRAPHITE: [
            { date: "2026-12-18T09:20:00+05:30", open: 101, high: 105, low: 100, close: 104.5, volume: 250 },
          ],
        },
        { skipExisting: false, source: "nse-mcp" },
      );
      const updatedNse = db.getCandle("GRAPHITE", "2026-12-18T09:20:00+05:30");
      assert.equal(updatedNse.close, 104.5);
      assert.equal(updatedNse.source, "nse-mcp");
    } finally {
      db.db.close();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
