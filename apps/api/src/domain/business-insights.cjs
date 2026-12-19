function roundMoney(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function movingAverageForecast(dailyRevenue, historyDays = 56) {
  const values = (Array.isArray(dailyRevenue) ? dailyRevenue : [])
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value) && value >= 0);
  if (!values.length)
    return {
      method: "moving-average",
      historyDays,
      sourceDays: 0,
      forecastDaily: 0,
      forecastNext7Days: 0,
      trendPercent: 0,
    };
  const window = Math.min(7, values.length);
  const recent = values.slice(-window);
  const forecastDaily =
    recent.reduce((sum, value) => sum + value, 0) / recent.length;
  const prior = values.slice(-Math.min(window * 2, values.length), -window);
  const priorAverage = prior.length
    ? prior.reduce((sum, value) => sum + value, 0) / prior.length
    : forecastDaily;
  const trendPercent =
    priorAverage > 0
      ? roundMoney(((forecastDaily - priorAverage) / priorAverage) * 100)
      : 0;
  return {
    method: "7-day-moving-average",
    historyDays,
    sourceDays: values.length,
    forecastDaily: roundMoney(forecastDaily),
    forecastNext7Days: roundMoney(forecastDaily * 7),
    trendPercent,
  };
}

function statisticalAnomalies(dailyRevenue) {
  const rows = Array.isArray(dailyRevenue) ? dailyRevenue : [];
  const values = rows
    .map((row) => Number(row.revenue))
    .filter((value) => Number.isFinite(value) && value >= 0);
  if (values.length < 3) return [];
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance =
    values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  const standardDeviation = Math.sqrt(variance);
  const threshold = Math.max(mean + standardDeviation, mean * 1.5);
  return rows
    .filter((row) => Number(row.revenue) > threshold)
    .map((row) => ({
      day: row.day,
      revenue: roundMoney(row.revenue),
      reason: "revenue-above-statistical-threshold",
      mean: roundMoney(mean),
      threshold: roundMoney(threshold),
    }));
}

module.exports = { movingAverageForecast, statisticalAnomalies };
