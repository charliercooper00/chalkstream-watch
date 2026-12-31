import test from 'node:test';
import assert from 'node:assert/strict';
import { metresApart, nearRiver, placeAt, riversNear } from '../place-pin.mjs';
import { fromMap, toMap } from '../trip-picture.mjs';
import { editableFields, tripFromForm, usedBefore } from '../diary-core.mjs';

test('a location finds its river, and somewhere far away is too far', () => {
  assert.equal(riversNear(51.1133, -1.4915)[0].river, 'Test'); assert.ok(riversNear(51.1133, -1.4915)[0].metres < 600); // Stockbridge
  assert.equal(riversNear(51.0605, -1.3075)[0].river, 'Itchen'); assert.ok(nearRiver([51.0605, -1.3075], 'Itchen')); // Winchester
  assert.equal(riversNear(51.1725, -1.7845)[0].river, 'Hampshire Avon'); // Amesbury
  assert.ok(riversNear(51.5074, -0.1278)[0].metres > 60000); assert.equal(nearRiver([51.0605, -1.3075], 'Test'), false);
  const [latitude, longitude] = fromMap(...toMap(51.1, -1.5)); assert.ok(Math.abs(latitude - 51.1) < 1e-9 && Math.abs(longitude + 1.5) < 1e-9);
  assert.ok(Math.abs(metresApart([51.1, -1.5], [51.11, -1.5]) - 1113) < 2);
});
test('a pin near a place pinned before picks that place', () => {
  const {pins} = usedBefore([{fishing_date: '2026-06-01', river: 'Test', location: 'beat 3', latitude: 51.2, longitude: -1.4}, {fishing_date: '2026-06-09', river: 'Test', location: 'Beat 3', latitude: 51.1, longitude: -1.5}, {fishing_date: '2026-06-10', river: 'Test', location: 'Beat 4'}]);
  assert.deepEqual(pins, {Test: {'Beat 3': [51.1, -1.5]}});
  assert.equal(placeAt([51.101, -1.5], pins.Test), 'Beat 3'); assert.equal(placeAt([51.104, -1.5], pins.Test), ''); assert.equal(placeAt([51.1, -1.5], undefined), '');
});
test('a trip keeps its pin, can lose it, and older waiting trips send none', () => {
  const form = {fishing_date: '2026-06-01', river: 'Test', catch_count: '2', latitude: '51.1', longitude: '-1.5'};
  assert.equal(tripFromForm(form, 'id', 'A').latitude, 51.1); assert.equal(tripFromForm({...form, latitude: '', longitude: ''}, 'id', 'A').longitude, null);
  assert.equal(editableFields({latitude: null, longitude: null}).latitude, null); assert.equal('latitude' in editableFields({}), false);
});
