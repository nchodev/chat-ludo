import { randomBytes } from 'node:crypto';
import { AwsClient } from 'aws4fetch';
import * as db from './db';

/**
 * Photos and voice notes live in an object store (Cloudflare R2, S3 API); the database only keeps
 * their key. Without a configured bucket (development, tests) they stay in the database as before.
 * The bucket stays private: files are always served by the game server, after its access checks.
 */

export interface ObjectBackend {
  put(key: string, mime: string, data: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  delete(key: string): Promise<void>;
}

/** A stored file: its bytes in the database, or the key of its copy in the bucket. */
export interface StoredMedia {
  mime: string;
  data: Uint8Array;
  key: string | null;
}

const PREFIX = 'media/';
const TIMEOUT_MS = 20_000;
const ATTEMPTS = 3;

class R2Backend implements ObjectBackend {
  private readonly client: AwsClient;

  constructor(
    private readonly base: string,
    accessKeyId: string,
    secretAccessKey: string,
  ) {
    this.client = new AwsClient({ accessKeyId, secretAccessKey, service: 's3', region: 'auto' });
  }

  private url(key: string) {
    return `${this.base}/${key.split('/').map(encodeURIComponent).join('/')}`;
  }

  /** Retries network errors and 5xx answers, which R2 sends now and then. */
  private async send(key: string, init: RequestInit): Promise<Response> {
    let last: unknown;
    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
      try {
        const res = await this.client.fetch(this.url(key), { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (res.status < 500) return res;
        last = new Error(`R2 ${res.status}`);
        await res.body?.cancel();
      } catch (err) {
        last = err;
      }
      if (attempt < ATTEMPTS) await new Promise((r) => setTimeout(r, 300 * attempt));
    }
    throw last;
  }

  async put(key: string, mime: string, data: Uint8Array) {
    const res = await this.send(key, { method: 'PUT', body: data, headers: { 'Content-Type': mime } });
    if (!res.ok) throw new Error(`R2 PUT ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }

  async get(key: string) {
    const res = await this.send(key, { method: 'GET' });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`R2 GET ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  }

  async delete(key: string) {
    const res = await this.send(key, { method: 'DELETE' });
    if (!res.ok && res.status !== 404) throw new Error(`R2 DELETE ${res.status}`);
  }
}

/**
 * MEDIA_* settings, or else the Litestream ones: the files then go to the backup bucket,
 * under media/, next to the database copy (Litestream only touches its own ludo.db path).
 */
function backendFromEnv(): { backend: ObjectBackend; where: string } | null {
  const env = process.env;
  const endpoint = env.MEDIA_ENDPOINT || env.LITESTREAM_ENDPOINT;
  const bucket = env.MEDIA_BUCKET || env.LITESTREAM_BUCKET;
  const keyId = env.MEDIA_ACCESS_KEY_ID || env.LITESTREAM_ACCESS_KEY_ID;
  const secret = env.MEDIA_SECRET_ACCESS_KEY || env.LITESTREAM_SECRET_ACCESS_KEY;
  if (!endpoint || !bucket || !keyId || !secret || endpoint.includes('<')) return null;
  const base = `${endpoint.replace(/\/+$/, '')}/${encodeURIComponent(bucket)}`;
  return { backend: new R2Backend(base, keyId, secret), where: `${bucket}/${PREFIX}` };
}

let backend: ObjectBackend | null = null;
if (process.env.DATABASE_PATH !== ':memory:') {
  const found = backendFromEnv();
  backend = found?.backend ?? null;
  console.log(found ? `Photos et vocaux stockés sur R2 (${found.where}).` : 'Aucun bucket R2 configuré : photos et vocaux gardés dans la base.');
}

/** Replaces the store (tests), or turns it off with null. */
export function setObjectBackend(next: ObjectBackend | null) {
  backend = next;
}

export function usesObjectStore() {
  return !!backend;
}

const EMPTY = new Uint8Array(0);

/** Uploads a new file and returns what the database should keep for it. */
export async function putMedia(area: 'chat' | 'support', mime: string, data: Uint8Array): Promise<StoredMedia> {
  if (!backend) return { mime, data, key: null };
  const key = `${PREFIX}${area}/${new Date().toISOString().slice(0, 7)}/${randomBytes(16).toString('hex')}`;
  try {
    await backend.put(key, mime, data);
  } catch (err) {
    console.error('Envoi vers R2 impossible', err);
    throw new MediaUnavailable('Envoi du fichier impossible pour le moment. Réessaie dans un instant.');
  }
  return { mime, data: EMPTY, key };
}

export class MediaUnavailable extends Error {}

/** The bytes of a stored file; null when it no longer exists. */
export async function readMedia(media: StoredMedia | null): Promise<{ mime: string; data: Uint8Array } | null> {
  if (!media) return null;
  if (!media.key) return { mime: media.mime, data: media.data };
  if (!backend) throw new MediaUnavailable('Stockage des fichiers non configuré.');
  try {
    const data = await backend.get(media.key);
    return data ? { mime: media.mime, data } : null;
  } catch (err) {
    console.error('Lecture R2 impossible', err);
    throw new MediaUnavailable('Fichier momentanément indisponible.');
  }
}

/** Removes files from the bucket once no message refers to them any more (forwards share a file). */
export function dropMedia(keys: (string | null | undefined)[]) {
  const store = backend;
  if (!store) return;
  for (const key of new Set(keys)) {
    if (!key || db.mediaKeyInUse(key)) continue;
    store.delete(key).catch((err) => console.error(`Suppression R2 impossible (${key})`, err));
  }
}

/** A file uploaded for a message that could not be saved: removed again. */
export function discardUpload(media: StoredMedia | null) {
  if (media?.key) dropMedia([media.key]);
}

/**
 * Moves the files still kept in the database to the bucket, a few at a time, in the background.
 * Each row is switched to its key only after the upload succeeded, so it can stop at any point.
 */
export async function migrateMediaToObjectStore(batch = 20): Promise<number> {
  if (!backend) return 0;
  let moved = 0;
  for (const area of ['chat', 'support'] as const) {
    for (;;) {
      const rows = db.mediaStillInDatabase(area, batch);
      if (!rows.length) break;
      for (const row of rows) {
        const stored = await putMedia(area, row.mime, row.data);
        if (db.moveMediaToKey(area, row.messageId, stored.key!)) moved++;
        else dropMedia([stored.key]);
      }
    }
  }
  return moved;
}
