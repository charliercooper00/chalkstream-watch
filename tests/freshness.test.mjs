import test from 'node:test';
import assert from 'node:assert/strict';
import '../freshness.js';

const {reading, snapshotWarning, trend, height} = globalThis.Freshness;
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
