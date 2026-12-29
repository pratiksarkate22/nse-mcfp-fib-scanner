import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ScannerDB } from "../src/db.mjs";
import {
  parseKiteTimestampToBucket,
  normalizeKiteCandles,
  buildHistoryDateWindow,
} from "../src/kiteCli.mjs";

test("parseKiteTimestampToBucket floors IST timestamps into 5m buckets", () => {
  assert.deepEqual(parseKiteTimestampToBucket("2026-12-29T09:16:27+05:30"), {
    dateKey: "2026-12-29",
    hhmm: 916,
    bucketHHMM: 915,
    bucketIso: "2026-12-29T09:15:00+05:30",
  });
  assert.deepEqual(parseKiteTimestampToBucket("2026-12-29 09:24:59"), {
    dateKey: "2026-12-29",
    hhmm: 924,
    bucketHHMM: 920,
    bucketIso: "2026-12-29T09:20:00+05:30",
  });
});

test("normalizeKiteCandles handles array/object rows, filters market hours, and merges duplicate buckets", () => {
  const arrCandles = normalizeKiteCandles([
    ["2026-12-29T09:10:00+05:30", 100, 101, 99, 100, 10], // pre-market ignored
    ["2026-12-29T09:15:00+05:30", 100, 104, 99, 103, 500],
    ["2026-12-29T09:17:00+05:30", 103, 106, 102, 105, 200], // same bucket merged
    ["2026-12-29T15:30:00+05:30", 105, 105, 105, 105, 0], // post-market ignored
  ]);
  assert.equal(arrCandles.length, 1);
  assert.deepEqual(arrCandles[0], {
    date: "2026-12-29T09:15:00+05:30",
    open: 100,
    high: 106,
    low: 99,
    close: 105,
    volume: 700,
  });

  const objCandles = normalizeKiteCandles({
    candles: [
      { date: "2026-12-29T09:20:00+05:30", open: 105, high: 108, low: 104, close: 107, volume: 300 },
    ],
  });
  assert.equal(objCandles.length, 1);
  assert.equal(objCandles[0].close, 107);
});

test("buildHistoryDateWindow stays inside Kite's 100-day single-call cap", () => {
  const fixedNow = Date.parse("2026-12-29T10:30:00+05:30");
  const w1d = buildHistoryDateWindow("1d", fixedNow);
  assert.equal(w1d.from, "2026-12-29 09:15:00");
  assert.equal(w1d.to, "2026-12-29 10:30:00");

  const w100d = buildHistoryDateWindow("100d", fixedNow);
  assert.equal(w100d.from, "2026-09-21 09:15:00");
  assert.equal(w100d.to, "2026-12-29 10:30:00");
});

test("ScannerDB migrates legacy candles table with source column and respects skipExisting/source", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mcfp-db-test-"));
  const dbPath = path.join(tmpDir, "test.sqlite");
  try {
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

      db.upsertCandles(
        {
          GRAPHITE: [
            { date: "2026-12-18T09:15:00+05:30", open: 90, high: 95, low: 89, close: 92, volume: 10 },
            { date: "2026-12-18T09:20:00+05:30", open: 101, high: 104, low: 100, close: 103, volume: 200 },
          ],
        },
        { skipExisting: true, source: "kite" },
      );

      assert.equal(db.getCandle("GRAPHITE", "2026-12-18T09:15:00+05:30").close, 101);
      assert.equal(db.getCandle("GRAPHITE", "2026-12-18T09:20:00+05:30").close, 103);
      assert.equal(db.getCandle("GRAPHITE", "2026-12-18T09:20:00+05:30").source, "kite");
    } finally {
      db.db.close();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
