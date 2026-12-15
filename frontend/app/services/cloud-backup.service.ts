import { deriveKeyArgon2id, toHex } from '@me2em/crypto';
import { decryptSeedFromCloud } from '../lib/identity';
import type { EncryptedSeedData } from '../lib/identity';
import { MediaService } from './media.service';

// ============================================================================
// Types
// ============================================================================

export interface BackupResult {
  success: boolean;
  backupId?: string;
  message?: string;
  timestamp?: number;
}

// ============================================================================
// CloudBackupService Class
// ============================================================================

export class CloudBackupService {
  /**
   * Compute storage path from password using Argon2id
   */
  static async computeStoragePath(password: string): Promise<string> {
    // Fixed public salt built into the client: rainbow-table protection
    // without needing to be secret. Derivation goes through @me2em/crypto's
    // Argon2id INTERACTIVE profile (t=3, m=65536, p=4, 32B) — the same params
    // the original hash-wasm call used — and the 32-byte key is rendered as
    // lowercase hex, so existing storage paths are unchanged for ASCII
    // passwords.
    const publicSalt = new TextEncoder().encode('besafe_seed_salt_v1');
    const { key } = await deriveKeyArgon2id(password, publicSalt, 'INTERACTIVE');
    return toHex(key);
  }

  // ==========================================================================
  // Backup Operations
  // ==========================================================================

  /**
   * Backup encrypted seed to cloud storage using password-derived storage path
   * This method is called after the password has been claimed via PasswordRecoveryService
   */
  static async backupSeedWithPassword(
    encryptedSeed: EncryptedSeedData,
    password: string
  ): Promise<BackupResult> {
    try {
      // Compute storage path from password
      const storagePath = await CloudBackupService.computeStoragePath(password);

      // Use MediaService to upload the seed
      const encryptedBlob = new Blob([
        JSON.stringify({
          encrypted: encryptedSeed.encrypted,
          salt: encryptedSeed.salt,
          iv: encryptedSeed.iv,
          authTag: encryptedSeed.authTag,
          version: encryptedSeed.version,
          kdfParams: encryptedSeed.kdfParams,
        }),
      ]);

      await MediaService.uploadSeed(encryptedBlob, storagePath);

      return {
        success: true,
        message: 'Seed backup created successfully',
        timestamp: Date.now(),
      };
    } catch (error) {
      console.error('Seed backup failed:', error);
      return {
        success: false,
        message: error instanceof Error ? error.message : 'Backup failed',
      };
    }
  }

  /**
   * Backup encrypted seed to cloud storage (original method for compatibility)
   * Updated to use direct S3Service for proper path handling
   */
  static async backupSeed(
    encryptedSeed: EncryptedSeedData,
    password: string
  ): Promise<BackupResult> {
    if (!password) {
      throw new Error('Password is required for backup');
    }

    // Compute storage path from password
    const storagePath = await CloudBackupService.computeStoragePath(password);

    try {
      // Use MediaService to upload the seed
      const encryptedBlob = new Blob([
        JSON.stringify({
          encrypted: encryptedSeed.encrypted,
          salt: encryptedSeed.salt,
          iv: encryptedSeed.iv,
          authTag: encryptedSeed.authTag,
          version: encryptedSeed.version,
          kdfParams: encryptedSeed.kdfParams,
        }),
      ]);

      await MediaService.uploadSeed(encryptedBlob, storagePath);

      return {
        success: true,
        backupId: storagePath,
        message: 'Backup created successfully',
        timestamp: Date.now(),
      };
    } catch (error) {
      console.error('Backup failed:', error);
      return {
        success: false,
        message: error instanceof Error ? error.message : 'Backup failed',
      };
    }
  }

  /**
   * Restore seed from cloud backup by password (new method using storage path)
   */
  static async restoreSeedByPassword(password: string): Promise<EncryptedSeedData | null> {
    try {
      // Compute storage path from password
      const storagePath = await CloudBackupService.computeStoragePath(password);

      // Direct S3 URL
      const s3Url = `https://s3.tebi.io/besafe.backet/seeds/${storagePath}/seed.enc`;

      // Download directly from S3
      const response = await fetch(s3Url);

      if (!response.ok) {
        console.log('Seed restore failed');
        return null;
      }

      const text = await response.text();
      const encryptedSeed: EncryptedSeedData = JSON.parse(text);

      // Basic validation
      if (!encryptedSeed.encrypted || !encryptedSeed.salt || !encryptedSeed.iv) {
        console.log('Invalid seed format');
        return null;
      }

      return encryptedSeed;
    } catch (error) {
      console.log('Seed restore failed', error);
      return null;
    }
  }

  /**
   * Restore seed from cloud backup by userId (requires active session)
   */
  static async restoreSeedByUserId(userId: string): Promise<EncryptedSeedData | null> {
    if (!userId) {
      throw new Error('User ID is required for restore');
    }

    try {
      // Use MediaService to download the seed (not implemented yet)
      // For now, use direct S3 URL as fallback
      const s3Url = `https://s3.tebi.io/besafe.backet/handles/${userId}/backups/encrypted-seed.enc`;
      const response = await fetch(s3Url);

      if (!response.ok) {
        throw new Error('Backup not found');
      }

      const blob = await response.blob();
      const text = await blob.text();
      const encryptedSeed: EncryptedSeedData = JSON.parse(text);
      return encryptedSeed;
    } catch (error) {
      console.error('Restore failed:', error);
      throw error;
    }
  }

  /**
   * Restore seed by password and decrypt it
   * Used for account recovery flow
   */
  static async restoreAndDecryptSeedByPassword(password: string, handleId: string): Promise<string[] | null> {
    // 1. Download encrypted seed by password
    const encryptedSeed = await CloudBackupService.restoreSeedByPassword(password);

    if (!encryptedSeed) {
      throw new Error('No backup found for this password');
    }

    // 2. Decrypt the seed using the password and userId
    try {
      const seed = await decryptSeedFromCloud(encryptedSeed, password);
      return seed;
    } catch (error) {
      console.error('Decryption failed:', error);
      throw new Error('Invalid password or corrupted backup');
    }
  }
}
