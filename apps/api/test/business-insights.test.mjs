import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  movingAverageForecast,
  statisticalAnomalies,
} = require("../src/domain/business-insights.cjs");

test("moving average forecast is stable and bounded", () => {
  const result = movingAverageForecast([
    100, 120, 110, 130, 140, 150, 160, 170,
  ]);
  assert.equal(result.method, "7-day-moving-average");
  assert.equal(result.sourceDays, 8);
  assert.equal(result.forecastDaily, 140);
  assert.equal(result.forecastNext7Days, 980);
});

test("statistical anomalies require enough history and identify outliers", () => {
  assert.deepEqual(
    statisticalAnomalies([
      { day: "2026-01-01", revenue: 100 },
      { day: "2026-01-02", revenue: 100 },
    ]),
    [],
  );
  const anomalies = statisticalAnomalies([
    { day: "2026-01-01", revenue: 100 },
    { day: "2026-01-02", revenue: 100 },
    { day: "2026-01-03", revenue: 100 },
    { day: "2026-01-04", revenue: 1000 },
  ]);
  assert.equal(anomalies.length, 1);
  assert.equal(anomalies[0].day, "2026-01-04");
});
