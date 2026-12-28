import { Component, HostListener, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule, AbstractControl, ValidationErrors } from '@angular/forms';
import { Router } from '@angular/router';
import { CollectionFormService, CollectionForm } from '../../services/collection-form.service';
import { AdbRequirementService } from '../../services/adb-requirement.service';
import { apiErrorCode, apiErrorMessage } from '../../shared/api-error-message';
import { RecruiterSidebarComponent } from '../../components/recruiter-sidebar/recruiter-sidebar.component';
import { NotificationBellComponent } from '../../components/notification-bell/notification-bell.component';

export function futureDateValidator(control: AbstractControl): ValidationErrors | null {
  if (!control.value) {
    return null;
  }
  const selectedDate = new Date(control.value);
  if (isNaN(selectedDate.getTime())) {
    return { invalidDate: true };
  }
  const now = new Date();
  if (selectedDate.getTime() <= now.getTime()) {
    return { pastDate: true };
  }
  return null;
}

@Component({
  standalone: true,
  selector: 'app-collection-forms',
  templateUrl: './collection-forms.component.html',
  styleUrls: ['./collection-forms.component.css'],
  imports: [CommonModule, ReactiveFormsModule, RecruiterSidebarComponent, NotificationBellComponent]
})
export class CollectionFormsComponent implements OnInit, OnDestroy {
  forms: CollectionForm[] = [];
  filteredForms: CollectionForm[] = [];
  jobRequirements: any[] = [];
  isLoading = false;
  isSubmitting = false;
  isDeleting = false;
  togglingFormId: string | null = null;
  submitCooldown = false;
  hasAttemptedSubmit = false;
  
  // What failed, shown where the recruiter is looking
  loadError = '';
  createError = '';
  deleteError = '';
  actionError = '';

  searchQuery = '';
  currentFilter = 'all';
  
  // Modal states
  showCreateModal = false;
  showQRModal = false;
  showDeleteModal = false;
  selectedFormForQR: CollectionForm | null = null;
  formToDelete: CollectionForm | null = null;
  
  qrCodeUrl = '';
  formUrl = '';
  
  createFormGroup!: FormGroup;
  copiedFormId: string | null = null;
  
  // Preview modal states
  showPreviewModal = false;
  previewTemplateName = '';
  previewFields: { name: string, optional?: boolean }[] = [];
  
  private timeUpdateInterval: any;

  constructor(
    private fb: FormBuilder,
    private collectionFormService: CollectionFormService,
    private adbRequirementService: AdbRequirementService,
    private router: Router
  ) {}

  ngOnInit(): void {
    this.initForm();
    this.loadForms();
    this.loadJobRequirements();
    
    // Update countdowns every minute
    this.timeUpdateInterval = setInterval(() => {
      // Trigger change detection for pure pipes or function calls in template
    }, 60000);
  }
  
  ngOnDestroy(): void {
    if (this.timeUpdateInterval) {
      clearInterval(this.timeUpdateInterval);
    }
  }

  initForm(): void {
    this.createFormGroup = this.fb.group({
      title: ['', [
        Validators.required,
        Validators.maxLength(100),
        Validators.pattern(/\S/) // any characters, not only spaces
      ]],
      job_post: [null],
      company_name: ['', [Validators.maxLength(100)]],
      require_resume: [true],
      template_type: ['standard', [Validators.required]],
      expires_at: ['', [futureDateValidator]],
      max_submissions: ['', [Validators.min(1), Validators.max(100000), Validators.pattern(/^[0-9]+$/)]]
    });
  }

  isFieldInvalid(fieldName: string): boolean {
    const control = this.createFormGroup.get(fieldName);
    if (!control) return false;
    return control.invalid && (control.touched || control.dirty || this.hasAttemptedSubmit);
  }

  getFieldError(fieldName: string): string | null {
    const control = this.createFormGroup.get(fieldName);
    if (!control || !control.errors) return null;

    if (control.errors['required']) {
      switch (fieldName) {
        case 'title': return 'Form title is required.';
        case 'template_type': return 'Please select a template.';
        default: return 'This field is required.';
      }
    }

    if (control.errors['maxlength']) {
      const requiredLength = control.errors['maxlength'].requiredLength;
      switch (fieldName) {
        case 'title': return `Form title cannot exceed ${requiredLength} characters.`;
        case 'company_name': return `Company name cannot exceed ${requiredLength} characters.`;
        default: return `Maximum length is ${requiredLength} characters.`;
      }
    }

    if (control.errors['pattern']) {
      switch (fieldName) {
        case 'title': return 'Form title is required.';
        case 'max_submissions': return 'Maximum submissions must be a whole positive number.';
        default: return 'Invalid format.';
      }
    }

    if (control.errors['min']) {
      return 'Maximum submissions must be at least 1.';
    }

    if (control.errors['max']) {
      return 'Maximum submissions can be at most 100,000.';
    }

    if (control.errors['pastDate']) {
      return 'Expiration date must be set to a future date and time.';
    }

    if (control.errors['invalidDate']) {
      return 'Please enter a valid date and time.';
    }

    return 'Invalid value.';
  }

  loadForms(): void {
    this.isLoading = true;
    this.loadError = '';
    this.collectionFormService.getForms().subscribe({
      next: (data) => {
        this.forms = data;
        this.filterForms();
        this.isLoading = false;
      },
      error: (err) => {
        console.error('Failed to load collection forms', err);
        this.loadError = 'We could not load your forms. Check your connection and try again.';
        this.isLoading = false;
      }
    });
  }

  loadJobRequirements(): void {
    this.adbRequirementService.getRequirementPicker().subscribe({
      next: (data: any) => {
        this.jobRequirements = Array.isArray(data) ? data : (data.results || []);
      },
      error: (err) => {
        console.error('Failed to load job requirements', err);
      }
    });
  }

  onSearchChange(event: any): void {
    this.searchQuery = event.target.value.toLowerCase();
    this.filterForms();
  }
  
  setFilter(filter: string): void {
    this.currentFilter = filter;
    this.filterForms();
  }

  filterForms(): void {
    this.filteredForms = this.forms.filter(f => {
      const status = this.getFormStatus(f);
      const matchFilter = this.currentFilter === 'all' || status === this.currentFilter;
      const matchSearch = !this.searchQuery || 
        f.title.toLowerCase().includes(this.searchQuery) ||
        (f.company_name && f.company_name.toLowerCase().includes(this.searchQuery));
      return matchFilter && matchSearch;
    });
  }

  get activeFormsCount(): number {
    return this.forms.filter(f => f.effective_active).length;
  }
  
  get totalSubmissionsCount(): number {
    return this.forms.reduce((acc, f) => acc + (f.submission_count || 0), 0);
  }

  openCreateModal(): void {
    this.hasAttemptedSubmit = false;
    this.createFormGroup.reset({
      require_resume: true,
      template_type: 'standard'
    });
    this.createError = '';
    this.showCreateModal = true;
  }

  closeCreateModal(): void {
    this.hasAttemptedSubmit = false;
    this.showCreateModal = false;
  }

  onSubmit(): void {
    if (this.createFormGroup.invalid) {
      this.hasAttemptedSubmit = true;
      this.createFormGroup.markAllAsTouched();
      return;
    }
    if (this.isSubmitting || this.submitCooldown) {
      return;
    }
    const val = this.createFormGroup.value;
    const payload: CollectionForm = {
      title: (val.title || '').trim(), // shown as text everywhere, so kept as typed
      job_post: val.job_post ? Number(val.job_post) : null,
      company_name: val.company_name?.trim() || null,
      require_resume: !!val.require_resume,
      template_type: val.template_type,
      is_active: true,
      expires_at: val.expires_at ? new Date(val.expires_at).toISOString() : null,
      max_submissions: val.max_submissions ? Number(val.max_submissions) : null
    };

    this.isSubmitting = true;
    this.createError = '';
    this.collectionFormService.createForm(payload).subscribe({
      next: () => {
        this.isSubmitting = false;
        this.closeCreateModal();
        this.loadForms();
        this.submitCooldown = true;
        setTimeout(() => {
          this.submitCooldown = false;
        }, 3000);
      },
      error: (err) => {
        console.error('Failed to create form', err);
        this.createError = apiErrorMessage(err, 'The form was not created. Please try again.');
        this.isSubmitting = false;
      }
    });
  }

  toggleActive(form: CollectionForm, event?: Event): void {
    if (!form.unique_id || this.togglingFormId) return;
    const box = event?.target as HTMLInputElement | undefined;
    this.actionError = '';
    this.togglingFormId = form.unique_id;
    const newStatus = !form.is_active;
    this.collectionFormService.updateForm(form.unique_id, { is_active: newStatus }).subscribe({
      next: (updated) => {
        const index = this.forms.findIndex(f => f.unique_id === updated.unique_id);
        if (index !== -1) {
          this.forms[index] = updated;
          this.filterForms();
        }
        this.togglingFormId = null;
      },
      error: (err) => {
        console.error('Failed to toggle active status', err);
        if (box) box.checked = form.is_active; // the switch must match the badge
        this.actionError = apiErrorMessage(err, `"${form.title}" was not changed. Please try again.`);
        this.togglingFormId = null;
      }
    });
  }

  openDeleteModal(form: CollectionForm): void {
    this.formToDelete = form;
    this.deleteError = '';
    this.showDeleteModal = true;
  }
  
  closeDeleteModal(): void {
    this.formToDelete = null;
    this.showDeleteModal = false;
  }

  confirmDelete(): void {
    if (!this.formToDelete || !this.formToDelete.unique_id || this.isDeleting) return;
    this.isDeleting = true;
    this.deleteError = '';
    this.collectionFormService.deleteForm(this.formToDelete.unique_id).subscribe({
      next: () => {
        this.isDeleting = false;
        this.closeDeleteModal();
        this.loadForms();
      },
      error: (err) => {
        console.error('Failed to delete form', err);
        this.isDeleting = false;
        this.deleteError = apiErrorCode(err) === 'FORM_HAS_SUBMISSIONS'
          ? 'This form has applications, so it cannot be deleted. Pause it instead.'
          : apiErrorMessage(err, 'The form was not deleted. Please try again.');
      }
    });
  }

  getFormUrl(form: CollectionForm): string {
    // Short readable link (flashyre.com/f/<slug>): Firebase Hosting sends it to the backend, which
    // shows a form-specific preview card in WhatsApp, Instagram etc. and sends candidates to the form.
    if (form.slug) {
      return `${window.location.origin}/f/${form.slug}`;
    }
    return `${window.location.origin}/apply/${form.unique_id}`;
  }

  copyLink(form: CollectionForm): void {
    if (!form.unique_id) return;
    const url = this.getFormUrl(form);
    navigator.clipboard.writeText(url).then(() => {
      this.copiedFormId = form.unique_id || null;
      setTimeout(() => {
        if (this.copiedFormId === form.unique_id) {
          this.copiedFormId = null;
        }
      }, 2000);
    });
  }

  openQRModal(form: CollectionForm): void {
    this.selectedFormForQR = form;
    this.formUrl = this.getFormUrl(form);
    this.qrCodeUrl = `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(this.formUrl)}&color=0f172a`;
    this.showQRModal = true;
  }

  closeQRModal(): void {
    this.showQRModal = false;
    this.selectedFormForQR = null;
    this.qrCodeUrl = '';
    this.formUrl = '';
  }

  previewTemplate(type: string): void {
    if (type === 'standard') {
      this.previewTemplateName = 'Standard';
      this.previewFields = [
        { name: 'Full Name' },
        { name: 'Email Address' },
        { name: 'Phone Number' },
        { name: 'Gender' },
        { name: 'Resume Upload', optional: true }
      ];
    } else if (type === 'campus') {
      this.previewTemplateName = 'Campus';
      this.previewFields = [
        { name: 'Full Name' },
        { name: 'Email Address' },
        { name: 'Phone Number' },
        { name: 'Gender' },
        { name: 'Latest University' },
        { name: 'Year of Graduation' },
        { name: 'Resume Upload', optional: true }
      ];
    } else if (type === 'experienced') {
      this.previewTemplateName = 'Experienced';
      this.previewFields = [
        { name: 'Full Name' },
        { name: 'Email Address' },
        { name: 'Phone Number' },
        { name: 'Gender' },
        { name: 'Latest Company' },
        { name: 'Current CTC' },
        { name: 'Notice Period' },
        { name: 'Resume Upload', optional: true }
      ];
    } else if (type === 'walkin') {
      this.previewTemplateName = 'Walk-in';
      this.previewFields = [
        { name: 'Full Name' },
        { name: 'Email Address' },
        { name: 'Phone Number' },
        { name: 'Gender' },
        { name: 'Resume Upload', optional: true }
      ];
    }
    this.showPreviewModal = true;
  }

  closePreviewModal(): void {
    this.showPreviewModal = false;
  }

  /** The image is on another domain, where a plain download link only opens it. */
  async downloadQR(): Promise<void> {
    const form = this.selectedFormForQR;
    const url = this.qrCodeUrl;
    if (!url || !form) return;
    this.actionError = '';
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`QR image ${response.status}`);
      const local = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = local;
      link.download = `${form.title.replace(/[\\/:*?"<>|\s]+/g, '_')}_QR.png`;
      link.click();
      URL.revokeObjectURL(local);
    } catch (err) {
      console.error('Failed to download the QR code', err);
      window.open(url, '_blank', 'noopener'); // still lets the recruiter save it by hand
    }
  }

  @HostListener('document:keydown.escape')
  closeTopModal(): void {
    if (this.showPreviewModal) this.closePreviewModal();
    else if (this.showDeleteModal) this.closeDeleteModal();
    else if (this.showQRModal) this.closeQRModal();
    else if (this.showCreateModal) this.closeCreateModal();
  }

  viewCandidates(form: CollectionForm): void {
    if (!form.unique_id) return;
    this.router.navigate(['/recruiter-workflow-candidate'], {
      queryParams: { form_id: form.unique_id }
    });
  }
  
  getFormStatus(form: CollectionForm): string {
    if (!form.is_active) return 'inactive';
    if (form.is_expired) return 'expired';
    if (form.is_submission_limit_reached) return 'limit-reached';
    return 'active';
  }
  
  getTimeRemaining(expiresAt: string | null | undefined): string {
    if (!expiresAt) return 'No expiry';
    
    const now = new Date();
    const expiryDate = new Date(expiresAt);
    const diff = expiryDate.getTime() - now.getTime();
    
    if (diff <= 0) return 'Expired';
    
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    
    if (days > 0) return `Expires in ${days}d ${hours}h`;
    if (hours > 0) return `Expires in ${hours}h ${mins}m`;
    return `Expires in ${mins}m`;
  }
}
