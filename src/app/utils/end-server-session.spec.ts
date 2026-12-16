import { endServerSession } from './auth-utils';
import { tokenStore } from './token-store';

describe('endServerSession', () => {
  let sent: jasmine.Spy;
  beforeEach(() => {
    tokenStore.setAccess(null);
    tokenStore.setRefresh(null);
    sent = spyOn(window, 'fetch').and.resolveTo(new Response(null, { status: 204 }));
  });
  afterEach(() => {
    tokenStore.setAccess(null);
    tokenStore.setRefresh(null);
  });

  it('tells the server to end this sign-in, with both tokens', () => {
    tokenStore.setAccess('access-1');
    tokenStore.setRefresh('refresh-1');
    endServerSession();
    const [url, options] = sent.calls.mostRecent().args;
    expect(url).toContain('api/auth/logout/');
    expect(options.method).toBe('POST');
    expect(options.keepalive).toBeTrue();
    expect(options.headers['Authorization']).toBe('Bearer access-1');
    expect(JSON.parse(options.body)).toEqual({ refresh: 'refresh-1' });
  });

  it('does nothing when nobody is signed in', () => {
    endServerSession();
    expect(sent).not.toHaveBeenCalled();
  });

  it('never stops a sign-out when the server cannot be reached', async () => {
    tokenStore.setAccess('access-1');
    sent.and.rejectWith(new Error('offline'));
    expect(() => endServerSession()).not.toThrow();
  });
});
