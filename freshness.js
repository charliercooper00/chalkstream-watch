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

  // points: every reading as {t: milliseconds, v: value}, oldest first. Compares the last three hours
  // with the same hours the day before, so a daily rhythm does not look like a trend.
  function trend(station, points) {
    // Daily means are about two days old, so they cannot say what the river is doing now.
    const last = points.at(-1); if (!last || station.statistic === "daily mean") return "";
    const mean = end => { const some = points.filter(p => p.t > end - 3 * HOUR && p.t <= end); return some.length ? some.reduce((sum, p) => sum + p.v, 0) / some.length : NaN; };
    const now = mean(last.t), change = now - mean(last.t - 24 * HOUR);
    if (!Number.isFinite(change)) return "";
    // Under 1 cm of level, or 3% of flow, is no more than the usual wobble of a gauge.
    if (Math.abs(change) < (station.parameter === "level" ? 0.01 : Math.abs(now) * 0.03)) return "Steady";
    return change > 0 ? "Rising" : "Falling";
  }

  // Where the level sits in the Environment Agency's typical range for that gauge. They publish none for flow,
  // so flow is compared with the same time of year in past records.
  function height(station) {
    if (station.season) return station.season.label;
    const range = station.typical_range, value = station.measurement?.value;
    if (!range || !Number.isFinite(value)) return "";
    return value < range.low ? "Low" : value > range.high ? "High" : "Normal";
  }

  // days: {date: "YYYY-MM-DD", mm, chance}. A saved forecast keeps working offline, minus the days gone by.
  function rainOutlook(days, today) {
    const shift = n => { const date = new Date(today + "T12:00:00Z"); date.setUTCDate(date.getUTCDate() + n); return date.toISOString().slice(0, 10); };
    const past = days.filter(day => day.date === shift(-1) || day.date === shift(-2));
    const ahead = days.filter(day => day.date >= today).slice(0, 5).map(day => ({...day, name: day.date === today ? "Today" : new Date(day.date + "T12:00:00Z").toLocaleDateString("en-GB", {weekday: "short", timeZone: "UTC"})}));
    return {ahead, before: past.length === 2 ? Math.round((past[0].mm + past[1].mm) * 10) / 10 : null};
  }

  // Hidden once its last day has come, so an old saved copy never passes for a forecast.
  function riverOutlook(outlook, today) {
    if (!outlook || outlook.by <= today) return "";
    const day = new Date(outlook.by + "T12:00:00Z").toLocaleDateString("en-GB", {weekday: "long", timeZone: "UTC"});
    return {likely: `Likely to rise by ${day}`, slight: `May rise a little by ${day}`, quiet: `No real rise expected by ${day}`}[outlook.label] || "";
  }

  // What the storm overflows on a river have done lately. A discharge that was running when last checked may have
  // stopped since, and "none reported" is not a promise of clean water, so neither is said more strongly than that.
  const RECENT_HOURS = 48;
  function sewage(river, now) {
    if (!river || !(river.watched + river.offline)) return null;
    const checked = Date.parse(river.checked), written = river.updated ? Date.parse(river.updated) : checked;
    if (now - checked > 24 * HOUR || checked - written > 24 * HOUR) return {text: "no recent information", kind: "unknown", running: [], stopped: []};
    const running = river.events.filter(event => !event.end), stopped = river.events.filter(event => event.end && now - Date.parse(event.end) <= RECENT_HOURS * HOUR);
    const count = n => `${n} overflow${n === 1 ? "" : "s"}`;
    if (running.length) return {text: `${count(running.length)} discharging ${now - checked > 3 * HOUR ? "when last checked" : "now"}`, kind: "running", running, stopped};
    if (stopped.length) return {text: `${count(stopped.length)} discharged in the last 2 days`, kind: "recent", running, stopped};
    if (!river.watched) return {text: "monitors offline", kind: "unknown", running, stopped};
    return {text: "no discharges reported in the last 2 days", kind: "none", running, stopped};
  }

  // Above 19°C the Environment Agency suggests not fishing for salmon, trout and grayling.
  const TOO_WARM = 19;
  function water(river, now) {
    if (!river || now - Date.parse(river.observed_at) > 12 * HOUR) return null;
    return {text: `${river.value.toFixed(1)}°C`, kind: river.value > TOO_WARM ? "warm" : river.warmest > TOO_WARM ? "warmed" : "fine"};
  }

  return {reading, snapshotWarning, trend, height, rainOutlook, riverOutlook, sewage, water};
})();
