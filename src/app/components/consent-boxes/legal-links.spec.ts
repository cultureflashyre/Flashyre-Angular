import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { NgxSpinnerService } from 'ngx-spinner';
import { SocialAuthService } from '@abacritt/angularx-social-login';
import { Subject, of } from 'rxjs';
import { Footer8 } from '../footer8/footer8.component';
import { LandingPageFooter } from '../landing-page-footer/landing-page-footer.component';
import { SignupCandidate1 } from '../signup-candidate1/signup-candidate1.component';
import { SignupCorporate1 } from '../signup-corporate1/signup-corporate1.component';
import { AuthService } from '../../services/candidate.service';
import { CorporateAuthService } from '../../services/corporate-auth.service';
import { UserProfileService } from '../../services/user-profile.service';
import { ThumbnailService } from '../../services/thumbnail.service';

const hrefs = (el: HTMLElement) => Array.from(el.querySelectorAll('a')).map(a => a.getAttribute('href'));

describe('links to the legal pages', () => {
  for (const [name, footer] of [['footer8', Footer8], ['landing page footer', LandingPageFooter]] as const) {
    it(`${name} links to both pages and to no placeholder for them`, () => {
      TestBed.configureTestingModule({ imports: [footer as any] });
      const fixture = TestBed.createComponent(footer as any);
      fixture.detectChanges();
      const links = hrefs(fixture.nativeElement as HTMLElement);
      expect(links.filter(h => h === '/privacy-policy').length).toBe(2);
      expect(links.filter(h => h === '/terms').length).toBe(2);
    });
  }
});

describe('sign-up consent', () => {
  const auth = { completeGoogleSignup: jasmine.createSpy('complete').and.returnValue(of({ access: 'a' })) };
  let social: { authState: Subject<any>; initState: Subject<any> };
  beforeEach(() => (social = { authState: new Subject(), initState: new Subject() }));

  function open<T>(type: new (...args: any[]) => T) {
    TestBed.configureTestingModule({
      imports: [type as any, HttpClientTestingModule],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        { provide: CorporateAuthService, useValue: auth },
        { provide: SocialAuthService, useValue: social },
        { provide: NgxSpinnerService, useValue: { show() {}, hide() {} } },
        { provide: UserProfileService, useValue: { fetchUserProfile: () => of({}) } },
        { provide: ThumbnailService, useValue: { getUserInitials: () => 'AB' } }
      ]
    });
    TestBed.overrideComponent(type as any, { set: { schemas: [CUSTOM_ELEMENTS_SCHEMA] } });
    const fixture = TestBed.createComponent(type as any);
    spyOn(localStorage, 'setItem');
    spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    return { fixture, component: fixture.componentInstance as any };
  }

  function fill(component: any) {
    const form = component.signupForm;
    for (const name of ['email', 'phone_number']) {
      form.get(name).clearAsyncValidators();
    }
    form.patchValue({
      first_name: 'Asha', last_name: 'Rao', phone_number: '9876543210', email: 'asha@example.com',
      password: 'Passw0rd!', confirm_password: 'Passw0rd!'
    });
    component.onCaptchaData({ captchaId: 'turnstile', captchaAnswer: 'token' });
  }

  for (const type of [SignupCandidate1, SignupCorporate1] as const) {
    it(`${type.name} asks for age and terms, links both pages and sends the answers`, () => {
      const { fixture, component } = open(type as any);
      fixture.detectChanges();
      fill(component);
      const page = fixture.nativeElement as HTMLElement;
      expect(component.signupForm.valid).withContext('boxes not ticked').toBeFalse();
      expect(hrefs(page)).toContain('/privacy-policy');
      expect(hrefs(page)).toContain('/terms');

      component.signupForm.patchValue({ age_confirmed: true, terms_accepted: true });
      component.onSubmit();
      const sent = TestBed.inject(HttpTestingController).expectOne(r => r.url.endsWith('api/auth/signup/')).request.body;
      expect(sent.age_confirmed).toBeTrue();
      expect(sent.terms_accepted).toBeTrue();
    });
  }

  it('Google sign-up needs the boxes and sends the Google token', () => {
    const { fixture, component } = open(SignupCandidate1);
    fixture.detectChanges();
    component.googleUserData = { idToken: 'google-token', email: 'g@example.com', first_name: 'G', last_name: 'P' };
    component.showPhonePopup = true;
    component.phonePopupForm.get('popup_phone_number').clearAsyncValidators();
    component.phonePopupForm.patchValue({ popup_phone_number: '9876543210' });
    component.onPhoneSubmit();
    expect(auth.completeGoogleSignup).not.toHaveBeenCalled();

    component.phonePopupForm.patchValue({ age_confirmed: true, terms_accepted: true });
    component.onPhoneSubmit();
    expect(auth.completeGoogleSignup).toHaveBeenCalledWith(jasmine.objectContaining({
      idToken: 'google-token', age_confirmed: true, terms_accepted: true
    }));
  });

  it('keeps the Google token from the check for the second step', () => {
    (auth as any).googleAuthCheck = () => of({ status: 'INCOMPLETE_SIGNUP', email: 'g@example.com', first_name: 'G', last_name: 'P' });
    const { fixture, component } = open(SignupCandidate1);
    fixture.detectChanges();
    social.authState.next({ idToken: 'google-token' });
    expect(component.googleUserData.idToken).toBe('google-token');
  });
});
