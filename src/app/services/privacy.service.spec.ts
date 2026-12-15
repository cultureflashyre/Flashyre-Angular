import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { PrivacyService } from './privacy.service';
import { environment } from '../../environments/environment';

describe('PrivacyService', () => {
  let service: PrivacyService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    service = TestBed.inject(PrivacyService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const cases: [string, (s: PrivacyService) => void][] = [
    ['api/privacy/public/verify/', s => s.verify('t').subscribe()],
    ['api/privacy/public/notice/accept/', s => s.acceptNotice('t').subscribe()],
    ['api/privacy/public/notice/decline/', s => s.declineNotice('t').subscribe()],
  ];

  cases.forEach(([path, call]) => {
    it(`posts the token to ${path}`, () => {
      call(service);
      const request = http.expectOne(`${environment.apiUrl}${path}`);
      expect(request.request.method).toBe('POST');
      expect(request.request.body).toEqual({ token: 't' });
      request.flush({ ok: true });
    });
  });
});
