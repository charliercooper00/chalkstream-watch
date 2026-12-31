import test from 'node:test';
import assert from 'node:assert/strict';
import '../freshness.js';

const {reading, snapshotWarning, trend, height, rainOutlook, riverOutlook, sewage, water} = globalThis.Freshness;
const now = Date.parse('2026-12-28T12:00:00Z'), hoursAgo = h => now - h * 3600000;
const gauge = {measurement: {value: 1}}, daily = {measurement: {value: 1}, statistic: 'daily mean'};

test('gauge readings are flagged after 48 hours', () => {
  assert.equal(reading(gauge, hoursAgo(47), now).label, 'Reported');
  assert.equal(reading(gauge, hoursAgo(49), now).label, 'Over 48h old');
});
test('a normal two-day publication delay does not flag a daily mean', () => {
  assert.equal(reading(daily, hoursAgo(54), now).label, 'Reported');
  assert.equal(reading(daily, hoursAgo(97), now).kind, 'stale');
});
test('a reading reused after a failed refresh is never shown as freshly reported', () => {
  assert.equal(reading({...gauge, measurement_cached: true}, hoursAgo(1), now).label, 'Earlier reading');
});
test('missing readings and unusable or future times are not presented as current', () => {
  assert.equal(reading({measurement: null}, NaN, now).kind, 'missing');
  assert.equal(reading(gauge, NaN, now).label, 'Time uncertain');
  assert.equal(reading(gauge, hoursAgo(-2), now).label, 'Time uncertain');
});
test('an old or undated snapshot produces a page warning', () => {
  assert.equal(snapshotWarning(new Date(hoursAgo(5)).toISOString(), now), '');
  assert.match(snapshotWarning(new Date(hoursAgo(7)).toISOString(), now), /7 hours ago/);
  assert.match(snapshotWarning(new Date(hoursAgo(72)).toISOString(), now), /3 days ago/);
  assert.match(snapshotWarning(undefined, now), /not known/);
});
const hourly = value => Array.from({length: 73}, (_, i) => ({t: hoursAgo(72 - i), v: value(72 - i)}));
test('a trend compares with the same time a day earlier', () => {
  const level = {parameter: 'level'}, flow = {parameter: 'flow'};
  assert.equal(trend(level, hourly(ago => 0.5 - ago * 0.001)), 'Rising');
  assert.equal(trend(level, hourly(ago => 0.5 + ago * 0.001)), 'Falling');
  assert.equal(trend(level, hourly(ago => 0.5 + 0.05 * Math.sin(ago / 24 * 2 * Math.PI))), 'Steady', 'a daily rhythm');
  assert.equal(trend(flow, hourly(ago => 5 - ago * 0.002)), 'Steady', 'about 1% a day');
  assert.equal(trend({...flow, statistic: 'daily mean'}, [{t: hoursAgo(24), v: 2}, {t: now, v: 2.2}]), '', 'too old to say');
  assert.equal(trend(level, [{t: now, v: 1}]), ''); assert.equal(trend(level, []), '');
});
test('height uses the typical range only where there is one', () => {
  const at = value => height({typical_range: {low: 0.3, high: 0.5}, measurement: {value}});
  assert.deepEqual([at(0.234), at(0.3), at(0.5), at(0.51)], ['Low', 'Normal', 'Normal', 'High']);
  assert.equal(height({measurement: {value: 1}}), ''); assert.equal(height({typical_range: {low: 0, high: 1}, measurement: null}), '');
});
test('the rain outlook drops days gone by and totals the two before today', () => {
  const days = ['28', '29', '30', '31'].map((day, i) => ({date: `2026-12-${day}`, mm: i + 0.5, chance: 50})).concat({date: '2027-01-01', mm: 9, chance: 90});
  const outlook = rainOutlook(days, '2026-12-30');
  assert.equal(outlook.before, 2); assert.deepEqual(outlook.ahead.map(day => day.name), ['Today', 'Thu', 'Fri']);
  const later = rainOutlook(days, '2027-01-02'); assert.equal(later.before, 12.5); assert.deepEqual(later.ahead, []);
  assert.equal(rainOutlook(days, '2026-12-28').before, null);
});

test('flow is judged by the time of year', () => {
  assert.equal(height({parameter: 'flow', measurement: {value: 1}, season: {label: 'Low'}}), 'Low');
});
test('a river outlook names its day and disappears when that day comes', () => {
  const outlook = {label: 'likely', by: '2027-01-02'};
  assert.equal(riverOutlook(outlook, '2026-12-30'), 'Likely to rise by Saturday');
  assert.equal(riverOutlook(outlook, '2027-01-02'), '');
  assert.equal(riverOutlook(undefined, '2026-12-30'), '');
});

test('sewage wording follows what was reported and how long ago', () => {
  const hour = h => new Date(hoursAgo(h)).toISOString(), river = (events, more) => ({watched: 3, offline: 0, checked: hour(1), updated: hour(1), events, ...more});
  assert.equal(sewage(river([{end: null, start: hour(2)}]), now).text, '1 overflow discharging now');
  assert.equal(sewage(river([{end: null, start: hour(9)}], {checked: hour(5)}), now).text, '1 overflow discharging when last checked');
  assert.equal(sewage(river([{end: hour(20)}, {end: hour(30)}, {end: hour(60)}]), now).text, '2 overflows discharged in the last 2 days');
  assert.equal(sewage(river([{end: hour(60)}]), now).kind, 'none');
  assert.equal(sewage(river([], {watched: 0, offline: 3}), now).text, 'monitors offline');
  assert.equal(sewage(river([], {checked: hour(30)}), now).kind, 'unknown');
  assert.equal(sewage(river([], {updated: hour(40)}), now).kind, 'unknown');
  assert.equal(sewage(undefined, now), null);
});

test('warm water is flagged above 19 degrees, and old readings are not shown as current', () => {
  const river = (value, warmest, age = 1) => ({value, warmest, observed_at: new Date(hoursAgo(age)).toISOString(), warmest_at: new Date(hoursAgo(age + 3)).toISOString()});
  assert.equal(water(river(9.47, 9.6), now).text, '9.5°C');
  assert.equal(water(river(9.47, 9.6), now).kind, 'fine');
  assert.equal(water(river(19, 19), now).kind, 'fine');
  assert.equal(water(river(19.4, 20), now).kind, 'warm');
  assert.equal(water(river(17, 20), now).kind, 'warmed');
  assert.equal(water(river(9, 9, 13), now), null);
  assert.equal(water(undefined, now), null);
});
