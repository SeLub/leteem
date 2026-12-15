// frontend/app/lib/identity.ts
//
// Thin app-level identity & key-derivation glue built on the @me2em packages.
//
// leteem originally shipped a full in-tree crypto library (app/lib/crypto)
// that duplicated the primitives now provided by @me2em/crypto and @me2em/core.
// That library was removed; the functions kept here are the small, app-specific
// pieces that have no direct @me2em equivalent:
//   - Ed25519 keypair derivation from a BIP39 seed via the Me2eM protocol
//     root-key derivation (deriveRootKey: HKDF-SHA256, me2em/identity/v1/root);
//     the public key comes from @me2em/core's Ed25519 backend.
//   - PKCS#8 <-> raw private key conversion (Web Crypto import/export glue).
//   - SHA-256 private-key hash (the session baseKey; must stay plain SHA-256 so
//     existing IndexedDB encryption keys keep decrypting already-stored data).
//   - PBKDF2 encryption-key derivation from the non-extractable baseKey.
//   - Cloud seed backup encrypt/decrypt (Argon2id + AES-GCM + checksum),
//     built on @me2em/crypto primitives (deriveKeyArgon2id + importAeadKey +
//     encryptAead/decryptAead), preserving the on-disk EncryptedSeedData
//     format (split ciphertext/authTag, base64, v1).
//
// All low-level primitives (HKDF, X25519, X3DH, channels, media chunks,
// signatures, secure wipe, base64/hex/random) come from @me2em/crypto /
// @me2em/core and are no longer duplicated here.

import { crypto as me2emCrypto, get64ByteSeedFromMnemonic, validateSeedPhrase } from '@me2em/core';
import {
  concat,
  CryptoError,
  decryptAead,
  deriveKeyArgon2id,
  encryptAead,
  fromBase64,
  importAeadKey,
  randomBytes,
  toBase64,
  toHex,
} from '@me2em/crypto';

// ─────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────

export interface KeyPair {
  privateKey: Uint8Array; // PKCS#8 format for Web Crypto API
  publicKey: Uint8Array; // Raw public key (32 bytes)
  publicKeyBase64: string;
  seedBytes?: Uint8Array; // Full BIP39 seed (64 bytes, only for seed-based keys)
}

export interface EncryptedSeedData {
  encrypted: string;
  salt: string;
  iv: string;
  authTag: string;
  version: number;
  kdfParams: {
    algorithm: string;
    timeCost: number;
    memoryCost: number;
    parallelism: number;
    hashLength: number;
  };
}

// ─────────────────────────────────────────────────────────────
// Utility
// ─────────────────────────────────────────────────────────────

/** Return an ArrayBuffer view/copy of a Uint8Array (Web Crypto BufferSource). */
export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = bytes.buffer;
  if (buffer instanceof ArrayBuffer) {
    return buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  }
  // SharedArrayBuffer -> copy into a fresh ArrayBuffer.
  const arrayBuffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(arrayBuffer).set(new Uint8Array(buffer, bytes.byteOffset, bytes.byteLength));
  return arrayBuffer;
}

// ─────────────────────────────────────────────────────────────
// PKCS#8 <-> raw Ed25519 private key conversion
// ─────────────────────────────────────────────────────────────

// ASN.1 prefix for an Ed25519 PKCS#8 private key (AlgorithmIdentifier OID
// 1.3.101.112 + OCTET STRING wrappers). The 32-byte raw key is appended at
// offset 16, producing the 48-byte SPKI/PKCS#8 blob Web Crypto expects.
const PKCS8_ED25519_PREFIX = new Uint8Array([
  0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20,
]);

export function rawPrivateKeyToPkcs8(rawPrivateKey: Uint8Array): Uint8Array {
  if (rawPrivateKey.length !== 32) {
    throw new Error(`Invalid private key length: ${rawPrivateKey.length}, expected 32`);
  }
  const pkcs8 = new Uint8Array(48);
  pkcs8.set(PKCS8_ED25519_PREFIX);
  pkcs8.set(rawPrivateKey, 16);
  return pkcs8;
}

export function pkcs8ToRawPrivateKey(pkcs8Key: Uint8Array): Uint8Array {
  if (pkcs8Key.length !== 48) {
    throw new Error(`Invalid PKCS#8 key length: ${pkcs8Key.length}, expected 48`);
  }
  return pkcs8Key.slice(16, 48);
}

// ─────────────────────────────────────────────────────────────
// Identity / keypair derivation
// ─────────────────────────────────────────────────────────────

/**
 * Derive an Ed25519 keypair from a BIP39 seed phrase using the Me2eM protocol
 * root-key derivation.
 *
 * The 64-byte BIP39 seed (from @me2em/core `get64ByteSeedFromMnemonic`) is fed
 * to `deriveRootKey` — `HKDF-SHA256(seed, "", "me2em/identity/v1/root", 32)`,
 * the exact computation `Identity.fromSeed` performs (specs/v1.0.md §2–§3) —
 * to produce the 32-byte Ed25519 root private key. The public key is derived
 * through @me2em/core's Ed25519 backend. This replaces leteem's legacy
 * `seed.slice(0, 32)` shortcut with the protocol's HKDF root derivation.
 */
export async function deriveKeyPairFromSeed(seedWords: string[]): Promise<KeyPair> {
  const validation = validateSeedPhrase(seedWords);
  if (!validation.isValid) {
    throw new Error(`Invalid seed phrase: ${validation.error}`);
  }

  const seedBytes = await get64ByteSeedFromMnemonic(seedWords);
  const rawPrivateKey = me2emCrypto.deriveRootKey(seedBytes);
  const publicKey = me2emCrypto.getPublicKey(rawPrivateKey);

  const privateKey = rawPrivateKeyToPkcs8(rawPrivateKey);
  const publicKeyBase64 = toBase64(publicKey);

  return {
    privateKey,
    publicKey,
    publicKeyBase64,
    seedBytes,
  };
}

// ─────────────────────────────────────────────────────────────
// Session encryption-key material (app-specific)
// ─────────────────────────────────────────────────────────────

/**
 * SHA-256 hash of the raw private key.
 *
 * App-level session baseKey material: a one-way, deterministic derivative kept
 * in RAM and imported as a non-extractable CryptoKey for local (IndexedDB)
 * message encryption. Distinct from @me2em/crypto's identityId-scoped
 * `hashIdentityMaterial` (the protocol's hPK pattern for session material and
 * cache wrapping): this app derives its local encryption baseKey directly from
 * the root private key.
 */
export async function hashPrivateKey(privateKey: Uint8Array): Promise<Uint8Array> {
  const hashBuffer = await crypto.subtle.digest('SHA-256', privateKey as BufferSource);
  return new Uint8Array(hashBuffer);
}

/**
 * Derive an AES-256-GCM CryptoKey from the non-extractable session baseKey.
 *
 * PBKDF2 over the baseKey with `handleId:purpose` as salt. The derived key is
 * non-extractable and ready for Web Crypto AES-GCM. App-specific: no direct
 * @me2em equivalent (the baseKey is already a high-entropy non-extractable
 * CryptoKey, not a password).
 */
export async function deriveEncryptionKeyFromHash(
  baseKey: CryptoKey,
  handleId: string,
  purpose: string = 'message'
): Promise<CryptoKey> {
  const salt = new TextEncoder().encode(`${handleId}:${purpose}`);
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations: 100000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

// ─────────────────────────────────────────────────────────────
// Cloud seed backup (Argon2id + AES-GCM + checksum)
// ─────────────────────────────────────────────────────────────

/** First 4 bytes of SHA-256(seedString) as 8 lowercase hex chars. */
async function generateSeedChecksum(seedString: string): Promise<string> {
  const seedBytes = new TextEncoder().encode(seedString);
  const hashBuffer = await crypto.subtle.digest('SHA-256', seedBytes);
  return toHex(new Uint8Array(hashBuffer).slice(0, 4));
}

async function validateSeedChecksum(seedString: string, storedChecksum: string): Promise<boolean> {
  return storedChecksum === (await generateSeedChecksum(seedString));
}

/**
 * Encrypt a seed phrase for cloud storage (Argon2id + AES-GCM) with a checksum
 * appended (`seed|checksum`). Preserves the EncryptedSeedData v1 wire format
 * (split ciphertext/authTag, base64 strings) so existing backups remain
 * restorable. Argon2id uses the @me2em/crypto INTERACTIVE profile, whose params
 * (t=3, m=65536, p=4, 32B) match the original implementation.
 */
export async function encryptSeedForCloud(
  seedWords: string[],
  password: string
): Promise<EncryptedSeedData> {
  const validation = validateSeedPhrase(seedWords);
  if (!validation.isValid) {
    throw new Error(`Invalid seed phrase: ${validation.error}`);
  }

  const salt = randomBytes(32);
  const { key: keyMaterial } = await deriveKeyArgon2id(password, salt, 'INTERACTIVE');
  const aesKey = await importAeadKey(keyMaterial);

  const seedString = seedWords.join(' ');
  const checksum = await generateSeedChecksum(seedString);
  const dataBytes = new TextEncoder().encode(`${seedString}|${checksum}`);

  // encryptAead returns ciphertext with the 16-byte GCM tag appended; split it
  // to preserve the v1 format (separate authTag field).
  const { ciphertext: full, iv } = await encryptAead(aesKey, dataBytes);
  const ciphertext = full.slice(0, -16);
  const authTag = full.slice(-16);

  return {
    encrypted: toBase64(ciphertext),
    salt: toBase64(salt),
    iv: toBase64(iv),
    authTag: toBase64(authTag),
    version: 1,
    kdfParams: {
      algorithm: 'argon2id',
      timeCost: 3,
      memoryCost: 65536,
      parallelism: 4,
      hashLength: 32,
    },
  };
}

/**
 * Decrypt a seed phrase from a cloud backup. Inverse of encryptSeedForCloud.
 * The checksum validates the password: a wrong password yields a GCM auth
 * failure or a checksum mismatch -> "Неверный пароль".
 */
export async function decryptSeedFromCloud(
  encryptedData: EncryptedSeedData,
  password: string
): Promise<string[]> {
  try {
    if (encryptedData.version !== 1) {
      throw new Error('Unsupported backup version');
    }

    const salt = fromBase64(encryptedData.salt);
    const iv = fromBase64(encryptedData.iv);
    const ciphertext = fromBase64(encryptedData.encrypted);
    const authTag = fromBase64(encryptedData.authTag);

    if (salt.length !== 32) throw new Error('Invalid salt length');
    if (iv.length !== 12) throw new Error('Invalid IV length');
    if (authTag.length !== 16) throw new Error('Invalid auth tag length');

    const encryptedBytes = concat(ciphertext, authTag);

    const { key: keyMaterial } = await deriveKeyArgon2id(password, salt, 'INTERACTIVE');
    const aesKey = await importAeadKey(keyMaterial);

    // decryptAead expects the ciphertext with the 16-byte GCM tag appended —
    // exactly the blob rebuilt above. Mirrors encryptAead used on the way in.
    const decrypted = await decryptAead(aesKey, encryptedBytes, iv);
    const decryptedText = new TextDecoder().decode(decrypted);

    if (!decryptedText.includes('|')) {
      throw new Error('Invalid backup format');
    }
    const [seedString, storedChecksum] = decryptedText.split('|');
    if (!seedString || !storedChecksum) {
      throw new Error('Invalid backup data');
    }
    if (storedChecksum.length !== 8 || !/^[0-9a-f]{8}$/i.test(storedChecksum)) {
      throw new Error('Invalid backup format');
    }

    const isChecksumValid = await validateSeedChecksum(seedString, storedChecksum);
    if (!isChecksumValid) {
      // Checksum mismatch = wrong password.
      throw new Error('Неверный пароль');
    }

    const seedWords = seedString.split(' ');
    const validation = validateSeedPhrase(seedWords);
    if (!validation.isValid) {
      throw new Error(`Invalid seed phrase in backup: ${validation.error}`);
    }

    return seedWords;
  } catch (error) {
    // Pass through the explicit wrong-password error.
    if (error instanceof Error && error.message === 'Неверный пароль') {
      throw error;
    }
    // decryptAead wraps a GCM auth failure (wrong password / corrupted backup)
    // as a CryptoError with code DECRYPTION_FAILED.
    if (error instanceof CryptoError && error.code === 'DECRYPTION_FAILED') {
      throw new Error('Invalid password or corrupted backup');
    }
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    throw new Error(`Backup restoration failed: ${errorMessage}`);
  }
}
