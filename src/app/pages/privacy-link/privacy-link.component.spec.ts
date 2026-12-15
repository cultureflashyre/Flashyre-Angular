import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { PrivacyLinkComponent, PrivacyLinkMode } from './privacy-link.component';
import { PrivacyService } from '../../services/privacy.service';

describe('PrivacyLinkComponent', () => {
  let fixture: ComponentFixture<PrivacyLinkComponent>;
  let service: jasmine.SpyObj<PrivacyService>;

  function open(mode: PrivacyLinkMode, token: string | null = 'abc'): void {
    service = jasmine.createSpyObj('PrivacyService', ['verify', 'acceptNotice', 'declineNotice']);
    service.verify.and.returnValue(of({ ok: true }));
    service.acceptNotice.and.returnValue(of({ ok: true }));
    service.declineNotice.and.returnValue(of({ ok: true }));
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [PrivacyLinkComponent],
      providers: [
        provideRouter([]),
        { provide: PrivacyService, useValue: service },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { data: { mode }, queryParamMap: convertToParamMap(token ? { token } : {}) } }
        }
      ]
    });
    fixture = TestBed.createComponent(PrivacyLinkComponent);
    fixture.detectChanges();
  }

  const text = () => (fixture.nativeElement as HTMLElement).textContent!;
  const button = () => (fixture.nativeElement as HTMLElement).querySelector('button') as HTMLButtonElement | null;
  const press = () => { button()!.click(); fixture.detectChanges(); };
  const calls = () => service.verify.calls.count() + service.acceptNotice.calls.count() + service.declineNotice.calls.count();

  const modes: [PrivacyLinkMode, 'verify' | 'acceptNotice' | 'declineNotice'][] = [
    ['verify', 'verify'], ['accept', 'acceptNotice'], ['decline', 'declineNotice']
  ];

  modes.forEach(([mode, method]) => {
    it(`${mode}: sends nothing until the button is pressed, then sends the token once`, () => {
      open(mode);
      expect(calls()).toBe(0);
      press();
      expect(service[method]).toHaveBeenCalledOnceWith('abc');
      expect(calls()).toBe(1);
      expect(button()).toBeNull();
      expect(text()).toContain('Thank you');
    });
  });

  it('says before declining that the data will be deleted', () => {
    open('decline');
    expect(text()).toContain('your data will be deleted');
  });

  it('shows the link as not valid, with no request, when the token is missing', () => {
    open('accept', null);
    expect(text()).toContain('This link is no longer valid.');
    expect(button()).toBeNull();
    expect(calls()).toBe(0);
  });

  it('shows the link as not valid when the server says TOKEN_INVALID', () => {
    open('verify');
    service.verify.and.returnValue(throwError(() => new HttpErrorResponse({
      status: 400, error: { error: { code: 'TOKEN_INVALID', message: 'This link is not valid or has expired.' } }
    })));
    press();
    expect(text()).toContain('This link is no longer valid.');
    expect(button()).toBeNull();
  });

  it('shows the link as not valid when the token itself is refused', () => {
    open('verify', 'x'.repeat(600));
    service.verify.and.returnValue(throwError(() => new HttpErrorResponse({
      status: 422, error: { error: { code: 'VALIDATION_ERROR', message: 'Request validation failed.' } }
    })));
    press();
    expect(text()).toContain('This link is no longer valid.');
  });

  it('offers to try again after any other failure', () => {
    open('accept');
    service.acceptNotice.and.returnValue(throwError(() => new HttpErrorResponse({ status: 0 })));
    press();
    expect(text()).toContain('Something went wrong. Please try again.');
    service.acceptNotice.and.returnValue(of({ ok: true }));
    press();
    expect(text()).toContain('Thank you');
  });
});
