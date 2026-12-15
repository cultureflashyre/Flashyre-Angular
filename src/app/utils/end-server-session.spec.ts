import { endServerSession } from './auth-utils';

describe('endServerSession', () => {
  let sent: jasmine.Spy;
  beforeEach(() => {
    localStorage.removeItem('jwtToken');
    localStorage.removeItem('refreshToken');
    sent = spyOn(window, 'fetch').and.resolveTo(new Response(null, { status: 204 }));
  });
  afterEach(() => {
    localStorage.removeItem('jwtToken');
    localStorage.removeItem('refreshToken');
  });

  it('tells the server to end this sign-in, with both tokens', () => {
    localStorage.setItem('jwtToken', 'access-1');
    localStorage.setItem('refreshToken', 'refresh-1');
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
    localStorage.setItem('jwtToken', 'access-1');
    sent.and.rejectWith(new Error('offline'));
    expect(() => endServerSession()).not.toThrow();
  });
});
