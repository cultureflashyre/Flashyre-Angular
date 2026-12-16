import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { jwtInterceptor } from './jwt.interceptor';
import { DPoPCryptoService } from '../services/dpop-crypto.service';
import { CorporateAuthService } from '../services/corporate-auth.service';
import { AuthService } from '../services/candidate.service';
import { tokenStore } from '../utils/token-store';

/** An old, expired session in the browser must not get in the way of the public privacy links. */
describe('jwtInterceptor on public privacy addresses', () => {
  const expired = `x.${btoa(JSON.stringify({ exp: 1 }))}.y`;
  let http: HttpClient;
  let backend: HttpTestingController;
  const router = jasmine.createSpyObj('Router', ['navigate']);

  beforeEach(() => {
    tokenStore.setAccess(expired);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([jwtInterceptor])),
        provideHttpClientTesting(),
        { provide: Router, useValue: router },
        { provide: DPoPCryptoService, useValue: { generateDPoPProof: () => Promise.resolve(null) } },
        { provide: CorporateAuthService, useValue: { getJWTToken: () => expired } },
        { provide: AuthService, useValue: { getJWTToken: () => expired } },
      ]
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => tokenStore.setAccess(null));

  it('sends the request as it is: no token, no refresh first', async () => {
    http.post('http://api.test/api/privacy/public/verify/', { token: 't' }).subscribe({ error: () => {} });
    await new Promise(resolve => setTimeout(resolve, 20));
    const request = backend.expectOne('http://api.test/api/privacy/public/verify/');
    expect(request.request.headers.has('Authorization')).toBeFalse();
    request.flush({ ok: true });
    backend.verify();
  });
});
