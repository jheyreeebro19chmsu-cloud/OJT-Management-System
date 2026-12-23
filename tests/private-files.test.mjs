import test from 'node:test';
import assert from 'node:assert/strict';
import { privateObject, privateFile } from '../utils/privateFiles.js';
import { scopedDocuments, readDtrStore } from '../utils/dtrAccess.js';

const owner = '00000000-0000-4000-8000-000000000001';
const file = '00000000-0000-4000-8000-000000000002';
test('private uploads stay in the profile folder', () => {
  assert.equal(privateObject(owner, file), 'submissions/' + owner + '/' + file);
  for (const id of ['../settings/dttr_store.json', 'other', '/', '', file + '.html']) {
    assert.equal(privateObject(owner, id), null);
    assert.equal(privateObject(id, file), null);
  }
});

test('private metadata cannot cross trainee accounts', () => {
  const access = { readable: new Set([owner]) };
  assert.deepEqual(scopedDocuments({ [owner]: { id: owner }, other: { id: 'other' } }, access), { [owner]: { id: owner } });
  assert.deepEqual(scopedDocuments({ [owner]: { id: 'other' } }, access), {});
  assert.deepEqual(scopedDocuments({ [owner]: { id: owner } }, null), {});
});

test('anonymous requests never reach the private object store', async () => {
  for (const method of ['POST', 'GET']) {
    const status = await privateFile({ method, headers: {} }, { setHeader() {} },
      { action: method === 'GET' ? 'private-file' : 'private-upload', owner, file },
      null, (_, code) => code);
    assert.equal(status, 401);
  }
});

test('a corrupt snapshot cannot be replaced with an empty store', async t => {
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.cache, 'no-store');
    assert.ok(url.searchParams.has('v'));
    return Response.json({});
  });
  const db = { storage: { from: () => ({ createSignedUrl: async () => ({ data: { signedUrl: 'https://example.invalid/test' } }) }) } };
  await assert.rejects(readDtrStore(db), /Invalid DTR snapshot/);
});
