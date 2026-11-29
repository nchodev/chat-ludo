/**
 * Photos and voice notes kept in the object store (R2), with only their key in the database.
 * An in-memory store stands in for R2. Run with: npm test -w @ludo/server
 */
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { normalizeProfile } from '@ludo/engine';
import { addSupportMessage, createUser, deleteMessageForAll, getMedia, getSupportMedia, storeMedia, storeMessage } from './db';
import { MediaUnavailable, dropMedia, migrateMediaToObjectStore, putMedia, readMedia, setObjectBackend, type ObjectBackend } from './media-store';

class MemoryStore implements ObjectBackend {
  objects = new Map<string, { mime: string; data: Uint8Array }>();
  failing = false;
  async put(key: string, mime: string, data: Uint8Array) {
    if (this.failing) throw new Error('R2 down');
    this.objects.set(key, { mime, data: new Uint8Array(data) });
  }
  async get(key: string) {
    return this.objects.get(key)?.data ?? null;
  }
  async delete(key: string) {
    this.objects.delete(key);
  }
}

let n = 0;
const player = () => createUser(`media${++n}`, 'x', normalizeProfile({})).id;
const bytes = (...values: number[]) => new Uint8Array(values);
const flush = () => new Promise((r) => setImmediate(r));

afterEach(() => setObjectBackend(null));

test('a new file goes to the store and only its key stays in the database', async () => {
  const store = new MemoryStore();
  setObjectBackend(store);
  const [a, b] = [player(), player()];
  const message = storeMessage(a, b, { body: '{}', kind: 'image' });
  storeMedia(message.id, await putMedia('chat', 'image/jpeg', bytes(1, 2, 3)));

  const row = getMedia(message.id)!;
  assert.ok(row.key?.startsWith('media/chat/'));
  assert.equal(row.data.length, 0);
  assert.deepEqual([...store.objects.get(row.key!)!.data], [1, 2, 3]);
  assert.deepEqual([...(await readMedia(row))!.data], [1, 2, 3]);
});

test('files saved in the database before the store was set up are moved to it', async () => {
  const [a, b] = [player(), player()];
  const message = storeMessage(a, b, { body: '', kind: 'voice', durationMs: 1000 });
  storeMedia(message.id, await putMedia('chat', 'audio/mp4', bytes(9, 8, 7)));
  const support = addSupportMessage(a, null, { kind: 'image', body: '', width: 1, height: 1 }, await putMedia('support', 'image/png', bytes(5)));
  assert.equal(getMedia(message.id)!.key, null);

  const store = new MemoryStore();
  setObjectBackend(store);
  assert.ok((await migrateMediaToObjectStore(1)) >= 2);
  const moved = getMedia(message.id)!;
  assert.equal(moved.data.length, 0);
  assert.deepEqual([...(await readMedia(moved))!.data], [9, 8, 7]);
  const movedSupport = getSupportMedia(support.id)!;
  assert.ok(movedSupport.key?.startsWith('media/support/'));
  assert.deepEqual([...(await readMedia(movedSupport))!.data], [5]);
  // Nothing left to move.
  assert.equal(await migrateMediaToObjectStore(), 0);
});

test('a forwarded photo shares its file, removed only when no message uses it any more', async () => {
  const store = new MemoryStore();
  setObjectBackend(store);
  const [a, b, c] = [player(), player(), player()];
  const original = storeMessage(a, b, { body: '{}', kind: 'image' });
  storeMedia(original.id, await putMedia('chat', 'image/jpeg', bytes(4)));
  const copy = storeMessage(a, c, { body: '{}', kind: 'image', forwarded: true });
  storeMedia(copy.id, getMedia(original.id)!);
  const key = getMedia(original.id)!.key!;

  dropMedia([deleteMessageForAll(original.id)]);
  await flush();
  assert.ok(store.objects.has(key), 'still used by the forwarded copy');

  dropMedia([deleteMessageForAll(copy.id)]);
  await flush();
  assert.ok(!store.objects.has(key));
});

test('an unreachable store refuses the upload instead of losing the file', async () => {
  const store = new MemoryStore();
  store.failing = true;
  setObjectBackend(store);
  await assert.rejects(putMedia('support', 'image/png', bytes(1)), MediaUnavailable);
});
