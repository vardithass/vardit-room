import { getDB, TABLES, type TableName } from './db';

/**
 * Encrypted full backup: PBKDF2-SHA256 (600k iterations) → AES-256-GCM.
 * Restore replaces everything in one transaction and verifies record counts and a checksum.
 */
const ITERATIONS = 600_000;
const FORMAT = 'aii-backup';

export interface BackupFile {
  format: typeof FORMAT;
  version: 1;
  createdAt: string;
  kdf: { name: 'PBKDF2'; hash: 'SHA-256'; iterations: number; salt: string };
  cipher: { name: 'AES-GCM'; iv: string };
  data: string;
}

interface Payload {
  tables: Record<TableName, unknown[]>;
  counts: Record<TableName, number>;
  checksum: string;
}

const b64 = (u: Uint8Array) => {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const enc = new TextEncoder();
const dec = new TextDecoder();

async function deriveKey(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  if (password.length < 10) throw new Error('הסיסמה צריכה להיות באורך 10 תווים לפחות');
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations }, base,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}

async function sha256(text: string): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', enc.encode(text));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function snapshot(): Promise<Omit<Payload, 'checksum'>> {
  const db = getDB();
  const tables = {} as Record<TableName, unknown[]>;
  const counts = {} as Record<TableName, number>;
  for (const t of TABLES) {
    tables[t] = await db.table(t).toArray();
    counts[t] = tables[t].length;
  }
  return { tables, counts };
}

export async function createBackup(password: string): Promise<BackupFile> {
  const snap = await snapshot();
  const payload: Payload = { ...snap, checksum: await sha256(JSON.stringify(snap.tables)) };
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, ITERATIONS);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, enc.encode(JSON.stringify(payload))));
  return {
    format: FORMAT, version: 1, createdAt: new Date().toISOString(),
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: ITERATIONS, salt: b64(salt) },
    cipher: { name: 'AES-GCM', iv: b64(iv) }, data: b64(ct),
  };
}

export async function restoreBackup(file: BackupFile, password: string): Promise<Record<TableName, number>> {
  if (file.format !== FORMAT || file.version !== 1) throw new Error('קובץ גיבוי לא מוכר');
  const key = await deriveKey(password, unb64(file.kdf.salt), file.kdf.iterations);
  let text: string;
  try {
    text = dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(file.cipher.iv) as BufferSource }, key, unb64(file.data) as BufferSource));
  } catch {
    throw new Error('סיסמה שגויה או קובץ פגום');
  }
  const payload = JSON.parse(text) as Payload;
  if ((await sha256(JSON.stringify(payload.tables))) !== payload.checksum) throw new Error('בדיקת השלמות של הגיבוי נכשלה');

  const db = getDB();
  await db.transaction('rw', TABLES.map((t) => db.table(t)), async () => {
    for (const t of TABLES) {
      await db.table(t).clear();
      await db.table(t).bulkAdd(payload.tables[t] ?? []);
    }
  });
  // Verify the restored database matches the backup exactly.
  const after = await snapshot();
  for (const t of TABLES) {
    if (after.counts[t] !== payload.counts[t]) throw new Error(`שחזור חלקי בטבלה ${t}`);
  }
  if ((await sha256(JSON.stringify(after.tables))) !== payload.checksum) throw new Error('הנתונים אחרי השחזור שונים מהגיבוי');
  return after.counts;
}
