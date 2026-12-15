// frontend/app/lib/identity.ts
//
// Thin app-level identity & key-derivation glue built on the @me2em packages.
//
// After the me2em-refactor, every cryptographic primitive is delegated to
// @me2em/crypto / @me2em/core. The only pieces kept here are app-specific
// compositions with no single native equivalent:
//   - deriveKeyPairFromSeed: validateSeedPhrase + get64ByteSeedFromMnemonic +
//     crypto.deriveRootKey + crypto.getPublicKey + base64urlEncode — a thin
//     orchestration of native calls. The raw 32-byte Ed25519 root private key
//     is returned directly (no PKCS#8 conversion: every caller previously
//     converted PKCS#8 straight back to raw, so the encode/decode round-trip
//     was dead weight).
//   - Cloud seed backup encrypt/decrypt (Argon2id + AES-GCM + checksum),
//     built on @me2em/crypto primitives (generateArgon2Salt + deriveKeyArgon2id
//     + importAeadKey + encryptAead/decryptAead) and @me2em/core's crypto.sha256
//     for the checksum. The on-disk EncryptedSeedData v1 wire format (split
//     ciphertext/authTag, base64) is preserved; the salt shrank to the
//     canonical 16-byte INTERACTIVE length (generateArgon2Salt('INTERACTIVE')).
//
// Removed (replaced by native / eliminated — no live users, no version
// compatibility to preserve):
//   - PKCS#8 <-> raw conversion (rawPrivateKeyToPkcs8 / pkcs8ToRawPrivateKey /
//     PKCS8_ED25519_PREFIX): Web Crypto import/export glue no caller needed.
//   - hashPrivateKey (plain SHA-256 of the key): replaced by @me2em/crypto's
//     identityId-scoped hashIdentityMaterial (the protocol's hPK pattern).
//     Callers import hashIdentityMaterial directly from '@me2em/crypto'.
//   - deriveEncryptionKeyFromHash (per-handle PBKDF2 over a non-extractable
//     CryptoKey): eliminated — callers now derive a single deterministic
//     non-extractable AES-GCM cache key from hashIdentityMaterial and encrypt
//     directly with encryptAead/decryptAead (see StorageService).
//   - toArrayBuffer (Web Crypto BufferSource glue): removed; native functions
//     take Uint8Array.
//   - generateSeedChecksum / validateSeedChecksum switched from
//     crypto.subtle.digest to crypto.sha256 (sync).

import {
  crypto as me2emCrypto,
  base64urlEncode,
  get64ByteSeedFromMnemonic,
  validateSeedPhrase,
} from '@me2em/core';
import {
  concat,
  CryptoError,
  decryptAead,
  deriveKeyArgon2id,
  encryptAead,
  fromBase64,
  generateArgon2Salt,
  importAeadKey,
  toBase64,
  toHex,
} from '@me2em/crypto';

// ─────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────

export interface KeyPair {
  /** Raw 32-byte Ed25519 root private key (NOT PKCS#8). Wipe after use. */
  privateKey: Uint8Array;
  /** Raw 32-byte Ed25519 public key. */
  publicKey: Uint8Array;
  /** base64url identity identifier = base64urlEncode(publicKey). */
  identityId: string;
  /** Full 64-byte BIP39 seed (only present for seed-derived keys). */
  seedBytes?: Uint8Array;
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
    saltBytes: number;
  };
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
 * through @me2em/core's Ed25519 backend, and `identityId` is its base64url
 * encoding (the canonical @me2em identifier).
 *
 * The private key is returned as raw 32 bytes — callers that need to sign use
 * @me2em/crypto's `signRawToBase64(privateKey, message)` directly, and the
 * session cache key is derived via `hashIdentityMaterial(privateKey, identityId)`
 * (imported from '@me2em/crypto'). Wipe `privateKey` once the cache key and any
 * signatures are produced.
 */
export async function deriveKeyPairFromSeed(seedWords: string[]): Promise<KeyPair> {
  const validation = validateSeedPhrase(seedWords);
  if (!validation.isValid) {
    throw new Error(`Invalid seed phrase: ${validation.error}`);
  }

  const seedBytes = await get64ByteSeedFromMnemonic(seedWords);
  const privateKey = me2emCrypto.deriveRootKey(seedBytes);
  const publicKey = me2emCrypto.getPublicKey(privateKey);
  const identityId = base64urlEncode(publicKey);

  return {
    privateKey,
    publicKey,
    identityId,
    seedBytes,
  };
}

// ─────────────────────────────────────────────────────────────
// Cloud seed backup (Argon2id + AES-GCM + checksum)
// ─────────────────────────────────────────────────────────────

/** First 4 bytes of SHA-256(seedString) as 8 lowercase hex chars (sync). */
function generateSeedChecksum(seedString: string): string {
  const seedBytes = new TextEncoder().encode(seedString);
  return toHex(me2emCrypto.sha256(seedBytes).slice(0, 4));
}

function validateSeedChecksum(seedString: string, storedChecksum: string): boolean {
  return storedChecksum === generateSeedChecksum(seedString);
}

/**
 * Encrypt a seed phrase for cloud storage (Argon2id + AES-GCM) with a checksum
 * appended (`seed|checksum`). Preserves the EncryptedSeedData v1 wire format
 * (split ciphertext/authTag, base64 strings). Argon2id uses the @me2em/crypto
 * INTERACTIVE profile (t=3, m=65536, p=4, 32-byte hash) with the canonical
 * 16-byte salt from `generateArgon2Salt('INTERACTIVE')`.
 */
export async function encryptSeedForCloud(
  seedWords: string[],
  password: string
): Promise<EncryptedSeedData> {
  const validation = validateSeedPhrase(seedWords);
  if (!validation.isValid) {
    throw new Error(`Invalid seed phrase: ${validation.error}`);
  }

  const salt = generateArgon2Salt('INTERACTIVE');
  const { key: keyMaterial } = await deriveKeyArgon2id(password, salt, 'INTERACTIVE');
  const aesKey = await importAeadKey(keyMaterial);

  const seedString = seedWords.join(' ');
  const checksum = generateSeedChecksum(seedString);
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
      saltBytes: 16,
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

    if (salt.length !== 16) throw new Error('Invalid salt length');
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

    if (!validateSeedChecksum(seedString, storedChecksum)) {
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
