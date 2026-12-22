// src/app/utils/auth-utils.ts
import { environment } from '../../environments/environment';
import { jwtDecode } from 'jwt-decode';
import { tokenStore } from './token-store';
import { currentDPoPService } from '../services/dpop-crypto.service';

export const AUTH_STORAGE_KEYS = [
  'jwtToken',
  'refreshToken',
  'userProfile',
  'user_id',
  'userId',
  'userType',
  'isSuperUser',
  'firstName',
  'lastName',
] as const;

/**
 * Clears all authentication and user identity data from localStorage.
 * Preserves hardware/client identifiers like device_id.
 */
export function clearAllAuthData(): void {
  tokenStore.clear();
  if (typeof localStorage === 'undefined') return;
  for (const key of AUTH_STORAGE_KEYS) {
    localStorage.removeItem(key);
  }
}

/**
 * Retrieves the currently stored access token.
 */
export function getJWTToken(): string | null {
  if (typeof localStorage === 'undefined') return null;
  return tokenStore.getAccess();
}

/**
 * Retrieves the stored refresh token as a fallback for cross-origin environments
 * where HttpOnly cookies may be blocked or not transmitted by the browser.
 */
export function getRefreshToken(): string | null {
  if (typeof localStorage === 'undefined') return null;
  return tokenStore.getRefresh();
}

/**
 * Checks if the user is authenticated with a valid, non-expired access token.
 */
export function isAuthenticated(): boolean {
  const token = getJWTToken();
  if (!token) return false;
  try {
    const decoded = jwtDecode<{ exp: number }>(token);
    return new Date(decoded.exp * 1000) > new Date();
  } catch {
    return false;
  }
}

/**
 * Checks whether an access token is expired or about to expire within thresholdMs.
 */
export function isTokenExpired(token: string | null, thresholdMs: number = 0): boolean {
  if (!token) return true;
  try {
    const decoded = jwtDecode<{ exp: number }>(token);
    return new Date(decoded.exp * 1000 - thresholdMs) <= new Date();
  } catch {
    return true;
  }
}

/**
 * Ends this sign-in on the server too, so its refresh token cannot bring the session back.
 * Call it before the stored tokens are cleared. Never delays or blocks signing out.
 */
export function endServerSession(): void {
  if (typeof localStorage === 'undefined') return;
  const access = tokenStore.getAccess();
  const refresh = tokenStore.getRefresh();
  if (!access && !refresh) return;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (access) headers['Authorization'] = `Bearer ${access}`;
  const url = `${environment.apiUrl}api/auth/logout/`;
  const body = JSON.stringify(refresh ? { refresh } : {});
  const send = (proof: string | null) => {
    if (proof) headers['DPoP'] = proof;
    return fetch(url, { method: 'POST', headers, credentials: 'include', keepalive: true, body })
      .catch(() => undefined);
  };
  const dpop = access ? currentDPoPService() : null;
  if (!dpop) {
    send(null);
    return;
  }
  // The proof names this access token. If it cannot be made, the server still ends the sign-in
  // from the refresh token in the body.
  dpop.generateDPoPProof('POST', url, access).then(send, () => send(null));
}
