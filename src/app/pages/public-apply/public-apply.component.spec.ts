import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { PublicApplyComponent } from './public-apply.component';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { ReactiveFormsModule, FormBuilder } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { of, throwError } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import { CollectionFormService } from '../../services/collection-form.service';
import { NO_ERRORS_SCHEMA } from '@angular/core';

describe('PublicApplyComponent', () => {
  let component: PublicApplyComponent;
  let fixture: ComponentFixture<PublicApplyComponent>;
  let mockFormService: jasmine.SpyObj<CollectionFormService>;
  let mockActivatedRoute: any;

  beforeEach(async () => {
    mockFormService = jasmine.createSpyObj('CollectionFormService', ['getPublicFormDetails', 'submitPublicForm']);
    
    mockActivatedRoute = {
      snapshot: {
        paramMap: {
          get: (key: string) => 'test-form-uuid'
        }
      }
    };

    mockFormService.getPublicFormDetails.and.returnValue(of({
      unique_id: 'test-form-uuid',
      title: 'Test Position',
      company_name: 'Test Company',
      logo_url: '',
      require_resume: true,
      is_active: true,
      created_by_phone: '9876543210',
      form_token: 'test-token-123'
    }));

    await TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, ReactiveFormsModule, PublicApplyComponent],
      providers: [
        FormBuilder,
        { provide: ActivatedRoute, useValue: mockActivatedRoute },
        { provide: CollectionFormService, useValue: mockFormService }
      ],
      schemas: [NO_ERRORS_SCHEMA]
    }).compileComponents();

    fixture = TestBed.createComponent(PublicApplyComponent);
    component = fixture.componentInstance;
    component.captchaToken = 'test-token'; // the security check is done unless a test says otherwise
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should fetch form details on initialization', () => {
    expect(component.formId).toBe('test-form-uuid');
    expect(mockFormService.getPublicFormDetails).toHaveBeenCalledWith('test-form-uuid');
    expect(component.formDetails).toBeDefined();
    expect(component.formDetails?.title).toBe('Test Position');
    expect(component.formDetails?.created_by_phone).toBe('9876543210');
  });

  it('should generate correct WhatsApp link with prefilled job title', () => {
    expect(component.whatsappLink).toContain('https://wa.me/919876543210?text=Hi%20with%20Test%20Position');
  });

  it('should validate form fields correctly', () => {
    const form = component.applyForm;
    expect(form.valid).toBeFalse();

    form.controls['name'].setValue('Admin User');
    form.controls['email'].setValue('admin@test.com');
    form.controls['phone_number'].setValue('1234567890');
    form.controls['gender'].setValue('male');

    expect(form.valid).toBeTrue();
  });

  it('should reject invalid names and phone numbers', () => {
    const form = component.applyForm;
    
    form.controls['name'].setValue('Admin123'); // numbers not allowed (nameValidator reports 'pattern')
    expect(form.controls['name'].hasError('pattern')).toBeTrue();

    form.controls['phone_number'].setValue('12345'); // must be 10 digits
    expect(form.controls['phone_number'].hasError('pattern')).toBeTrue();
  });

  it('should submit successfully when form is valid', fakeAsync(() => {
    component.applyForm.controls['name'].setValue('Admin User');
    component.applyForm.controls['email'].setValue('admin@test.com');
    component.applyForm.controls['phone_number'].setValue('1234567890');
    component.applyForm.controls['gender'].setValue('male');
    component.selectedFile = new File([''], 'resume.pdf');
    component.fileError = ''; // the real file-selection flow clears the error once the file passes validation

    mockFormService.submitPublicForm.and.returnValue(of({ message: 'Success' }));
    
    component.formLoadTimestamp = Date.now() - 10000; // page open long enough: no wait
    component.onCaptchaData({ captchaId: 'turnstile', captchaAnswer: 'token-1' });
    component.onSubmit();
    tick(8000);
    
    expect(mockFormService.submitPublicForm).toHaveBeenCalled();
    const sent = mockFormService.submitPublicForm.calls.mostRecent().args[1] as FormData;
    expect(sent.get('captcha_answer')).toBe('token-1');
    expect(component.submitSuccess).toBeTrue();

    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.textContent).toContain('Application Submitted!');
    expect(compiled.textContent).toContain('9876543210');
    expect(compiled.textContent).toContain('Test Position');
  }));

  it('should render the company logo in the header with correct asset path', () => {
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    const logoImg = compiled.querySelector('#flashyre-logo') as HTMLImageElement;
    expect(logoImg).toBeTruthy();
    expect(logoImg.getAttribute('src')).toContain('/assets/main-logo/logo%20-%20flashyre(1500px)-200h.png');
    expect(logoImg.getAttribute('alt')).toBe('Flashyre Logo');
  });

  it('should contain background blobs within bg-blobs-layer to prevent duplicate scrollbars', () => {
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    const blobLayer = compiled.querySelector('.bg-blobs-layer');
    expect(blobLayer).toBeTruthy();
    expect(blobLayer?.querySelector('.bg-blob-1')).toBeTruthy();
    expect(blobLayer?.querySelector('.bg-blob-2')).toBeTruthy();
    const wrapper = compiled.querySelector('.apply-page-wrapper');
    expect(wrapper).toBeTruthy();
  });

  function typeInto(id: string, value: string): void {
    const input = fixture.nativeElement.querySelector('#' + id) as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  it("typing '+91 9945621578' leaves phone_number control valid with value '9945621578'", () => {
    typeInto('phone_number', '+91 9945621578');
    const ctrl = component.applyForm.controls['phone_number'];
    expect(ctrl.value).toBe('9945621578');
    expect(ctrl.valid).toBeTrue();
  });

  it("typing '09962005795' yields '9962005795'", () => {
    typeInto('phone_number', '09962005795');
    expect(component.applyForm.controls['phone_number'].value).toBe('9962005795');
  });

  it('autofilled name with dot, hyphen and accent is valid', () => {
    const ctrl = component.applyForm.controls['name'];
    ctrl.setValue('Dr. José Gupta-Rao');
    expect(ctrl.valid).toBeTrue();
  });

  function fillValidForm(): void {
    component.applyForm.controls['name'].setValue('Admin User');
    component.applyForm.controls['email'].setValue('admin@test.com');
    component.applyForm.controls['phone_number'].setValue('1234567890');
    component.selectedFile = new File([''], 'resume.pdf');
    component.fileError = '';
  }

  it('does not submit until the security check is done', fakeAsync(() => {
    component.onCaptchaData({ captchaId: '', captchaAnswer: '' });
    component.applyForm.controls['name'].setValue('Admin User');
    component.applyForm.controls['email'].setValue('admin@test.com');
    component.applyForm.controls['phone_number'].setValue('1234567890');
    component.selectedFile = new File([''], 'resume.pdf');
    component.fileError = '';
    component.formLoadTimestamp = Date.now() - 10000;

    component.onSubmit();
    tick(8000);

    expect(mockFormService.submitPublicForm).not.toHaveBeenCalled();
    expect(component.errorMessage).toBe('Please complete the security check.');
    expect(component.isSubmitting).toBeFalse();
  }));

  it('submit button is enabled when form is invalid', () => {
    fixture.detectChanges();
    const btn = fixture.nativeElement.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(component.applyForm.invalid).toBeTrue();
    expect(btn.disabled).toBeFalse();
  });

  it('tapping submit with an invalid form marks fields touched and focuses the first invalid control', () => {
    const scrollSpy = spyOn(Element.prototype, 'scrollIntoView');
    const btn = fixture.nativeElement.querySelector('button[type="submit"]') as HTMLButtonElement;
    btn.click();
    fixture.detectChanges();

    expect(component.applyForm.controls['name'].touched).toBeTrue();
    expect(component.applyForm.controls['email'].touched).toBeTrue();
    expect(component.errorMessage).toBe('Please fix the highlighted fields.');
    expect(component.fileError).toBe('Resume is required.');
    expect(mockFormService.submitPublicForm).not.toHaveBeenCalled();
    expect(scrollSpy).toHaveBeenCalled();
    expect(document.activeElement).toBe(fixture.nativeElement.querySelector('#name'));
  });

  it('focuses the resume control when only the resume is missing', () => {
    fillValidForm();
    component.selectedFile = null;
    component.fileError = '';
    spyOn(Element.prototype, 'scrollIntoView');
    component.onSubmit();
    fixture.detectChanges();

    expect(component.fileError).toBe('Resume is required.');
    expect(component.errorMessage).toBe('Please fix the highlighted fields.');
    expect(document.activeElement).toBe(fixture.nativeElement.querySelector('#resume'));
  });

  it('submitting 1 s after load waits until minSeconds then sends exactly one request', fakeAsync(() => {
    fillValidForm();
    mockFormService.submitPublicForm.and.returnValue(of({ message: 'Success' }));
    component.formLoadTimestamp = Date.now() - 1000;

    component.onSubmit();
    expect(component.isSubmitting).toBeTrue();
    tick(6999);
    expect(mockFormService.submitPublicForm).not.toHaveBeenCalled();
    tick(251); // 7 s remainder + 250 ms safety margin
    expect(mockFormService.submitPublicForm).toHaveBeenCalledTimes(1);

    const formData = mockFormService.submitPublicForm.calls.mostRecent().args[1] as FormData;
    expect(parseFloat(formData.get('_duration') as string)).toBeGreaterThanOrEqual(8);
    expect(formData.get('_ts')).toBe(component.formLoadTimestamp.toString());
  }));

  it('re-checks the elapsed time when the timer fires early and only sends once >= minSeconds', fakeAsync(() => {
    fillValidForm();
    mockFormService.submitPublicForm.and.returnValue(of({ message: 'Success' }));
    component.formLoadTimestamp = Date.now() - 1000;

    component.onSubmit();
    // Simulate clock skew / coarse Date.now(): the page clock lags 400 ms behind the timer.
    component.formLoadTimestamp += 400;
    tick(7250); // first timer fires; elapsed is only ~7.85 s
    expect(mockFormService.submitPublicForm).not.toHaveBeenCalled();
    expect(component.isSubmitting).toBeTrue();
    component.onSubmit(); // a tap during the re-check must not start another request
    tick(100); // ~7.95 s, still short
    expect(mockFormService.submitPublicForm).not.toHaveBeenCalled();
    tick(100);
    expect(mockFormService.submitPublicForm).toHaveBeenCalledTimes(1);
    const formData = mockFormService.submitPublicForm.calls.mostRecent().args[1] as FormData;
    expect(parseFloat(formData.get('_duration') as string)).toBeGreaterThanOrEqual(8);
  }));

  it('second tap while waiting does not send a second request', fakeAsync(() => {
    fillValidForm();
    mockFormService.submitPublicForm.and.returnValue(of({ message: 'Success' }));
    component.formLoadTimestamp = Date.now() - 1000;

    component.onSubmit();
    tick(3000);
    component.onSubmit();
    tick(10000);
    expect(mockFormService.submitPublicForm).toHaveBeenCalledTimes(1);
  }));

  it('server 400 leaves the form editable and shows the server message', fakeAsync(() => {
    fillValidForm();
    mockFormService.submitPublicForm.and.returnValue(
      throwError(() => new HttpErrorResponse({ status: 400, error: { error: 'Invalid phone number.' } }))
    );
    component.formLoadTimestamp = Date.now() - 20000;

    component.onSubmit();
    tick(8000);
    expect(component.isSubmitting).toBeFalse();
    expect(component.errorMessage).toBe('Invalid phone number.');
    expect(component.submitSuccess).toBeFalse();
  }));

  describe('server error message rendering', () => {
    const GENERIC = 'Failed to submit application. Please refresh the page and try again.';

    function submitWithServerError(error: any): void {
      fillValidForm();
      mockFormService.submitPublicForm.and.returnValue(
        throwError(() => new HttpErrorResponse({ status: 400, error }))
      );
      component.formLoadTimestamp = Date.now() - 20000;
      component.onSubmit();
      tick(8000);
    }

    it('shows the first message of a field error object', fakeAsync(() => {
      submitWithServerError({ error: { email: ['Enter a valid email address.'] } });
      expect(component.errorMessage).toBe('Enter a valid email address.');
    }));

    it('shows non_field_errors messages', fakeAsync(() => {
      submitWithServerError({ error: { non_field_errors: ['x'] } });
      expect(component.errorMessage).toBe('x');
    }));

    it('still shows a string error as before', fakeAsync(() => {
      submitWithServerError({ error: 'Invalid phone number.' });
      expect(component.errorMessage).toBe('Invalid phone number.');
    }));

    it('falls back to the generic message for an empty object', fakeAsync(() => {
      submitWithServerError({ error: {} });
      expect(component.errorMessage).toBe(GENERIC);
    }));
  });

  it('normalizes name, email and phone in the submitted FormData', fakeAsync(() => {
    fillValidForm();
    component.applyForm.controls['name'].setValue('  Anne   Marie ');
    component.applyForm.controls['email'].setValue(' Dummy@Test.COM ');
    component.applyForm.controls['phone_number'].setValue('+91 9945621578');
    mockFormService.submitPublicForm.and.returnValue(of({ message: 'Success' }));
    component.formLoadTimestamp = Date.now() - 20000;
    // raw phone fails the control pattern (validation runs on control values), so exercise the send step directly
    (component as any).sendSubmission();
    tick(8000);

    const formData = mockFormService.submitPublicForm.calls.mostRecent().args[1] as FormData;
    expect(formData.get('name')).toBe('Anne Marie');
    expect(formData.get('email')).toBe('dummy@test.com');
    expect(formData.get('phone_number')).toBe('9945621578');
  }));

  it('name with a trailing space at the 30 character limit is valid; 31 characters gives maxlength', () => {
    const ctrl = component.applyForm.controls['name'];
    ctrl.setValue('A'.repeat(30) + ' ');
    expect(ctrl.valid).toBeTrue();
    ctrl.setValue('A'.repeat(31));
    expect(ctrl.invalid).toBeTrue();
    expect(ctrl.hasError('maxlength')).toBeTrue();
  });

  describe('age and terms checkboxes', () => {
    function load(extra: Record<string, unknown>): void {
      mockFormService.getPublicFormDetails.and.returnValue(of({
        unique_id: 'test-form-uuid', title: 'Test Position', company_name: 'Test Company', logo_url: '',
        require_resume: false, is_active: true, form_token: 'token-1', ...extra
      } as any));
      fixture = TestBed.createComponent(PublicApplyComponent);
      component = fixture.componentInstance;
      component.captchaToken = 'test-token';
      fixture.detectChanges();
    }

    function fill(): void {
      component.applyForm.patchValue({ name: 'Asha Rao', email: 'asha@example.com', phone_number: '9876543210' });
    }

    function sentData(): FormData {
      return mockFormService.submitPublicForm.calls.mostRecent().args[1] as FormData;
    }

    const urls = { privacy_policy_url: 'https://example.com/privacy', terms_url: 'https://example.com/terms' };

    it('requires both boxes and sends them when the server sends policy links', fakeAsync(() => {
      load(urls);
      mockFormService.submitPublicForm.and.returnValue(of({}));
      fill();
      expect(component.applyForm.valid).toBeFalse();
      component.applyForm.patchValue({ age_confirmed: true, terms_accepted: true });
      expect(component.applyForm.valid).toBeTrue();
      component.onSubmit();
      tick(9000);
      expect(sentData().get('age_confirmed')).toBe('true');
      expect(sentData().get('terms_accepted')).toBe('true');
    }));

    it('links both documents', () => {
      load(urls);
      const hrefs = Array.from(fixture.nativeElement.querySelectorAll('.consent a'))
        .map(a => (a as HTMLAnchorElement).getAttribute('href'));
      expect(hrefs).toEqual([urls.privacy_policy_url, urls.terms_url]);
      expect(fixture.nativeElement.textContent).toContain('I am 18 years or older.');
    });

    it('shows no boxes and sends nothing extra for the old backend', fakeAsync(() => {
      load({});
      mockFormService.submitPublicForm.and.returnValue(of({}));
      fill();
      expect(component.applyForm.contains('age_confirmed')).toBeFalse();
      expect(fixture.nativeElement.querySelector('.consent')).toBeNull();
      component.onSubmit();
      tick(9000);
      expect(sentData().has('age_confirmed')).toBeFalse();
      expect(sentData().has('terms_accepted')).toBeFalse();
    }));

    it('still requires both boxes, without links, when the new backend has no published links', () => {
      load({ privacy_policy_url: null, terms_url: null });
      expect(component.applyForm.contains('terms_accepted')).toBeTrue();
      expect(fixture.nativeElement.querySelectorAll('.consent a').length).toBe(0);
      expect(fixture.nativeElement.textContent).toContain('Privacy Policy');
    });

    it('shows the new error message, fetches a fresh token and keeps what was typed', fakeAsync(() => {
      load({});
      mockFormService.submitPublicForm.and.returnValue(throwError(() => new HttpErrorResponse({
        status: 422,
        error: { error: { code: 'BOT_CHECK_FAILED', message: 'Please try again.', details: {}, request_id: 'r1' } }
      })));
      mockFormService.getPublicFormDetails.calls.reset();
      mockFormService.getPublicFormDetails.and.returnValue(of({ form_token: 'token-2' } as any));
      fill();
      const file = new File(['x'], 'cv.pdf');
      component.selectedFile = file;
      component.onSubmit();
      tick(9000);
      expect(component.errorMessage).toBe('Please try again.');
      expect(mockFormService.getPublicFormDetails).toHaveBeenCalledTimes(1);
      expect(component.formDetails?.form_token).toBe('token-2');
      expect(component.formDetails?.title).toBe('Test Position');
      expect(component.applyForm.value.name).toBe('Asha Rao');
      expect(component.selectedFile).toBe(file);
      expect(component.isSubmitting).toBeFalse();
    }));

    it('shows the new error message when the form cannot be loaded', () => {
      mockFormService.getPublicFormDetails.and.returnValue(throwError(() => new HttpErrorResponse({
        status: 404, error: { error: { code: 'NOT_FOUND', message: 'This form is closed.' } }
      })));
      fixture = TestBed.createComponent(PublicApplyComponent);
      component = fixture.componentInstance;
      fixture.detectChanges();
      expect(component.errorMessage).toBe('This form is closed.');
    });
  });

  describe('submit error wording', () => {
    function submitFailing(status: number, body: unknown): void {
      mockFormService.submitPublicForm.and.returnValue(
        throwError(() => new HttpErrorResponse({ status, error: body })));
      component.applyForm.patchValue({ name: 'Asha Rao', email: 'asha@example.com', phone_number: '9876543210' });
      component.selectedFile = new File(['x'], 'cv.pdf');
      component.fileError = '';
      component.onSubmit();
      tick(9000);
    }

    it('shows which field the new backend refused', fakeAsync(() => {
      submitFailing(422, { error: { code: 'VALIDATION_ERROR', message: 'Request validation failed.',
        details: { email: ['Enter a valid email address.'] }, request_id: 'r' } });
      expect(component.errorMessage).toBe('Enter a valid email address.');
    }));

    it('keeps the minutes wording when there are too many submissions', fakeAsync(() => {
      submitFailing(429, { detail: 'Request was throttled. Expected available in 290 seconds.' });
      expect(component.errorMessage).toContain('try again in 5 minute(s)');
    }));
  });

  it('refuses a resume over 2 MB, the most the backend takes', () => {
    const file = new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'cv.pdf');
    component.onFileSelected({ target: { files: [file], value: '' } } as unknown as Event);
    expect(component.fileError).toBe('File size exceeds the 2MB limit.');
    expect(component.selectedFile).toBeNull();
  });
});
