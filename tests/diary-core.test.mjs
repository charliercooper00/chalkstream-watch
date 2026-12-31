import test from 'node:test';
import assert from 'node:assert/strict';
import { editableFields, readAll, sameOuting, sameSpelling, sendTrip, sessionState, syncPending, tripFromForm, tripsToCsv, usedBefore } from '../diary-core.mjs';

function memoryStore(items) {
  return {items: [...items], async forUser(id) { return this.items.filter(x => x.user_id === id); }, async remove(id) { this.items = this.items.filter(x => x.id !== id); }};
}
test('only the signed-in user’s entries are submitted and removed', async () => {
  const store=memoryStore([{id:'a',user_id:'A'},{id:'b',user_id:'B'}]), sent=[];
  assert.equal(await syncPending(store,'A',async item => sent.push(item.id)),1);
  assert.deepEqual(sent,['a']); assert.deepEqual(store.items,[{id:'b',user_id:'B'}]);
});
test('a failed upload stays queued for another attempt', async () => {
  const store=memoryStore([{id:'a',user_id:'A'}]);
  await assert.rejects(syncPending(store,'A',async () => {throw new Error('timeout');}));
  assert.equal(store.items.length,1);
  await syncPending(store,'A',async () => {}); assert.equal(store.items.length,0);
});
test('a corrupt store cannot send another user’s entry', async () => {
  const store={async forUser() { return [{id:'b',user_id:'B'}]; }, async remove() { throw new Error('unexpected removal'); }};
  await assert.rejects(syncPending(store,'A',async () => {throw new Error('unexpected upload');}), /owner mismatch/);
});
test('when removal fails the entry remains safe to retry', async () => {
  let attempts=0; const store={async forUser(){return [{id:'a',user_id:'A'}];},async remove(){throw new Error('disk error');}};
  await assert.rejects(syncPending(store,'A',async () => {attempts++;}), /disk error/);
  assert.equal(attempts,1);
});
test('an interrupted batch keeps the failed entry and all later entries', async () => {
  const store=memoryStore([{id:'a',user_id:'A'},{id:'b',user_id:'A'},{id:'c',user_id:'A'}]);
  await assert.rejects(syncPending(store,'A',async trip => { if (trip.id === 'b') throw new Error('disconnected'); }));
  assert.deepEqual(store.items.map(x => x.id), ['b','c']);
  const sent=[];
  await syncPending(store,'A',async trip => sent.push(trip.id));
  assert.deepEqual(sent,['b','c']);
  assert.equal(store.items.length,0);
});

const owner = {id: 'A', email: 'a@example.test'};
test('an expired login without signal keeps the remembered owner', () => {
  const error = {name: 'AuthRetryableFetchError', status: 0};
  assert.deepEqual(sessionState({session: null, error}, owner), {user: owner, live: false});
  assert.equal(sessionState({session: null, error}, null).user, null);
});
test('a rejected or absent login does not keep the remembered owner', () => {
  assert.equal(sessionState({session: null, error: {name: 'AuthApiError', status: 400}}, owner).user, null);
  assert.equal(sessionState({session: null, error: null}, owner).user, null);
});
test('a confirmed login wins over the remembered owner', () => {
  assert.deepEqual(sessionState({session: {user: {id: 'B'}}, error: null}, owner), {user: {id: 'B'}, live: true});
});
test('blank trip times are stored as missing, not midnight', () => {
  const trip = tripFromForm({fishing_date: '2026-06-01', river: 'Test', start_time: '', end_time: '21:15', catch_count: '2'}, 'id', 'A');
  assert.equal(trip.start_time, null); assert.equal(trip.end_time, '21:15'); assert.equal(trip.catch_count, 2);
});
test('CSV export keeps commas, quotes and line breaks inside one cell', () => {
  const csv = tripsToCsv([{fishing_date: '2026-06-01', river: 'Test', catch_count: 0, notes: 'Said "hello",\nthen left', synced: true}]);
  assert.ok(csv.startsWith('\uFEFFfishing_date,'));
  assert.ok(csv.endsWith('2026-06-01,,,Test,,,0,,"Said ""hello"",\nthen left",,,true,,,,,,,,,\r\n'));
});
test('export reads every page of a long diary', async () => {
  const rows = Array.from({length: 2500}, (_, i) => i);
  assert.equal((await readAll(async (from, to) => rows.slice(from, to + 1))).length, 2500);
  assert.equal((await readAll(async (from, to) => rows.slice(0, 1000).slice(from, to + 1))).length, 1000);
});

test('an edited waiting trip is updated as well as inserted', async () => {
  const calls = [], insert = async t => calls.push(['insert', t]), update = async (id, f) => calls.push(['update', id, f]);
  await sendTrip({id: 'a', user_id: 'A', notes: 'new', edited: true}, insert, update);
  assert.deepEqual(calls[0], ['insert', {id: 'a', user_id: 'A', notes: 'new'}]);
  assert.equal(calls[1][0], 'update'); assert.equal(calls[1][2].notes, 'new');
  calls.length = 0; await sendTrip({id: 'b', user_id: 'A'}, insert, update);
  assert.deepEqual(calls.map(c => c[0]), ['insert']);
});
test('an edit never includes the trip id or owner', () => {
  const fields = editableFields({id: 'a', user_id: 'A', created_at: 'x', notes: 'n'});
  assert.ok(!('id' in fields) && !('user_id' in fields) && !('created_at' in fields));
});
test('CSV times are shown to the minute', () => {
  assert.match(tripsToCsv([{fishing_date: '2026-06-01', start_time: '09:30:00', end_time: null, river: 'Test'}]), /2026-06-01,09:30,,Test/);
});
test('only a new river, date or time makes a trip need its conditions again', () => {
  const trip = {river: 'Test', fishing_date: '2026-06-01', start_time: '09:30:00', end_time: null};
  assert.ok(sameOuting(trip, {...trip, start_time: '09:30', notes: 'changed'}));
  assert.ok(!sameOuting(trip, {...trip, river: 'Itchen'})); assert.ok(!sameOuting(trip, {...trip, end_time: '12:00'}));
});
test('CSV export includes the weather and river levels', () => {
  const conditions = {weather: {temperature_c: 9.5, wind_mph: 8, rain_mm: 0}, river: [{station: 'Wherwell', kind: 'level', value: 0.25, unit: 'm', change: 0.05}]};
  const csv = tripsToCsv([{fishing_date: '2026-06-01', river: 'Test', conditions, synced: true}]);
  assert.ok(csv.includes('temperature_c,wind_mph')); assert.ok(csv.endsWith(',9.5,8,,,,,0,,"Wherwell level 0.25 m, rising"\r\n'));
});
test('places are remembered for their own river and spelled one way', () => {
  const {places, species} = usedBefore([
    {fishing_date: '2026-05-01', river: 'Ebble', location: 'beat  1 ', species: 'brown trout'},
    {fishing_date: '2026-06-01', river: 'Ebble', location: 'Beat 1', species: 'Tench'},
    {fishing_date: '2026-04-01', river: 'Ebble', location: 'Mill pool', species: ''},
    {fishing_date: '2026-06-01', river: 'Test', location: '', species: 'tench'},
  ]);
  assert.deepEqual(places, {Ebble: ['Beat 1', 'Mill pool'], Test: []}); assert.deepEqual(species, ['Tench']);
  assert.equal(sameSpelling(' BEAT 1', places.Ebble), 'Beat 1'); assert.equal(sameSpelling(' Beat  2', places.Ebble), 'Beat 2');
});
