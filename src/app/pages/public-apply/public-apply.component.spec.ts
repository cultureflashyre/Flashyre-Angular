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
    form.controls['gender'].setValue('Male');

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
    component.applyForm.controls['gender'].setValue('Male');
    component.selectedFile = new File([''], 'resume.pdf');
    component.fileError = ''; // the real file-selection flow clears the error once the file passes validation

    mockFormService.submitPublicForm.and.returnValue(of({ message: 'Success' }));
    
    component.formLoadTimestamp = Date.now() - 10000; // page open long enough: no wait
    component.onSubmit();
    tick(8000);
    
    expect(mockFormService.submitPublicForm).toHaveBeenCalled();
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
});
