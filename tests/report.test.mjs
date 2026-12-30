import test from 'node:test';
import assert from 'node:assert/strict';
import { problemEmail } from '../report.mjs';

test('a problem email is addressed and carries the app details', () => {
  const link = new URL(problemEmail('help@example.test', {release: 'abc1234', collected: '2026-12-30T22:54:00Z', tab: 'Diary', online: false, waiting: 2, device: 'Phone & browser'}, new Date('2026-12-30T23:00:00Z')));
  assert.equal(link.protocol + link.pathname, 'mailto:help@example.test');
  assert.equal(link.searchParams.get('subject'), 'Chalkstream Watch problem');
  const body = link.searchParams.get('body');
  for (const text of ['What went wrong?', 'Signal: no', 'Trips waiting to sync: 2', 'App version: abc1234', 'Device: Phone & browser']) assert.ok(body.includes(text), text);
});
test('an address cannot add extra recipients or fields', () => {
  assert.ok(!problemEmail('a@example.test?cc=b@example.test', {}, new Date(0)).split('?subject=')[0].includes('?'));
});
