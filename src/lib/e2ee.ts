import { PublicKeyJwk, SyncedPrivateKeyJwk } from '../types/chat';

const DB_NAME = 'relayline_keystore_v1';
const STORE_NAME = 'identity_keys';
const LS_PREFIX = 'relayline_e2ee_priv_';

interface StoredIdentityRecord {
  uid: string;
  publicKeyJwk: PublicKeyJwk;
  privateKeyJwk: JsonWebKey;
  keyRing?: SyncedPrivateKeyJwk[];
}

export interface ImportedIdentityEntry {
  x: string;
  privateKey: CryptoKey;
  publicKeyJwk: PublicKeyJwk;
  syncedKeyJwk: SyncedPrivateKeyJwk;
}

const derivedKeyCache = new Map<string, CryptoKey>();

export function clearDerivedKeyCache(): void {
  derivedKeyCache.clear();
}

export function dedupePublicKeys(keys: PublicKeyJwk[], max = 12): PublicKeyJwk[] {
  const seen = new Set<string>();
  const out: PublicKeyJwk[] = [];
  for (const k of keys) {
    if (!k || k.kty !== 'EC' || k.crv !== 'P-256' || !k.x || !k.y) continue;
    if (seen.has(k.x)) continue;
    seen.add(k.x);
    out.push({ kty: 'EC', crv: 'P-256', x: k.x, y: k.y });
    if (out.length >= max) break;
  }
  return out;
}

export function dedupeSyncedPrivateKeys(
  keys: SyncedPrivateKeyJwk[],
  max = 12
): SyncedPrivateKeyJwk[] {
  const seen = new Set<string>();
  const out: SyncedPrivateKeyJwk[] = [];
  for (const k of keys) {
    if (!k || k.kty !== 'EC' || k.crv !== 'P-256' || !k.x || !k.y || !k.d) continue;
    if (seen.has(k.x)) continue;
    seen.add(k.x);
    out.push({ kty: 'EC', crv: 'P-256', x: k.x, y: k.y, d: k.d });
    if (out.length >= max) break;
  }
  return out;
}

function openKeyDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'uid' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open keystore'));
  });
}

async function idbGet(uid: string): Promise<StoredIdentityRecord | null> {
  try {
    const db = await openKeyDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(uid);
      req.onsuccess = () => resolve((req.result as StoredIdentityRecord) || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function idbPut(record: StoredIdentityRecord): Promise<void> {
  try {
    const db = await openKeyDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // fallback handled by localStorage
  }
}

function saveToLocalStorage(record: StoredIdentityRecord): void {
  try {
    localStorage.setItem(`${LS_PREFIX}${record.uid}`, JSON.stringify(record));
  } catch {
    // ignore storage quota
  }
}

function loadFromLocalStorage(uid: string): StoredIdentityRecord | null {
  try {
    const raw = localStorage.getItem(`${LS_PREFIX}${uid}`);
    if (!raw) return null;
    return JSON.parse(raw) as StoredIdentityRecord;
  } catch {
    return null;
  }
}

async function loadExistingRecord(uid: string): Promise<StoredIdentityRecord | null> {
  const fromIdb = await idbGet(uid);
  const fromLs = loadFromLocalStorage(uid);
  if (!fromIdb) return fromLs;
  if (!fromLs) return fromIdb;

  // Merge keyRings from both IDB and localStorage so no local key is lost
  const mergedRing = dedupeSyncedPrivateKeys([
    ...(fromIdb.privateKeyJwk ? [fromIdb.privateKeyJwk as SyncedPrivateKeyJwk] : []),
    ...(fromIdb.keyRing || []),
    ...(fromLs.privateKeyJwk ? [fromLs.privateKeyJwk as SyncedPrivateKeyJwk] : []),
    ...(fromLs.keyRing || []),
  ]);
  return {
    ...fromIdb,
    keyRing: mergedRing,
  };
}

export function sanitizePublicKeyJwk(jwk: JsonWebKey): PublicKeyJwk {
  if (jwk.kty !== 'EC' || jwk.crv !== 'P-256' || !jwk.x || !jwk.y) {
    throw new Error('Invalid ECDH P-256 public key');
  }
  return {
    kty: 'EC',
    crv: 'P-256',
    x: jwk.x,
    y: jwk.y,
  };
}

export function sanitizeSyncedPrivateKeyJwk(jwk: JsonWebKey): SyncedPrivateKeyJwk {
  if (jwk.kty !== 'EC' || jwk.crv !== 'P-256' || !jwk.x || !jwk.y || !jwk.d) {
    throw new Error('Invalid ECDH P-256 private key');
  }
  return {
    kty: 'EC',
    crv: 'P-256',
    x: jwk.x,
    y: jwk.y,
    d: jwk.d,
  };
}

export async function importPrivateCryptoKey(jwk: SyncedPrivateKeyJwk): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'jwk',
    {
      kty: jwk.kty,
      crv: jwk.crv,
      x: jwk.x,
      y: jwk.y,
      d: jwk.d,
      ext: true,
    },
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveKey', 'deriveBits']
  );
}

export async function generateAndStoreIdentityKeyPair(uid: string): Promise<{
  privateKey: CryptoKey;
  publicKeyJwk: PublicKeyJwk;
  syncedKeyJwk: SyncedPrivateKeyJwk;
}> {
  const existing = await loadExistingRecord(uid);
  const pair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveKey', 'deriveBits']
  );

  const rawPub = await crypto.subtle.exportKey('jwk', pair.publicKey);
  const rawPriv = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const publicKeyJwk = sanitizePublicKeyJwk(rawPub);
  const syncedKeyJwk = sanitizeSyncedPrivateKeyJwk(rawPriv);

  const mergedRing = dedupeSyncedPrivateKeys([
    syncedKeyJwk,
    ...(existing?.privateKeyJwk ? [existing.privateKeyJwk as SyncedPrivateKeyJwk] : []),
    ...(existing?.keyRing || []),
  ]);

  const record: StoredIdentityRecord = {
    uid,
    publicKeyJwk,
    privateKeyJwk: syncedKeyJwk,
    keyRing: mergedRing,
  };
  await idbPut(record);
  saveToLocalStorage(record);
  derivedKeyCache.clear();

  return { privateKey: pair.privateKey, publicKeyJwk, syncedKeyJwk };
}

export async function loadStoredIdentityKeyPair(uid: string): Promise<{
  privateKey: CryptoKey;
  publicKeyJwk: PublicKeyJwk;
  syncedKeyJwk: SyncedPrivateKeyJwk;
} | null> {
  const record = await loadExistingRecord(uid);
  if (!record || !record.privateKeyJwk || !record.publicKeyJwk) return null;

  try {
    const syncedKeyJwk = sanitizeSyncedPrivateKeyJwk(record.privateKeyJwk);
    const privateKey = await importPrivateCryptoKey(syncedKeyJwk);
    return {
      privateKey,
      publicKeyJwk: sanitizePublicKeyJwk(record.publicKeyJwk),
      syncedKeyJwk,
    };
  } catch {
    return null;
  }
}

export async function loadAllLocalIdentityKeys(
  uid: string
): Promise<ImportedIdentityEntry[]> {
  const record = await loadExistingRecord(uid);
  if (!record) return [];
  const rawCandidates = dedupeSyncedPrivateKeys([
    ...(record.privateKeyJwk ? [record.privateKeyJwk as SyncedPrivateKeyJwk] : []),
    ...(record.keyRing || []),
  ]);
  const out: ImportedIdentityEntry[] = [];
  for (const item of rawCandidates) {
    try {
      const privateKey = await importPrivateCryptoKey(item);
      out.push({
        x: item.x,
        privateKey,
        publicKeyJwk: sanitizePublicKeyJwk(item),
        syncedKeyJwk: item,
      });
    } catch {
      // skip invalid entry
    }
  }
  return out;
}

export async function cacheLocalKeyRing(
  uid: string,
  keys: SyncedPrivateKeyJwk[]
): Promise<void> {
  const existing = await loadExistingRecord(uid);
  const merged = dedupeSyncedPrivateKeys([
    ...(existing?.privateKeyJwk ? [existing.privateKeyJwk as SyncedPrivateKeyJwk] : []),
    ...(existing?.keyRing || []),
    ...keys,
  ]);
  if (merged.length === 0) return;
  const active = existing?.privateKeyJwk
    ? sanitizeSyncedPrivateKeyJwk(existing.privateKeyJwk)
    : merged[0];
  const record: StoredIdentityRecord = {
    uid,
    publicKeyJwk: existing?.publicKeyJwk || sanitizePublicKeyJwk(active),
    privateKeyJwk: active,
    keyRing: merged,
  };
  await idbPut(record);
  saveToLocalStorage(record);
}

export async function exportSyncedPrivateKeyJwk(
  uid: string
): Promise<SyncedPrivateKeyJwk | null> {
  const record = await loadExistingRecord(uid);
  if (!record?.privateKeyJwk) return null;
  try {
    return sanitizeSyncedPrivateKeyJwk(record.privateKeyJwk);
  } catch {
    return null;
  }
}

export async function importSyncedPrivateKeyJwk(
  uid: string,
  jwk: SyncedPrivateKeyJwk,
  extraHistory: SyncedPrivateKeyJwk[] = []
): Promise<{
  privateKey: CryptoKey;
  publicKeyJwk: PublicKeyJwk;
  syncedKeyJwk: SyncedPrivateKeyJwk;
}> {
  const existing = await loadExistingRecord(uid);
  const syncedKeyJwk = sanitizeSyncedPrivateKeyJwk(jwk);
  const publicKeyJwk = sanitizePublicKeyJwk(jwk);
  const privateKey = await importPrivateCryptoKey(syncedKeyJwk);

  const mergedRing = dedupeSyncedPrivateKeys([
    syncedKeyJwk,
    ...extraHistory,
    ...(existing?.privateKeyJwk ? [existing.privateKeyJwk as SyncedPrivateKeyJwk] : []),
    ...(existing?.keyRing || []),
  ]);

  const record: StoredIdentityRecord = {
    uid,
    publicKeyJwk,
    privateKeyJwk: syncedKeyJwk,
    keyRing: mergedRing,
  };
  await idbPut(record);
  saveToLocalStorage(record);
  derivedKeyCache.clear();

  return { privateKey, publicKeyJwk, syncedKeyJwk };
}

export async function exportRecoveryKeyString(uid: string): Promise<string | null> {
  const record = await loadExistingRecord(uid);
  if (!record) return null;
  return btoa(JSON.stringify(record));
}

export async function importRecoveryKeyString(
  uid: string,
  encoded: string
): Promise<{
  privateKey: CryptoKey;
  publicKeyJwk: PublicKeyJwk;
  syncedKeyJwk: SyncedPrivateKeyJwk;
}> {
  const existing = await loadExistingRecord(uid);
  const parsed = JSON.parse(atob(encoded.trim())) as StoredIdentityRecord;
  if (!parsed || !parsed.privateKeyJwk || !parsed.publicKeyJwk) {
    throw new Error('Invalid recovery key format');
  }
  const syncedKeyJwk = sanitizeSyncedPrivateKeyJwk(parsed.privateKeyJwk);
  const publicKeyJwk = sanitizePublicKeyJwk(parsed.publicKeyJwk);
  const privateKey = await importPrivateCryptoKey(syncedKeyJwk);

  const mergedRing = dedupeSyncedPrivateKeys([
    syncedKeyJwk,
    ...(parsed.keyRing || []),
    ...(existing?.privateKeyJwk ? [existing.privateKeyJwk as SyncedPrivateKeyJwk] : []),
    ...(existing?.keyRing || []),
  ]);

  const record: StoredIdentityRecord = {
    uid,
    publicKeyJwk,
    privateKeyJwk: syncedKeyJwk,
    keyRing: mergedRing,
  };
  await idbPut(record);
  saveToLocalStorage(record);
  derivedKeyCache.clear();
  return { privateKey, publicKeyJwk, syncedKeyJwk };
}

export function keyFingerprint(jwk: PublicKeyJwk): string {
  const combined = `${jwk.x}.${jwk.y}`;
  return `${combined.slice(0, 6)}-${combined.slice(6, 12)}-${combined.slice(-6)}`.toUpperCase();
}

export async function deriveConversationAesKey(
  myPrivateKey: CryptoKey,
  peerPublicKeyJwk: PublicKeyJwk,
  cacheKey: string
): Promise<CryptoKey> {
  const cached = derivedKeyCache.get(cacheKey);
  if (cached) return cached;

  const peerPublicKey = await crypto.subtle.importKey(
    'jwk',
    {
      kty: 'EC',
      crv: 'P-256',
      x: peerPublicKeyJwk.x,
      y: peerPublicKeyJwk.y,
    },
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );

  const aesKey = await crypto.subtle.deriveKey(
    { name: 'ECDH', public: peerPublicKey },
    myPrivateKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );

  derivedKeyCache.set(cacheKey, aesKey);
  return aesKey;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export async function encryptText(
  aesKey: CryptoKey,
  plaintext: string
): Promise<{ ciphertext: string; iv: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, encoded);
  return {
    ciphertext: bytesToBase64(new Uint8Array(cipherBuf)),
    iv: bytesToBase64(iv),
  };
}

export async function decryptText(
  aesKey: CryptoKey,
  ciphertextB64: string,
  ivB64: string
): Promise<string> {
  const iv = base64ToBytes(ivB64);
  const cipherBytes = base64ToBytes(ciphertextB64);
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as Uint8Array<ArrayBuffer> },
    aesKey,
    cipherBytes as Uint8Array<ArrayBuffer>
  );
  return new TextDecoder().decode(plainBuf);
}

export async function encryptBytes(
  aesKey: CryptoKey,
  plainBuffer: ArrayBuffer
): Promise<{ encryptedBuffer: ArrayBuffer; iv: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encryptedBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    plainBuffer
  );
  return {
    encryptedBuffer,
    iv: bytesToBase64(iv),
  };
}

export async function decryptBytes(
  aesKey: CryptoKey,
  encryptedBuffer: ArrayBuffer,
  ivB64: string
): Promise<ArrayBuffer> {
  const iv = base64ToBytes(ivB64);
  return crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as Uint8Array<ArrayBuffer> },
    aesKey,
    encryptedBuffer
  );
}

export function generateGroupSymmetricKeyBase64(): string {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  return bytesToBase64(raw);
}

const groupKeyCache = new Map<string, CryptoKey>();

export async function importGroupSymmetricAesKey(keyBase64: string): Promise<CryptoKey> {
  const cached = groupKeyCache.get(keyBase64);
  if (cached) return cached;
  const raw = base64ToBytes(keyBase64);
  const key = await crypto.subtle.importKey(
    'raw',
    raw as Uint8Array<ArrayBuffer>,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  groupKeyCache.set(keyBase64, key);
  return key;
}

