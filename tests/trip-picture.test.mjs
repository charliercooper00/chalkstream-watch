import test from 'node:test';
import assert from 'node:assert/strict';
import { mapView, photoCrop, pictureText, toMap, wrap } from '../trip-picture.mjs';
import { RIVER_POINTS } from '../conditions.mjs';

const letters = text => text.length;
test('notes wrap to fit, keep line breaks and are cut with dots', () => {
  assert.deepEqual(wrap('one two three\nfour', 8, 5, letters), ['one two', 'three', 'four']);
  assert.deepEqual(wrap('abcdefghijkl', 5, 5, letters), ['abcde', 'fghij', 'kl']);
  assert.deepEqual(wrap('one two three four', 8, 2, letters), ['one two', 'three…']);
  assert.deepEqual(wrap('  ', 8, 2, letters), []);
});
test('a place or notes he hides are left out', () => {
  const trip = {fishing_date: '2026-06-14', catch_count: 0, location: 'Beat 3', notes: 'Secret', species: null};
  assert.deepEqual([pictureText(trip).place, pictureText(trip).notes, pictureText(trip).caught, pictureText(trip).day.replace(',', '')], ['Beat 3', 'Secret', '0', 'Sunday 14 June 2026']);
  const hidden = pictureText(trip, {place: false, notes: false}); assert.equal(JSON.stringify(hidden).includes('Beat'), false); assert.equal(hidden.notes, '');
});
test('every river has a shape, and its known point is on its map', () => {
  for (const [river, point] of Object.entries(RIVER_POINTS)) {
    const view = mapView(river), [x, y] = toMap(...point);
    assert.ok(x > view.x && x < view.x + view.size && y > view.y && y < view.y + view.size, river);
  }
});
test('a shared photo keeps its shape, and only a very tall one is trimmed', () => {
  assert.deepEqual(photoCrop(1600, 1200, 880, 1000), {top: 0, used: 1200, high: 660});
  const tall = photoCrop(900, 1600, 880, 1000); assert.equal(tall.high, 1000); assert.ok(Math.abs(tall.used - 1022.7) < 0.1 && Math.abs(tall.top * 2 + tall.used - 1600) < 1e-6);
});
