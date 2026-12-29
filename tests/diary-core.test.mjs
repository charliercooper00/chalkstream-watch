import test from 'node:test';
import assert from 'node:assert/strict';
import { syncPending } from '../diary-core.mjs';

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
