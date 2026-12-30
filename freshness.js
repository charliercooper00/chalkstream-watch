"use strict";
// How old a reading or the whole snapshot may be before the page says so.
// Kept separate from app.js so the rules can be tested without a browser.
globalThis.Freshness = (() => {
  const HOUR = 3600000;
  // Telemetry is often sent only once or twice a day, so 48 hours is a missed delivery, not a slow one.
  const GAUGE_HOURS = 48;
  // A daily mean is stamped at the START of its water day and normally appears about two days later.
  const DAILY_HOURS = 96;
  // Snapshots are collected hourly; scheduled runs can start late.
  const SNAPSHOT_HOURS = 6;

  // time: the reading's time in milliseconds, or NaN when unknown.
  function reading(station, time, now) {
    if (!station.measurement) return {label: "Unavailable", kind: "missing"};
    const age = (now - time) / HOUR;
    if (!Number.isFinite(age) || age < -0.25) return {label: "Time uncertain", kind: "stale"};
    const daily = station.statistic === "daily mean";
    if (age > (daily ? DAILY_HOURS : GAUGE_HOURS)) return {label: daily ? "Over 4 days old" : "Over 48h old", kind: "stale"};
    if (station.measurement_cached) return {label: "Earlier reading", kind: "stale"};
    return {label: "Reported", kind: ""};
  }

  // Returns a warning for the top of the page, or "" when the snapshot is recent.
  function snapshotWarning(generatedAt, now) {
    const age = (now - Date.parse(generatedAt)) / HOUR;
    if (!Number.isFinite(age)) return "It is not known when these readings were collected. Treat them as out of date.";
    if (age <= SNAPSHOT_HOURS) return "";
    const text = age >= 48 ? `${Math.floor(age / 24)} days` : `${Math.floor(age)} hours`;
    return `These readings were collected ${text} ago. You may be offline, or the automatic update may have stopped.`;
  }

  return {reading, snapshotWarning};
})();
