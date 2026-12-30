import test from 'node:test';
import assert from 'node:assert/strict';
import { joinPhotos, onlinePhotos, photoPath, readName, smaller } from '../photos.mjs';

const owner = '00000000-0000-0000-0000-000000000001', trip = '10000000-0000-0000-0000-000000000001', id = '20000000-0000-0000-0000-000000000001';
test('photos shrink to fit and never grow', () => {
  assert.deepEqual(smaller(4000, 3000), [1600, 1200]); assert.deepEqual(smaller(3000, 4000), [1200, 1600]); assert.deepEqual(smaller(800, 600), [800, 600]);
});
test('a file name says which trip a photo belongs to', () => {
  assert.equal(photoPath({user_id: owner, trip, id}), `${owner}/${trip}_${id}.jpg`);
  assert.deepEqual(readName(`${trip}_${id}.jpg`), {trip, id}); assert.equal(readName('.emptyFolderPlaceholder'), null);
});
test('waiting photos stay, and photos deleted elsewhere go', () => {
  const kept = [{id: 'a', trip, sent: true}, {id: 'b', trip, sent: true}, {id: 'c', trip, sent: false}];
  assert.deepEqual(joinPhotos(kept, [{id: 'a', trip}, {id: 'd', trip}]).get(trip).map(p => p.id), ['a', 'd', 'c']);
  assert.deepEqual(joinPhotos(kept, null).get(trip).map(p => p.id), ['a', 'b', 'c']);
});
test('sending again after a lost reply counts as sent, and other failures do not', async () => {
  const client = error => ({storage: {from: () => ({upload: async () => ({error})})}}), photo = {user_id: owner, trip, id, bytes: new ArrayBuffer(1)};
  await onlinePhotos(client({statusCode: '409'})).send(photo);
  await assert.rejects(onlinePhotos(client(Object.assign(new Error('no'), {statusCode: '403'}))).send(photo));
});
