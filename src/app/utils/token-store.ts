import { environment } from '../../environments/environment';

/**
 * The one place that holds sign-in tokens.
 *
 * - The access token lives in memory only, so a script that can read localStorage does not find it.
 *   A page load gets a new one from the refresh endpoint (see AuthService.restoreSession).
 * - The refresh token is also kept in localStorage as a fallback for browsers that block the
 *   HttpOnly cookie across sites (Firebase address calling the Cloud Run address). It is tied to
 *   this browser's DPoP key by the server, so a copy of it does not work anywhere else. Set
 *   `cookieOnlyRefresh: true` in an environment file once the site and the API share a domain, and
 *   it is never written to storage.
 */
let accessToken: string | null = null;
const REFRESH_KEY = 'refreshToken';

const cookieOnly = (): boolean => (environment as { cookieOnlyRefresh?: boolean }).cookieOnlyRefresh === true;
const hasStorage = (): boolean => typeof localStorage !== 'undefined';

export const tokenStore = {
  getAccess(): string | null {
    return accessToken;
  },
  setAccess(token: string | null): void {
    accessToken = token;
  },
  getRefresh(): string | null {
    return !cookieOnly() && hasStorage() ? localStorage.getItem(REFRESH_KEY) : null;
  },
  setRefresh(token: string | null): void {
    if (cookieOnly() || !hasStorage()) return;
    if (token) localStorage.setItem(REFRESH_KEY, token);
    else localStorage.removeItem(REFRESH_KEY);
  },
  clear(): void {
    accessToken = null;
    if (hasStorage()) localStorage.removeItem(REFRESH_KEY);
  },
};
