import { tokenStore } from './token-store';

describe('tokenStore', () => {
  afterEach(() => tokenStore.clear());

  it('keeps the access token out of localStorage', () => {
    tokenStore.setAccess('access-token');
    expect(tokenStore.getAccess()).toBe('access-token');
    expect(Object.values({ ...localStorage })).not.toContain('access-token');
  });

  it('keeps the refresh token as the cross-site fallback and clears both', () => {
    tokenStore.setAccess('a');
    tokenStore.setRefresh('r');
    expect(tokenStore.getRefresh()).toBe('r');
    tokenStore.clear();
    expect(tokenStore.getAccess()).toBeNull();
    expect(tokenStore.getRefresh()).toBeNull();
  });
});
