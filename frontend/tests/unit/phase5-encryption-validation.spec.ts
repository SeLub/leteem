/**
 * Phase 5: Identity & Encryption — Automated Test Suite
 *
 * Tests the @me2em-native identity & encryption model that replaced the old
 * in-tree hash-based implementation:
 *   - deriveKeyPairFromSeed (raw 32B Ed25519 privateKey + base64url identityId)
 *   - hashIdentityMaterial (identityId-scoped hPK session material)
 *   - importAeadKey + encryptAead/decryptAead (single non-extractable AES-GCM
 *     cache key per identity — the StorageService model)
 *   - session CryptoKey RAM management (setSessionCryptoKey/get/clear)
 *
 * Run with: npm run test -- phase5-encryption-validation.spec.ts
 */

import { describe, it, expect, afterEach } from 'vitest';
import {
  setSessionCryptoKey,
  getSessionCryptoKey,
  clearSessionCryptoKey,
} from '@/services/account.service';
import { generateSeedPhrase } from '@me2em/core';
import {
  decryptAead,
  encryptAead,
  hashIdentityMaterial,
  importAeadKey,
} from '@me2em/crypto';
import { deriveKeyPairFromSeed } from '@/lib/identity';

const enc = new TextEncoder();

// ============================================================================
// Unit Tests: Keypair derivation
// ============================================================================

describe('Phase 5: deriveKeyPairFromSeed', () => {
  it('derives a raw 32B privateKey, 32B publicKey, base64url identityId', async () => {
    const seed = await generateSeedPhrase();
    const kp = await deriveKeyPairFromSeed(seed);
    expect(kp.privateKey).toBeInstanceOf(Uint8Array);
    expect(kp.privateKey.length).toBe(32); // raw Ed25519, NOT PKCS#8 (was 48)
    expect(kp.publicKey.length).toBe(32);
    expect(kp.identityId).toMatch(/^[A-Za-z0-9_-]{43}$/); // base64url, no padding
  });

  it('is deterministic (same seed -> same identityId + publicKey)', async () => {
    const seed = await generateSeedPhrase();
    const a = await deriveKeyPairFromSeed(seed);
    const b = await deriveKeyPairFromSeed(seed);
    expect(a.identityId).toBe(b.identityId);
    expect(a.publicKey).toEqual(b.publicKey);
  });

  it('derives different identityIds from different seeds', async () => {
    const a = await deriveKeyPairFromSeed(await generateSeedPhrase());
    const b = await deriveKeyPairFromSeed(await generateSeedPhrase());
    expect(a.identityId).not.toBe(b.identityId);
  });

  it('rejects an invalid seed phrase', async () => {
    await expect(deriveKeyPairFromSeed(['invalid', 'seed', 'words'])).rejects.toThrow(
      'Invalid seed phrase'
    );
  });
});

// ============================================================================
// Unit Tests: identityId-scoped session material
// ============================================================================

describe('Phase 5: hashIdentityMaterial', () => {
  it('produces a 32B identityId-scoped hash', async () => {
    const kp = await deriveKeyPairFromSeed(await generateSeedPhrase());
    const h = await hashIdentityMaterial(kp.privateKey, kp.identityId);
    expect(h).toBeInstanceOf(Uint8Array);
    expect(h.length).toBe(32);
  });

  it('is deterministic for the same (privateKey, identityId)', async () => {
    const kp = await deriveKeyPairFromSeed(await generateSeedPhrase());
    const h1 = await hashIdentityMaterial(kp.privateKey, kp.identityId);
    const h2 = await hashIdentityMaterial(kp.privateKey, kp.identityId);
    expect(h1).toEqual(h2);
  });

  it('differs across identities (identityId scoping)', async () => {
    const a = await deriveKeyPairFromSeed(await generateSeedPhrase());
    const b = await deriveKeyPairFromSeed(await generateSeedPhrase());
    const ha = await hashIdentityMaterial(a.privateKey, a.identityId);
    const hb = await hashIdentityMaterial(b.privateKey, b.identityId);
    expect(ha).not.toEqual(hb);
  });

  it('is one-way (hash != privateKey)', async () => {
    const kp = await deriveKeyPairFromSeed(await generateSeedPhrase());
    const h = await hashIdentityMaterial(kp.privateKey, kp.identityId);
    expect(h).not.toEqual(kp.privateKey);
  });
});

// ============================================================================
// Session CryptoKey Management (RAM cache key)
// ============================================================================

describe('Phase 5: Session CryptoKey Management', () => {
  afterEach(() => {
    clearSessionCryptoKey();
  });

  it('sets and retrieves a non-extractable AES-GCM cache key', async () => {
    const kp = await deriveKeyPairFromSeed(await generateSeedPhrase());
    const material = await hashIdentityMaterial(kp.privateKey, kp.identityId);
    const cacheKey = await importAeadKey(material);
    setSessionCryptoKey(cacheKey);
    const retrieved = getSessionCryptoKey();
    expect(retrieved).toBe(cacheKey);
    expect(retrieved?.extractable).toBe(false);
    expect(retrieved?.algorithm.name).toBe('AES-GCM');
  });

  it('clears the session cache key on logout', async () => {
    const kp = await deriveKeyPairFromSeed(await generateSeedPhrase());
    const material = await hashIdentityMaterial(kp.privateKey, kp.identityId);
    setSessionCryptoKey(await importAeadKey(material));
    expect(getSessionCryptoKey()).not.toBeNull();
    clearSessionCryptoKey();
    expect(getSessionCryptoKey()).toBeNull();
  });

  it('returns null when no cache key is set', () => {
    clearSessionCryptoKey();
    expect(getSessionCryptoKey()).toBeNull();
  });

  it('isolates cache keys between two sessions', async () => {
    const a = await deriveKeyPairFromSeed(await generateSeedPhrase());
    const b = await deriveKeyPairFromSeed(await generateSeedPhrase());
    const keyA = await importAeadKey(await hashIdentityMaterial(a.privateKey, a.identityId));
    const keyB = await importAeadKey(await hashIdentityMaterial(b.privateKey, b.identityId));

    setSessionCryptoKey(keyA);
    expect(getSessionCryptoKey()).toBe(keyA);
    clearSessionCryptoKey();

    setSessionCryptoKey(keyB);
    expect(getSessionCryptoKey()).toBe(keyB);
    expect(getSessionCryptoKey()).not.toBe(keyA);
  });
});

// ============================================================================
// Cache-key encrypt/decrypt (the StorageService model)
// ============================================================================

describe('Phase 5: Cache-key encrypt/decrypt', () => {
  it('round-trips a message through encryptAead/decryptAead', async () => {
    const kp = await deriveKeyPairFromSeed(await generateSeedPhrase());
    const cacheKey = await importAeadKey(
      await hashIdentityMaterial(kp.privateKey, kp.identityId)
    );
    const msg = enc.encode('hello leteem — encrypted message round-trip');
    const { ciphertext, iv } = await encryptAead(cacheKey, msg);
    expect(iv.length).toBe(12);
    const recovered = await decryptAead(cacheKey, ciphertext, iv);
    expect(Array.from(recovered)).toEqual(Array.from(msg));
  });

  it('is deterministic across sessions (same seed -> same cache-key material)', async () => {
    const seed = await generateSeedPhrase();
    const a = await deriveKeyPairFromSeed(seed);
    const b = await deriveKeyPairFromSeed(seed);
    const ma = await hashIdentityMaterial(a.privateKey, a.identityId);
    const mb = await hashIdentityMaterial(b.privateKey, b.identityId);
    expect(ma).toEqual(mb);
  });

  it('fails to decrypt with a wrong identity key (GCM auth)', async () => {
    const a = await deriveKeyPairFromSeed(await generateSeedPhrase());
    const b = await deriveKeyPairFromSeed(await generateSeedPhrase());
    const encKey = await importAeadKey(await hashIdentityMaterial(a.privateKey, a.identityId));
    const decKey = await importAeadKey(await hashIdentityMaterial(b.privateKey, b.identityId));
    const { ciphertext, iv } = await encryptAead(encKey, enc.encode('secret'));
    await expect(decryptAead(decKey, ciphertext, iv)).rejects.toThrow();
  });
});

// ============================================================================
// Performance
// ============================================================================

describe('Phase 5: Performance', () => {
  it('hashIdentityMaterial is fast (<50ms)', async () => {
    const kp = await deriveKeyPairFromSeed(await generateSeedPhrase());
    const t = performance.now();
    await hashIdentityMaterial(kp.privateKey, kp.identityId);
    expect(performance.now() - t).toBeLessThan(50);
  });

  it('seed phrase generation is reasonably fast (<100ms)', async () => {
    const t = performance.now();
    const seed = await generateSeedPhrase();
    expect(performance.now() - t).toBeLessThan(100);
    expect(seed).toHaveLength(12);
  });

  it('keypair derivation is reasonably fast (<200ms)', async () => {
    const seed = await generateSeedPhrase();
    const t = performance.now();
    const kp = await deriveKeyPairFromSeed(seed);
    expect(performance.now() - t).toBeLessThan(200);
    expect(kp.identityId).toBeDefined();
  });
});
