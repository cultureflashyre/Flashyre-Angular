import { Component, ElementRef, OnInit, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, RouterModule, RouterLink } from '@angular/router';
import { CollectionFormService, PublicFormDetails } from '../../services/collection-form.service';
import { apiErrorCode, apiErrorMessage } from '../../shared/api-error-message';
import { CaptchaComponent } from '../../components/captcha/captcha.component';
import {
  COMPANY_CHARS, COMPANY_MAX_LENGTH, FIRST_GRADUATION_YEAR, UNIVERSITY_CHARS, UNIVERSITY_MAX_LENGTH,
  graduationYearValidator, lastGraduationYear, nameValidator, normalizeEmail, normalizeName,
  normalizePhone, textValidator
} from './field-normalizers';

const CLOSED_REASONS: Record<string, string> = {
  closed: 'This form is no longer accepting applications.',
  expired: 'This form has expired.',
  full: 'This form has reached its maximum number of submissions.'
};

@Component({
  standalone: true,
  selector: 'app-public-apply',
  templateUrl: './public-apply.component.html',
  styleUrls: ['./public-apply.component.css'],
  imports: [CommonModule, ReactiveFormsModule, RouterModule, RouterLink, CaptchaComponent]
})
export class PublicApplyComponent implements OnInit {
  formId = '';
  captchaToken = '';
  @ViewChild(CaptchaComponent) captchaComponent?: CaptchaComponent;
  formDetails: PublicFormDetails | null = null;
  applyForm!: FormGroup;
  
  isLoading = false;
  isSubmitting = false;
  submitSuccess = false;
  errorMessage = '';
  
  formLoadTimestamp = 0;
  selectedFile: File | null = null;
  fileError = '';

  readonly ctcChoices = ['Fresher', '0 - 2 LPA', '2 - 5 LPA', '5 - 8 LPA', '8 - 12 LPA', '12+ LPA'];
  readonly universityMax = UNIVERSITY_MAX_LENGTH;
  readonly companyMax = COMPANY_MAX_LENGTH;
  readonly firstYear = FIRST_GRADUATION_YEAR;
  readonly lastYear = lastGraduationYear();

  private submittedSuccessfully = false;

  // Keep in sync with TIME_GATE_SECONDS in django adb_recruiter_candidate_form/bot_protection.py
  private readonly minSeconds = 8;
  // Timers can fire early relative to Date.now() (rounded/clamped clocks), so pad the wait and re-check before sending.
  private readonly gateMarginMs = 250;
  private readonly gateRecheckMs = 100;

  constructor(
    private host: ElementRef<HTMLElement>,
    private fb: FormBuilder,
    private route: ActivatedRoute,
    private formService: CollectionFormService
  ) {}

  ngOnInit(): void {
    this.formId = this.route.snapshot.paramMap.get('formId') || '';
    this.formLoadTimestamp = Date.now();
    this.initForm();
    this.loadFormDetails();
  }

  initForm(): void {
    // The server applies the same rules
    this.applyForm = this.fb.group({
      name: ['', [
        Validators.required,
        nameValidator // enforces the length limit on the normalized value
      ]],
      email: ['', [Validators.required, Validators.pattern(/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/)]],
      phone_number: ['', [
        Validators.required, 
        Validators.pattern(/^[6-9]\d{9}$/)
      ]],
      gender: [''],
      hp_ref_code: [''] // Honeypot field (hidden from view; non-semantic name to resist autofill)
    });
  }

  /**
   * Normalizes an autofilled/pasted value. Reads the DOM value (the control may not have it yet) and writes
   * back with emitEvent:false so valueChanges listeners and the user's typing are not disturbed.
   * Name is only normalized on change/blur, since trimming on every keystroke would swallow typed spaces.
   */
  normalizeField(controlName: 'name' | 'email' | 'phone_number', event: Event): void {
    const control = this.applyForm.get(controlName);
    const target = event.target as HTMLInputElement | null;
    if (!control || !target) {
      return;
    }
    const normalize = { name: normalizeName, email: normalizeEmail, phone_number: normalizePhone }[controlName];
    const normalized = normalize(target.value ?? '');
    if (normalized !== target.value || normalized !== control.value) {
      control.setValue(normalized, { emitEvent: false });
    }
  }

  loadFormDetails(): void {
    if (!this.formId) {
      this.errorMessage = 'Form link is invalid or incomplete.';
      return;
    }

    this.isLoading = true;
    this.formService.getPublicFormDetails(this.formId).subscribe({
      next: (details) => {
        this.isLoading = false;
        if (details.state && details.state !== 'open') {
          this.errorMessage = CLOSED_REASONS[details.state];
          return;
        }
        this.formDetails = details;
        
        // Add template-specific fields dynamically
        if (details.template_type === 'campus') {
          this.applyForm.addControl('latest_university', this.fb.control('', [
            Validators.required,
            textValidator(UNIVERSITY_CHARS, UNIVERSITY_MAX_LENGTH)
          ]));
          this.applyForm.addControl('year_of_graduation', this.fb.control('', [
            Validators.required,
            graduationYearValidator
          ]));
        } else if (details.template_type === 'experienced') {
          this.applyForm.addControl('latest_company', this.fb.control('', [
            Validators.required,
            textValidator(COMPANY_CHARS, COMPANY_MAX_LENGTH)
          ]));
          this.applyForm.addControl('current_ctc', this.fb.control('', [
            Validators.required
          ]));
          this.applyForm.addControl('notice_period', this.fb.control('', [
            Validators.required, 
            Validators.maxLength(50)
          ]));
        }
        
        // The new backend sends the policy link fields (possibly empty) and refuses a submit without both ticks
        if ('privacy_policy_url' in details) {
          this.applyForm.addControl('age_confirmed', this.fb.control(false, Validators.requiredTrue));
          this.applyForm.addControl('terms_accepted', this.fb.control(false, Validators.requiredTrue));
        }

        // If resume is required, make file validation mandatory
        if (details.require_resume) {
          this.fileError = 'Resume is required.';
        }
      },
      error: (err) => {
        console.error('Failed to load form details', err);
        this.errorMessage = err.status === 0
          ? 'We could not reach the server. Check your internet connection and reload the page.'
          : apiErrorMessage(err, err.status === 404
            ? 'Form not found or no longer active.'
            : 'The form could not be loaded. Please reload the page in a moment.');
        this.isLoading = false;
      }
    });
  }

  onFileSelected(event: any): void {
    const file = event.target.files[0];
    this.selectedFile = null;
    this.fileError = '';

    if (!file) {
      if (this.formDetails?.require_resume) {
        this.fileError = 'Resume is required.';
      }
      return;
    }

    // 1. Extension check
    const ext = file.name.substring(file.name.lastIndexOf('.')).toLowerCase();
    const allowed = ['.pdf', '.docx', '.doc'];
    if (!allowed.includes(ext)) {
      this.fileError = 'Only PDF, DOCX, and DOC files are allowed.';
      return;
    }

    // 2. Size check: 2 MB is the most the backend takes
    if (file.size > 2 * 1024 * 1024) {
      this.fileError = 'File size exceeds the 2MB limit.';
      return;
    }

    // 3. Client-side Magic Byte validation
    const reader = new FileReader();
    reader.onload = (e: any) => {
      const arr = new Uint8Array(e.target.result);
      let header = '';
      for (let i = 0; i < Math.min(arr.length, 8); i++) {
        header += arr[i].toString(16).padStart(2, '0');
      }
      header = header.toUpperCase();

      let isValid = false;
      if (ext === '.pdf' && header.startsWith('25504446')) {
        isValid = true; // %PDF
      } else if (ext === '.docx' && header.startsWith('504B0304')) {
        isValid = true; // PK..
      } else if (ext === '.doc' && header.startsWith('D0CF11E0A1B11AE1')) {
        isValid = true; // OLE2 doc
      }

      if (!isValid) {
        this.fileError = 'File integrity check failed. The file structure does not match the extension.';
      } else {
        this.selectedFile = file;
        this.fileError = '';
      }
    };
    // Read first 8 bytes
    reader.readAsArrayBuffer(file.slice(0, 8));
  }

  // Gather signals to form browser fingerprint
  generateBrowserToken(): string {
    try {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillText('flashyre', 10, 10);
      }
      const canvasHash = canvas.toDataURL().slice(-20);
      const signals = [
        navigator.language,
        window.screen.width + 'x' + window.screen.height,
        Intl.DateTimeFormat().resolvedOptions().timeZone,
        canvasHash,
        (navigator as any).hardwareConcurrency?.toString() || '0',
        (navigator as any).maxTouchPoints?.toString() || '0',
        Date.now().toString()
      ].join('|');
      return btoa(signals);
    } catch (e) {
      return btoa('fallback|' + Date.now().toString());
    }
  }

  onSubmit(): void {
    if (this.submittedSuccessfully || this.isSubmitting) {
      return;
    }

    const resumeMissing = !!this.formDetails?.require_resume && !this.selectedFile;
    if (resumeMissing && !this.fileError) {
      this.fileError = 'Resume is required.';
    }

    if (this.applyForm.invalid || resumeMissing || this.fileError) {
      this.applyForm.markAllAsTouched();
      this.errorMessage = 'Please fix the highlighted fields.';
      this.focusFirstInvalid();
      return;
    }

    if (!this.formDetails) return;

    if (!this.captchaToken) {
      this.errorMessage = 'Please complete the security check.';
      return;
    }

    this.isSubmitting = true;
    this.errorMessage = '';

    // The server rejects submissions faster than minSeconds after page load; wait out the remainder.
    const elapsed = (Date.now() - this.formLoadTimestamp) / 1000;
    const waitMs = Math.max(0, Math.ceil((this.minSeconds - elapsed) * 1000) + this.gateMarginMs);
    if (waitMs > 0) {
      setTimeout(() => this.sendSubmission(), waitMs);
    } else {
      this.sendSubmission();
    }
  }

  /** Scrolls to and focuses the first invalid control in DOM order, or the resume input if only the file is bad. */
  private focusFirstInvalid(): void {
    const root = this.host.nativeElement;
    let target: HTMLElement | null = null;
    const controls = Array.from(root.querySelectorAll<HTMLElement>('[formcontrolname]'));
    for (const el of controls) {
      const control = this.applyForm.get(el.getAttribute('formcontrolname') || '');
      if (control && control.invalid) {
        target = el;
        break;
      }
    }
    if (!target && this.fileError) {
      target = root.querySelector<HTMLElement>('#resume');
    }
    if (target) {
      const scrollTarget = target.closest('.upload-dropzone') || target;
      scrollTarget.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target.focus({ preventScroll: true });
    }
  }

  private sendSubmission(): void {
    if (!this.formDetails) {
      this.isSubmitting = false;
      return;
    }

    // Computed after any wait so the server sees the real time on page (>= minSeconds)
    const timeSpent = (Date.now() - this.formLoadTimestamp) / 1000;
    if (timeSpent < this.minSeconds) {
      // Timer fired early; isSubmitting stays true so no second request can start.
      setTimeout(() => this.sendSubmission(), this.gateRecheckMs);
      return;
    }
    const browserToken = this.generateBrowserToken();

    const formData = new FormData();
    formData.append('name', normalizeName(this.applyForm.value.name));
    formData.append('email', normalizeEmail(this.applyForm.value.email));
    formData.append('phone_number', normalizePhone(this.applyForm.value.phone_number));
    if (this.applyForm.value.gender) formData.append('gender', this.applyForm.value.gender);
    formData.append('hp_ref_code', this.applyForm.value.hp_ref_code); // honeypot
    
    // Append optional fields if they exist
    if (this.applyForm.value.latest_university) formData.append('latest_university', this.applyForm.value.latest_university);
    if (this.applyForm.value.year_of_graduation) formData.append('year_of_graduation', this.applyForm.value.year_of_graduation);
    if (this.applyForm.value.latest_company) formData.append('latest_company', this.applyForm.value.latest_company);
    if (this.applyForm.value.current_ctc) formData.append('current_ctc', this.applyForm.value.current_ctc);
    if (this.applyForm.value.notice_period) formData.append('notice_period', this.applyForm.value.notice_period);
    
    formData.append('_ts', this.formLoadTimestamp.toString());
    formData.append('_duration', timeSpent.toString());
    formData.append('_browser_token', browserToken);
    formData.append('_form_token', this.formDetails.form_token);
    formData.append('captcha_answer', this.captchaToken);

    if (this.selectedFile) {
      formData.append('resume', this.selectedFile);
    }
    for (const name of ['age_confirmed', 'terms_accepted']) {
      if (this.applyForm.contains(name)) formData.append(name, String(this.applyForm.value[name]));
    }

    this.formService.submitPublicForm(this.formId, formData).subscribe({
      next: () => {
        this.isSubmitting = false;
        this.submittedSuccessfully = true;
        this.submitSuccess = true;
      },
      error: (err) => {
        console.error('Submission failed', err);
        if (err.status === 429) {
          const retryAfter = err.headers?.get('Retry-After') || err.headers?.get('X-Retry-After');
          const waitMinutes = retryAfter ? Math.ceil(parseInt(retryAfter, 10) / 60) : 5;
          // the new backend's message names the wait; an old one does not
          this.errorMessage = (apiErrorCode(err) === 'THROTTLED' ? apiErrorMessage(err, '') : '')
            || (typeof err.error?.error === 'string' && err.error.error)
            || `You've submitted too many applications. Please try again in ${waitMinutes} minute(s).`;
        } else {
          const fieldText = apiErrorCode(err) === 'VALIDATION_ERROR' ? this.serverErrorText(err.error.error.details) : '';
          this.errorMessage = fieldText
            || apiErrorMessage(err, '')
            || this.serverErrorText(err.error?.error)
            || 'Failed to submit application. Please refresh the page and try again.';
        }
        this.isSubmitting = false;
        this.captchaComponent?.loadNewCaptcha(); // a Turnstile token works once
        this.refreshFormToken();
      }
    });
  }

  invalid(name: string): boolean {
    const control = this.applyForm.get(name);
    return !!control && control.invalid && control.touched;
  }

  onCaptchaData(data: { captchaId: string; captchaAnswer: string }): void {
    this.captchaToken = data.captchaAnswer;
    if (this.captchaToken && this.errorMessage === 'Please complete the security check.') this.errorMessage = '';
  }

  /** A token can be used once, so a failed submit needs a new one. Typed values stay. */
  private refreshFormToken(): void {
    this.formService.getPublicFormDetails(this.formId).subscribe({
      next: details => {
        if (this.formDetails && details.form_token) {
          this.formDetails = { ...this.formDetails, form_token: details.form_token };
          this.formLoadTimestamp = Date.now();
        }
      },
      error: err => console.error('Could not refresh the form token', err)
    });
  }

  /** Server errors are a string or a DRF-style {field: [messages]} object; returns '' when nothing usable. */
  private serverErrorText(error: unknown): string {
    if (typeof error === 'string') {
      return error;
    }
    if (error && typeof error === 'object') {
      for (const value of Object.values(error as Record<string, unknown>)) {
        const first = Array.isArray(value) ? value[0] : value;
        if (typeof first === 'string' && first) {
          return first;
        }
      }
    }
    return '';
  }

  get whatsappLink(): string {
    if (!this.formDetails?.created_by_phone) return '';
    const cleanPhone = this.formDetails.created_by_phone.replace(/\D/g, '');
    const phoneWithCountry = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
    const message = `Hi with ${this.formDetails.title || 'Job Application'}`;
    return `https://wa.me/${phoneWithCountry}?text=${encodeURIComponent(message)}`;
  }
}
