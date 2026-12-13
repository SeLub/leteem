import type { ApiResponse, LoginCredentials, LoginResponse, ProfileResponse } from '@/types';

import type { RefreshTokenResponse, Session } from '@/types/account';
import type { FullProfile } from '~/types/profile';
import { signRawToBase64 } from '@me2em/crypto';
import { pkcs8ToRawPrivateKey } from '@/lib/identity';
import { UserService } from './user.service';
import { DeviceService } from './device.service';
import { API_CONFIG } from './api-config';

/**
 * Базовые операции с бэкендом для аутентификации
 */
export class AuthService {
  private static readonly API_BASE = API_CONFIG.BASE_URL;

  /**
   * Логин на бэкенде
   */
  static async login(credentials: LoginCredentials): Promise<LoginResponse> {
    const finalDeviceId = credentials.deviceId || `web-browser-${Date.now()}`;
    // Generate deviceName from user-agent if not provided
    const deviceName = credentials.deviceName || DeviceService.getUserAgent();

    // First, request a challenge from the server
    const challengeRes = await fetch(`${this.API_BASE}/auth/login/challenge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        publicKey: credentials.publicKey,
        action: 'login',
      }),
    });

    if (!challengeRes.ok) {
      const error = await challengeRes.text().catch(() => 'Unknown error');
      throw new Error(`Challenge request failed: ${error}`);
    }

    const challengeData: ApiResponse<{
      challengeId: string;
      challenge: string;
      expiresAt: number;
    }> = await challengeRes.json();
    if (!challengeData.success || !challengeData.data) {
      throw new Error(challengeData.error || 'Failed to get challenge');
    }

    const { challengeId, challenge } = challengeData.data;

    // Sign the challenge with the caller-supplied private key (PKCS#8). The
    // raw 32-byte key is extracted and signed via @me2em/crypto's Ed25519
    // backend; this runs during account creation/recovery, before the key is
    // destroyed.

    // Note: The privateKey parameter should be provided by the caller
    // If not available, it means we're trying to login without a proper key derivation
    if (!credentials.privateKey) {
      throw new Error(
        'Private key not available. Please complete account creation or recovery first.'
      );
    }

    const signature = signRawToBase64(
      pkcs8ToRawPrivateKey(credentials.privateKey),
      new TextEncoder().encode(challenge)
    );

    // Send the signature back to the server to complete authentication
    const authRes = await fetch(`${this.API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        challengeId,
        publicKey: credentials.publicKey,
        signature,
        deviceName, // Required by backend DTO
        deviceId: finalDeviceId, // Still send deviceId for reference
      }),
    });

    if (!authRes.ok) {
      const error = await authRes.text().catch(() => 'Unknown error');
      throw new Error(`Backend authentication failed: ${error}`);
    }

    const data: ApiResponse<LoginResponse> = await authRes.json();
    if (!data.success) {
      throw new Error(data.error || 'Login failed');
    }
    if (!data.data) {
      throw new Error('Missing data in successful response');
    }
    return data.data;
  }

  /**
   * Выход из аккаунта
   */
  static async logout(): Promise<void> {
    try {
      await fetch(`${this.API_BASE}/auth/logout`, {
        method: 'POST',
        credentials: 'include',
      });
    } catch (error) {
      console.warn('Failed to logout from backend:', error);
    }
  }

  /**
   * Получение информации о текущем пользователе
   */
  static async getCurrentUser(): Promise<FullProfile | null> {
    try {
      const res = await fetch(`${this.API_BASE}/auth/profile`, {
        credentials: 'include',
      });

      if (res.ok) {
        const response: ApiResponse<FullProfile> = await res.json();
        return response.success && response.data ? response.data : null;
      }
      return null;
    } catch {
      return null;
    }
  }

  /**
   * Проверка аутентификации
   */
  static async checkAuth(): Promise<boolean> {
    try {
      const user = await this.getCurrentUser();
      return !!user;
    } catch {
      return false;
    }
  }

  // ==================== Auth Endpoints ====================

  /**
   * Получение списка активных сессий
   */
  static async getSessions(): Promise<Session[]> {
    const res = await fetch(`${this.API_BASE}/auth/sessions`, {
      method: 'GET',
      credentials: 'include',
    });

    if (!res.ok) {
      const error = await res.text().catch(() => 'Unknown error');
      throw new Error(`Failed to get sessions: ${error}`);
    }

    const data: ApiResponse<{ sessions: Session[] }> = await res.json();
    if (!data.success) {
      throw new Error(data.error || 'Failed to get sessions');
    }

    return data.data?.sessions || [];
  }

  /**
   * Отзыв конкретной сессии (кроме текущей)
   */
  static async revokeSession(sessionId: string): Promise<void> {
    const res = await fetch(`${this.API_BASE}/auth/sessions/revoke/${sessionId}`, {
      method: 'POST',
      credentials: 'include',
    });

    if (!res.ok) {
      const error = await res.text().catch(() => 'Unknown error');
      throw new Error(`Failed to revoke session: ${error}`);
    }

    const data: ApiResponse = await res.json();
    if (!data.success) {
      throw new Error(data.error || 'Failed to revoke session');
    }
  }

  /**
   * Закрыть все сессии, кроме текущей
   */
  static async revokeAllOtherSessions(): Promise<void> {
    const res = await fetch(`${this.API_BASE}/auth/sessions/revoke-all`, {
      method: 'POST',
      credentials: 'include',
    });

    if (!res.ok) {
      const error = await res.text().catch(() => 'Unknown error');
      throw new Error(`Failed to revoke all sessions: ${error}`);
    }

    const data: ApiResponse = await res.json();
    if (!data.success) {
      throw new Error(data.error || 'Failed to revoke all sessions');
    }
  }

  /**
   * Обновление access и refresh токенов
   */
  static async refreshTokens(): Promise<RefreshTokenResponse> {
    const res = await fetch(`${this.API_BASE}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
    });

    if (!res.ok) {
      const error = await res.text().catch(() => 'Unknown error');
      throw new Error(`Token refresh failed: ${error}`);
    }

    const data: ApiResponse<RefreshTokenResponse> = await res.json();
    if (!data.success) {
      throw new Error(data.error || 'Token refresh failed');
    }
    if (!data.data) {
      throw new Error('Missing data in successful response');
    }
    return data.data;
  }

  /**
   * ✅ Переключение на другой handle
   * 
   * Логика:
   * 1. Ищет существующую сессию для этого handle
   * 2. Если найдена → переиспользует её (выдаёт новые токены)
   * 3. Если не найдена → создаёт новую сессию
   * 4. Выдаёт новые cookies
   * 5. WebSocket переподключается автоматически
   */
  static async switchToHandle(
    handleId: string
  ): Promise<{ sessionId: string; handleId: string }> {
    const res = await fetch(`${this.API_BASE}/auth/sessions/switch-handle/${handleId}`, {
      method: 'POST',
      credentials: 'include',
    });

    if (!res.ok) {
      const error = await res.text().catch(() => 'Unknown error');
      throw new Error(`Failed to switch handle: ${error}`);
    }

    const data: ApiResponse<{ sessionId: string; handleId: string; message: string }> =
      await res.json();
    if (!data.success) {
      throw new Error(data.error || 'Failed to switch handle');
    }

    if (!data.data) {
      throw new Error('Missing data in successful response');
    }

    return {
      sessionId: data.data.sessionId,
      handleId: data.data.handleId,
    };
  }

  /**
   * Получение публичного ключа пользователя (для отладки)
   */
  static async getUserPublicKey(userId: string): Promise<string> {
    const res = await fetch(`${this.API_BASE}/auth/user/${userId}/public-key`, {
      method: 'GET',
      credentials: 'include',
    });

    if (!res.ok) {
      const error = await res.text().catch(() => 'Unknown error');
      throw new Error(`Failed to get public key: ${error}`);
    }

    const data: ApiResponse<{ publicKey: string }> = await res.json();
    if (!data.success) {
      throw new Error(data.error || 'Failed to get public key');
    }
    if (!data.data || !data.data.publicKey) {
      throw new Error('Missing public key in successful response');
    }
    return data.data.publicKey;
  }

  // ==================== Profile Endpoints ====================

  /**
   * Получение профиля текущего пользователя
   */
  static async getProfile(): Promise<ProfileResponse> {
    const res = await fetch(`${this.API_BASE}/auth/profile`, {
      method: 'GET',
      credentials: 'include',
    });

    if (!res.ok) {
      const error = await res.text().catch(() => 'Unknown error');
      throw new Error(`Failed to get profile: ${error}`);
    }

    const data: ApiResponse<ProfileResponse> = await res.json();
    if (!data.success) {
      throw new Error(data.error || 'Failed to get profile');
    }
    if (!data.data) {
      throw new Error('Missing data in successful response');
    }
    return data.data;
  }

  /**
   * Обновление отображаемого имени
   */
  static async updateDisplayName(displayName: string): Promise<void> {
    const res = await fetch(`${this.API_BASE}/profile/display-name`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ displayName }),
    });

    if (!res.ok) {
      const error = await res.text().catch(() => 'Unknown error');
      throw new Error(`Failed to update display name: ${error}`);
    }

    const data: ApiResponse = await res.json();
    if (!data.success) {
      throw new Error(data.error || 'Failed to update display name');
    }
  }

  /**
   * Update username (now calls separate endpoints)
   */
  static async setUsername(username: string, displayName?: string): Promise<void> {
    // Call UserService to update the username properly via the handles endpoint
    await UserService.setUsername(username, displayName);
  }
}
