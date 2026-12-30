import test from 'node:test';
import assert from 'node:assert/strict';
import { compare, monthDays, skyOf, waterOf, yearSummary, yearsOf } from '../lookback.mjs';

const trips = [
  {fishing_date: '2025-06-01', river: 'Test', catch_count: 9},
  {fishing_date: '2026-06-01', river: 'Test', catch_count: 3, conditions: {weather: {cloud_percent: 90}, river: [{kind: 'flow', value: 5, change: -2}, {kind: 'level', value: 0.3, change: 0.05}]}},
  {fishing_date: '2026-06-14', river: 'Itchen', catch_count: 0},
  {fishing_date: '2026-07-02', river: 'Test', catch_count: 4},
];
test('a year counts only its own trips', () => {
  const year = yearSummary(trips, 2026);
  assert.deepEqual(yearsOf(trips), [2025, 2026]);
  assert.equal(year.trips.length, 3); assert.equal(year.fish, 7); assert.equal(year.best.catch_count, 4);
  assert.deepEqual(year.months[5], {name: 'June', trips: 2, fish: 3});
});
test('a year of blanks has no best trip', () => assert.equal(yearSummary([trips[2]], 2026).best, null));
test('comparisons count blank trips and skip trips with nothing recorded', () => {
  assert.deepEqual(compare(trips, trip => trip.river), [{name: 'Test', trips: 3, average: 5.3}, {name: 'Itchen', trips: 1, average: 0}]);
  assert.deepEqual(compare(trips, waterOf), [{name: 'rising', trips: 1, average: 3}]);
  assert.equal(skyOf(trips[1]), 'overcast'); assert.equal(skyOf(trips[2]), '');
});
test('the calendar starts weeks on Monday and handles leap years', () => {
  assert.equal(monthDays(2026, 5).findIndex(Boolean), 0); // 1 June 2026 is a Monday.
  assert.equal(monthDays(2026, 1).findIndex(Boolean), 6); // 1 February 2026 is a Sunday.
  assert.equal(monthDays(2028, 1).at(-1), '2028-02-29');
});
