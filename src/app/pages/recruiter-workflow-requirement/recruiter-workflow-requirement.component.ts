import { Component, OnInit, NgZone, OnDestroy, HostListener } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterModule } from '@angular/router';
import { Title, Meta } from '@angular/platform-browser';
import { FormsModule, FormBuilder, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { AdbRequirementService } from '../../services/adb-requirement.service';
import { HttpClientModule } from '@angular/common/http';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import { forkJoin, Subject, Subscription, timer, of, Observable } from 'rxjs'; // ADDED timer
import { AlertMessageComponent } from '../../components/alert-message/alert-message.component';
import { debounceTime, distinctUntilChanged, switchMap, tap, finalize, takeWhile, map, catchError } from 'rxjs/operators';
import { LocationAutocompleteService, PlaceSuggestion } from '../../services/location-autocomplete.service';
import { SuperAdminService } from '../../services/super-admin.service';

import { RecruiterSidebarComponent } from '../../components/recruiter-sidebar/recruiter-sidebar.component';
import { NotificationBellComponent } from '../../components/notification-bell/notification-bell.component';
// ❌ POLLING SERVICE REMOVED TO FIX NULLINJECTORERROR

@Component({
  standalone: true,
  selector: 'recruiter-workflow-requirement',
  templateUrl: 'recruiter-workflow-requirement.component.html',
  styleUrls: ['recruiter-workflow-requirement.component.css'],
  imports: [
    CommonModule,
    RouterModule,
    RecruiterSidebarComponent,
    FormsModule,
    AlertMessageComponent,
    ReactiveFormsModule,
    NotificationBellComponent
  ]
})
export class RecruiterWorkflowRequirement implements OnInit, OnDestroy {

  // Add these properties to track current user context
  userType: string = '';
  currentUserId: string | null = null;

  statusOptions = [
    { label: 'Active', color: '#28a745' },  // Green
    { label: 'On-hold', color: '#ffc107' }, // Yellow
    { label: 'Closed', color: '#dc3545' }   // Red
  ];
  bulkStatusSelected: string = '';
  activeTab: string = '';            // '' = all, else Active / On-hold / Closed / Deleted
  private searchInput$ = new Subject<string>();
  isSuperUser: boolean = false;
  clientName: string = '';
  subClientName: string = '';
  jobRole: string = '';
  interviewLocation: string = '';
  interviewDate: string = '';

  // 🟢 NEW: Skills Array for Chips Input
  skills: string[] = [];
  // Mandatory Skills dropdown (master skill list)
  skillTerm = '';
  skillResults: { id: number; name: string; category: string | null }[] = [];
  skillDidYouMean: { id: number; name: string }[] = [];
  skillCanAdd = false;
  showSkillDropdown = false;
  activeSkillIndex = -1;
  private skillInput$ = new Subject<string>();

  // 🟢 NEW: Location Array for Chips Input (objects with name, lat, lng)
  locations: any[] = [];

  // --- 1. NEW PROPERTY TO FIX ERROR ---
  isParsing: boolean = false;

  // 🟢 NEW: Page Loading State
  isLoading: boolean = true; // Start as true to show spinner immediately on load

  // 🟢 NEW PROPERTY for file validation state
  isFileMissing: boolean = false;

  // --- NEW PROPERTIES FOR ADDITIONAL DETAILS LOCATION ---
  private additionalLocationInput$ = new Subject<string>(); // Stream for dynamic rows
  additionalLocationSuggestions: PlaceSuggestion[] = []; // Suggestions list
  activeDetailIndex: number | null = null; // Tracks which row is currently typing

  clientList: any[] = []; // Stores the API response
  availableSubClients: string[] = []; // Sub-clients for the selected client
  public formErrors: { [key: string]: string } = {};

  // NEW PROPERTIES FOR LOCATION SEARCH
  locationSuggestions: any[] = [];
  showLocationSuggestions: boolean = false;
  searchTimeout: any;

  // 1. Add property for the new dropdown
  createAssessment: string = 'No';
  assessmentOptions: string[] = ['Yes', 'No'];
  isAssessmentDropdownOpen: boolean = false; // For custom dropdown logic

  // --- NEW PROPERTIES FOR DETAIL MODAL ---
  showDetailsModal = false;
  selectedReqDetails: any | null = null;

  // --- Places: the same shared service the recruiter candidate page uses ---

  // Streams for Debouncing Input
  private interviewLocationInput$ = new Subject<string>();
  private locationChipInput$ = new Subject<string>();

  // Suggestions State
  interviewLocationSuggestions: PlaceSuggestion[] = [];
  showInterviewLocationSuggestions = false;

  locationChipSuggestions: PlaceSuggestion[] = [];
  showLocationChipSuggestions = false;

  // NEW: Dropdown Positioning Properties
  dropdownTop: number = 0;
  dropdownLeft: number = 0;
  dropdownWidth: number = 0;

  // Selected Data Array (for Pills)
  interviewLocationsList: { address: string; placeId: string | null; lat: number | null; lng: number | null }[] = [];

  private subscriptions = new Subscription();
  private pollSubscription?: Subscription; // ADDED FOR NATIVE RXJS POLLING

  // 2. View Switching & Data List
  isFormVisible: boolean = false;
  showListing: boolean = true; // Controls Form vs Listing view
  requirementsList: any[] = [];
  isEditMode: boolean = false;
  currentRequirementId: number | null = null;
  isAllSelected: boolean = false;
  showAlert: boolean = false;
  alertMessage: string = '';
  alertButtons: string[] = [];
  pendingAction: string = '';
  pendingDeleteIndex: number | null = null;
  filterForm!: FormGroup;
  isFilterPanelVisible: boolean = false;
  currentSort: string = 'none';
  searchQuery: string = '';
  selectedFile: File | null = null;
  fileUploadError: string | null = null;
  existingFileUrl: string | null = null;  // the saved file's name
  originalInterviewDate = '';
  isLocationMissing = false;

  // Master list to keep original data safe while filtering
  masterRequirements: any[] = [];

  // --- MULTI-SELECT USER ASSIGNMENT PROPERTIES ---
  availableUsers: any[] = [];     // Full list from API
  filteredUsers: any[] = [];      // List shown in dropdown
  selectedAssignees: any[] = [];  // Users selected in the form
  userSearchText: string = '';    // Input text
  isUserDropdownOpen: boolean = false;

  additionalDetailsErrors: any[] = [];

  isClientNameInvalid: boolean = false;
  isJobRoleInvalid: boolean = false;
  isJobRoleNumericOnly: boolean = false;
  isInterviewLocationInvalid: boolean = false;

  isTotalExpInvalid: boolean = false;
  isRelevantExpInvalid: boolean = false;
  isSalaryInvalid: boolean = false;
  isInterviewDateInvalid: boolean = false;
  isNoticePeriodInvalid: boolean = false;
  isGenderInvalid: boolean = false;

  statisticsData: any = null;

  // --- Pagination Properties ---
  currentPage: number = 1;
  isSaving = false;           // a save is on its way: a second click must not send another
  loadError: string | null = null;
  failedPage = 1;             // the page to ask for again
  private listRequest?: Subscription;  // only the latest list request may fill the table
  totalCount: number = 0;
  totalPages: number = 1;
  nextPageUrl: string | null = null;
  prevPageUrl: string | null = null;

  // --- Structured Location Fields (from Google Places) ---

  // STEP 1: REPLACE your existing parseErrorResponse function with this new, smarter version.
  /**
   * Parses the error response from the Django backend into a user-friendly,
   * readable string, translating technical field names into clean labels.
   * @param err The error object from the HttpClient request.
   * @returns A formatted string listing all validation errors.
   */
  private parseErrorResponse(err: any): string {
    // The server answers { error: { code, message, details } }; details is { field: [messages] }.
    if (err?.status === 0) {
      return 'We could not reach the server. Please check your internet connection and try again.';
    }
    if (err?.status === 401) {
      return 'Your session has ended. Please sign in again.';
    }
    if (err?.status === 403) {
      return this.plainMessage(err.error?.error?.message) ||
        'You do not have permission to do this.';
    }
    if (err?.status >= 500) {
      return 'Something went wrong on our side. Please try again in a moment.';
    }

    const body = err?.error?.error || err?.error;
    if (!body || typeof body !== 'object') {
      return 'Something went wrong. Please try again.';
    }

    const labels: { [key: string]: string } = {
      client_name: 'Client Name',
      sub_client_name: 'Sub Client',
      job_role: 'Job Role',
      job_description: 'Job Description',
      total_experience_min: 'Total Experience (Min)',
      total_experience_max: 'Total Experience (Max)',
      relevant_experience_min: 'Relevant Experience (Min)',
      relevant_experience_max: 'Relevant Experience (Max)',
      salary_min: 'Salary (Min)',
      salary_max: 'Salary (Max)',
      interview_location: 'Interview Location',
      interview_locations: 'Interview Location',
      interview_date: 'Interview Date',
      notice_period: 'Notice Period',
      gender: 'Gender',
      file_attachment: 'File Upload',
      assigned_users: 'Assigned To',
      location: 'Location',
      location_details: 'Additional Details',
      skills: 'Mandatory Skills',
      status: 'Status'
    };

    const lines: string[] = [];
    const details = body.details && typeof body.details === 'object' ? body.details : body;
    for (const key of Object.keys(details)) {
      if (['code', 'message', 'request_id', 'allowed', 'missing'].includes(key)) { continue; }
      const raw = Array.isArray(details[key]) ? details[key].join(' ') : details[key];
      if (typeof raw !== 'string' || !raw.trim()) { continue; }
      const label = labels[key] || key.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
      lines.push(this.plainMessage(raw, label));
    }
    const missing: string[] = Array.isArray(details.missing) ? details.missing : [];
    if (missing.length > 0) {
      const names: { [key: string]: string } = {
        description: 'job description', skills: 'a mandatory skill', locations: 'a location'
      };
      lines.push('This requirement cannot be active yet. It needs ' +
        missing.map(m => names[m] || m).join(' and ') + '.');
    }
    if (lines.length === 0 && body.message) {
      lines.push(this.plainMessage(body.message));
    }
    const unique = Array.from(new Set(lines.filter(Boolean)));
    if (unique.length === 0) { return 'Something went wrong. Please check your inputs and try again.'; }
    return unique.length === 1 ? unique[0] : 'Please correct the following:\n\n' + unique.map(l => '- ' + l).join('\n');
  }

  /** Turns a server message into a sentence a person can act on; hides codes and technical text. */
  private plainMessage(message: any, label: string = ''): string {
    const text = typeof message === 'string' ? message.trim() : '';
    if (!text) { return ''; }
    if (/this field is required|may not be (blank|null)/i.test(text)) {
      return label ? `${label} is missing.` : 'A required field is missing.';
    }
    if (/invalid pk|object does not exist/i.test(text)) {
      return 'One of the selected recruiters could not be found. Please pick the recruiters again.';
    }
    if (/date has wrong format/i.test(text)) { return `${label || 'Date'} is not a valid date.`; }
    if (/not a valid choice/i.test(text)) { return `${label || 'This field'} has a value that is not allowed.`; }
    if (/a valid (integer|number)|must be a number/i.test(text)) { return `${label || 'This field'} must be a number.`; }
    if (/^unknown skills?:/i.test(text)) { return text.replace(/^unknown skills?:/i, 'These skills are not in the skill list:'); }
    if (/Traceback|Exception|Error:|object at 0x|<[a-z]/i.test(text)) { return 'Something went wrong. Please try again.'; }
    return label && !text.toLowerCase().includes(label.toLowerCase()) ? `${label}: ${text}` : text;
  }


  constructor(
    private title: Title,
    private meta: Meta,
    private adbService: AdbRequirementService,
    private fb: FormBuilder,
    private router: Router,
    private ngZone: NgZone,
    private superAdminService: SuperAdminService,
    private places: LocationAutocompleteService
    // ❌ POLLING SERVICE INJECTION REMOVED HERE
  ) {
    this.title.setTitle('Recruiter-Workflow-Requirement - Flashyre');
    // ... rest of your constructor logic
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, '0'); // Months are 0-indexed
    const day = String(today.getDate()).padStart(2, '0');

    this.minDate = `${year}-${month}-${day}`;
    this.initializeFilterForm();
  }

  // 2. Add Helper methods for the custom dropdown UI
  toggleAssessmentDropdown() {
    this.isAssessmentDropdownOpen = !this.isAssessmentDropdownOpen;
  }

  selectAssessmentOption(option: string) {
    this.createAssessment = option;
    this.isAssessmentDropdownOpen = false;
  }

  // === NEW METHODS FOR DETAIL POPUP ===

  openRequirementDetails(item: any): void {
    this.withFullRequirement(item, (full) => {
      this.selectedReqDetails = full;
      this.showDetailsModal = true;
    });
  }

  private detailRequest?: Subscription;

  /** List rows leave out the description and additional details. Nothing opens without them. */
  private withFullRequirement(item: any, open: (full: any) => void): void {
    this.detailRequest?.unsubscribe();  // only the latest click opens
    if ('job_description' in item) { open(item); return; }
    this.detailRequest = this.adbService.getRequirement(item.id).subscribe({
      next: open,
      error: () => this.triggerAlert('The requirement could not be loaded. Please try again.', ['OK'])
    });
  }

  closeDetailsModal(): void {
    this.showDetailsModal = false;
    this.selectedReqDetails = null;
  }

  // Method to handle file opening (reusing or creating new if needed)
  openFile(url: string | null): void {
    if (url) window.open(url, '_blank');
  }

  ngOnDestroy(): void {
    this.detailRequest?.unsubscribe();
    this.subscriptions.unsubscribe();
    if (this.pollSubscription) {
      this.pollSubscription.unsubscribe();
    }
  }

  // --- Setup RxJS Stream for Location Input ---
  private setupLocationAutocomplete(): void {
    this.subscriptions.add(
      this.interviewLocationInput$.pipe(
        debounceTime(300),
        distinctUntilChanged(),
        tap(() => { this.showInterviewLocationSuggestions = true; }),
        switchMap(term => this.getPlacePredictions(term))
      ).subscribe(suggestions => {
        this.ngZone.run(() => {
          this.interviewLocationSuggestions = suggestions;
        });
      })
    );

    // Mandatory Skills: matches from the master skill list while typing
    this.subscriptions.add(
      this.skillInput$.pipe(
        debounceTime(200),
        switchMap(term => this.adbService.searchSkills(term).pipe(
          catchError(() => of({ results: [], can_add: true, did_you_mean: [] }))
        ))
      ).subscribe(res => {
        this.ngZone.run(() => {
          if (!this.skillTerm) { return; }   // the box was cleared while the answer was on its way
          this.skillResults = res.results || [];
          this.skillDidYouMean = res.did_you_mean || [];
          this.skillCanAdd = !!res.can_add;
        });
      })
    );

    // NEW: Location Chip Location Stream
    this.subscriptions.add(
      this.locationChipInput$.pipe(
        debounceTime(300),
        distinctUntilChanged(),
        tap(() => { this.showLocationChipSuggestions = true; }),
        switchMap(term => this.getPlacePredictions(term))
      ).subscribe(suggestions => {
        this.ngZone.run(() => {
          this.locationChipSuggestions = suggestions;
        });
      })
    );

    // NEW: Additional Details Location Stream
    this.subscriptions.add(
      this.additionalLocationInput$.pipe(
        debounceTime(300),
        distinctUntilChanged(),
        tap(() => { /* the row being typed in is activeDetailIndex */ }),
        switchMap(term => this.getPlacePredictions(term))
      ).subscribe(suggestions => {
        this.ngZone.run(() => {
          this.additionalLocationSuggestions = suggestions;
        });
      })
    );
  }

  // 2. NEW: Input Handler for Dynamic Rows
  onAdditionalLocationInput(event: Event, index: number): void {
    const input = event.target as HTMLInputElement;
    const term = input.value;

    // Sanitize (Allow letters, spaces, commas)
    input.value = input.value.replace(/[^a-zA-Z, ]/g, '');
    this.additionalDetails[index].location = input.value; // Sync model

    this.activeDetailIndex = index; // Set active row

    // --- NEW: Calculate Position for Fixed Dropdown ---
    const rect = input.getBoundingClientRect();
    this.dropdownTop = rect.bottom; // Place directly below input
    this.dropdownLeft = rect.left;  // Align left edge
    this.dropdownWidth = rect.width; // Match width
    // --------------------------------------------------

    if (!term.trim()) {
      this.additionalLocationSuggestions = [];
      return;
    }
    this.additionalLocationInput$.next(term);
  }

  // 3. NEW: Selection Handler
  // 2. UPDATE: Selection Handler (Uses activeDetailIndex instead of passed index)
  selectAdditionalLocation(prediction: PlaceSuggestion): void {
    if (this.activeDetailIndex === null) return;

    const item = this.additionalDetails[this.activeDetailIndex];
    if (item) {
      item.location = prediction.description;
      item.place_id = prediction.place_id || '';
      this.places.resolve(prediction).subscribe(entry => {
        item.city = entry.city || '';
        item.state = entry.state || '';
        item.place_id = entry.placeId || item.place_id;
      });
    }

    // Reset
    this.additionalLocationSuggestions = [];
    this.activeDetailIndex = null;
  }

  // 4. NEW: Blur Handler (Delayed close)
  closeAdditionalSuggestions(): void {
    setTimeout(() => {
      this.activeDetailIndex = null;
      this.additionalLocationSuggestions = [];
    }, 200);
  }

  private getPlacePredictions(term: string): Observable<PlaceSuggestion[]> {
    return term.trim() ? this.places.predictions(term) : of([]);
  }

  /**
   * Check if the current user is assigned to this requirement.
   */
  private isAssignedToRequirement(item: any): boolean {
    const currentUserId = localStorage.getItem('user_id');
    if (!currentUserId) return false;

    // Check assigned_users_details (Array of objects) or assigned_users (Array of IDs)
    const assignedList = item.assigned_users_details || item.assigned_users || [];

    return assignedList.some((u: any) => {
      // Normalize comparison: Handle object {user_id: '...'} or simple string '...'
      const uId = u.user_id ? String(u.user_id) : String(u);
      return uId === String(currentUserId);
    });
  }

  /**
   * Check if the current user created this requirement.
   */
  private isCreatorOfRequirement(item: any): boolean {
    const currentUserId = localStorage.getItem('user_id');
    if (!currentUserId) return false;

    // Handle nested object {user_id: '...'} or simple ID
    const creatorId = item.created_by_details ? item.created_by_details.user_id : item.created_by;

    return String(creatorId) === String(currentUserId);
  }

  // --- HTML Event Handlers for Interview Location ---

  onInterviewLocationInput(event: Event): void {
    const term = (event.target as HTMLInputElement).value;
    if (!term.trim()) {
      this.showInterviewLocationSuggestions = false;
      return;
    }
    this.interviewLocationInput$.next(term);
  }

  selectInterviewLocation(prediction: PlaceSuggestion, inputElement: HTMLInputElement): void {
    this.addInterviewPlace(prediction.description, prediction.place_id, null, null);
    // the coordinates come from the place lookup
    this.places.resolve(prediction).subscribe(entry => {
      const row = this.interviewLocationsList.find(l => l.placeId === prediction.place_id);
      if (row) { row.lat = entry.lat; row.lng = entry.lng; }
    });
    inputElement.value = '';
    this.showInterviewLocationSuggestions = false;
    this.interviewLocationSuggestions = [];
    this.isInterviewLocationInvalid = false;
  }

  private addInterviewPlace(address: string, placeId: string | null, lat: number | null, lng: number | null): void {
    const text = (address || '').trim();
    if (!text) { return; }
    const same = (l: { address: string; placeId: string | null }) =>
      (placeId && l.placeId === placeId) || l.address.toLowerCase() === text.toLowerCase();
    if (!this.interviewLocationsList.some(same)) {
      this.interviewLocationsList.push({ address: text, placeId, lat, lng });
    }
  }

  // Enter in the box: use Google's best match so the place has an id and coordinates;
  // if there is none, keep the typed text.
  addManualInterviewLocation(event: any): void {
    const input = event.target as HTMLInputElement;
    const value = input.value.trim();
    event.preventDefault();
    if (!value) { return; }
    this.places.predictions(value).subscribe(list => {
      if (list.length > 0) {
        this.selectInterviewLocation(list[0], input);
      } else {
        this.addInterviewPlace(value, null, null, null);
        input.value = '';
        this.showInterviewLocationSuggestions = false;
        this.isInterviewLocationInvalid = false;
      }
    });
  }

  removeInterviewLocation(index: number): void {
    this.interviewLocationsList.splice(index, 1);
  }


  // 1. Initialize the Filter Form
  private initializeFilterForm(): void {
    this.filterForm = this.fb.group({
      client_name: [''],
      location: [''],
      description: [''], // Will search in job_description
      ctc: [''],
      role: ['']
    });
  }

  /** The tab totals come from the server (all pages), not from the rows on this page. */
  getCount(status: string): number {
    const s = this.statisticsData;
    if (!s) { return 0; }
    const byTab: { [key: string]: number } = {
      '': s.total_requirements, 'Active': s.active, 'On-hold': s.on_hold,
      'Closed': s.hired_closed, 'Deleted': s.deleted
    };
    return byTab[status] || 0;
  }

  selectTab(tab: string): void {
    this.activeTab = tab;
    this.isAllSelected = false;
    this.fetchRequirements(1);
  }

  onSearchChange(): void {
    this.searchInput$.next(this.searchQuery);
  }

  getActiveFilterChips(): any[] {
    const chips: any[] = [];
    const fValues = this.filterForm.value;
    if (fValues.client_name) chips.push({ key: 'client_name', label: 'Client', value: fValues.client_name });
    if (fValues.location) chips.push({ key: 'location', label: 'Location', value: fValues.location });
    if (fValues.description) chips.push({ key: 'description', label: 'Skills', value: fValues.description });
    if (fValues.role) chips.push({ key: 'role', label: 'Role', value: fValues.role });
    return chips;
  }

  removeFilterChip(key: string): void {
    this.filterForm.get(key)?.setValue('');
    this.fetchRequirements(1);
  }

  // ==========================================
  // UPDATED ONFILESELECTED METHOD WITH POLLING
  // ==========================================
  onFileSelected(event: any): void {
    this.isFileMissing = false;
    this.fileUploadError = null;
    const file: File = event.target.files[0];

    if (file) {
      const allowedTypes = ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
      if (!allowedTypes.includes(file.type)) {
        this.fileUploadError = 'Upload only pdf or word documents';
        this.selectedFile = null;
        event.target.value = '';
        return;
      }

      if (file.size > 5 * 1024 * 1024) {
        this.fileUploadError = 'File size cannot exceed 5MB.';
        this.selectedFile = null;
        event.target.value = '';
        return;
      }

      this.selectedFile = file;

      // --- START LOADING STATE ---
      this.isParsing = true;

      this.adbService.parseJobDescription(file).subscribe({
        next: (response: any) => {

          // CASE 1: Queued (Production Mode)
          const statusUpper = (response.status || '').toUpperCase();
          if ((statusUpper === 'PROCESSING' || statusUpper === 'PENDING') && response.staging_id) {
            this.startPollingJD(response.staging_id);
          }
          // CASE 2: Sync Success (Local Dev Fallback)
          else if (response.success && response.data) {
            this.handleJDSuccess(response.data);
          }
          // CASE 3: Immediate Error
          else {
            this.isParsing = false;
            this.triggerAlert("Failed to initiate JD parsing.", ['OK']);
          }
        },
        error: (err) => {
          this.isParsing = false;
          console.error("JD Parse Upload Error", err);
          this.triggerAlert("Upload failed.", ['OK']);
        }
      });
    }
  }

  /**
   * Native RxJS Polling: Polls the JD status endpoint every 3 seconds for up to 5 minutes.
   */
  private startPollingJD(stagingId: number): void {
    let attempt = 0;
    const maxAttempts = 125; // 100 attempts * 3 seconds = 5 minutes timeout

    console.log(`[JD Parse] Starting to poll for staging_id: ${stagingId}`);

    // Native RxJS polling: start at 0ms, ping every 3000ms
    this.pollSubscription = timer(0, 3000).pipe(
      switchMap(() => {
        console.log(`[JD Parse] Polling attempt ${attempt + 1}/${maxAttempts}...`);
        return this.adbService.checkJDStatus(stagingId);
      }),
      takeWhile((res: any) => {
        attempt++;
        console.log(`[JD Parse] Backend Response:`, res);

        // Stop polling if we hit max attempts
        if (attempt >= maxAttempts) return false;

        // Keep polling if the status is still processing
        const resStatusUpper = (res.status || '').toUpperCase();
        return resStatusUpper === 'PENDING' || resStatusUpper === 'PROCESSING';
      }, true) // 'true' ensures the final COMPLETED/FAILED emission triggers the 'next' block
    ).subscribe({
      next: (res: any) => {
        const resStatusUpper = (res.status || '').toUpperCase();
        if (resStatusUpper === 'COMPLETED' && res.data) {
          console.log(`[JD Parse] COMPLETED! Populating form with:`, res.data);

          let parsedData = res.data;

          // Safety Check: If Django sent the dict as a string, parse it
          if (typeof parsedData === 'string') {
            try {
              const cleanStr = parsedData.replace(/'/g, '"');
              parsedData = JSON.parse(cleanStr);
            } catch (e) {
              console.error("[JD Parse] Failed to parse AI data string:", e);
            }
          }

          // Successfully obtained object, populate form!
          this.handleJDSuccess(parsedData);

        } else if (resStatusUpper === 'FAILED') {
          console.error(`[JD Parse] FAILED:`, res.error);
          this.isParsing = false;
          this.triggerAlert("JD Parsing failed: " + (res.error || 'Unknown error'), ['OK']);
        }
      },
      error: (err) => {
        console.error("[JD Parse] HTTP ERROR:", err);
        this.isParsing = false;
        this.triggerAlert(`Network error checking status: ${err.statusText}. Open Console (F12) for details.`, ['OK']);
      },
      complete: () => {
        if (this.isParsing) {
          console.warn("[JD Parse] Polling timed out.");
          this.isParsing = false;
          this.triggerAlert("Parsing is taking longer than expected. Please refresh.", ['OK']);
        }
      }
    });
  }

  /**
   * Helper to handle successful JD parsing data
   */
  private handleJDSuccess(data: any): void {
    this.isParsing = false;

    // Populate fields
    this.jobRole = data.job_role || this.jobRole;
    this.jobDescription = data.job_description || '';
    this.selectedNoticePeriod = data.notice_period || '';
    this.selectedGender = data.gender || '';
    this.clientName = data.client_name || this.clientName;

    // Handle Interview Location parsing into Additional Details
    // CRITICAL: Do NOT split by comma — "Bengaluru, Karnataka, India" is ONE location
    if (data.interview_location) {
      const fullLocationString = data.interview_location.trim();
      if (fullLocationString) {
        const locationEntry = {
          location: fullLocationString,
          spoc: '', vacancies: '', email: '', phone: '',
          city: data.location_city || '',
          district: '',
          state: data.location_state || '',
          place_id: ''
        };
        if (!this.additionalDetails[0].location) {
          this.additionalDetails[0] = locationEntry;
        } else {
          this.additionalDetails.push(locationEntry);
        }
      }
    }

    // Handle Experience
    this.experience.totalMin = data.total_experience_min || 0;
    this.experience.totalMax = data.total_experience_max || 0;
    this.experience.relevantMin = data.relevant_experience_min || 0;
    this.experience.relevantMax = data.relevant_experience_max || 0;

    // Handle Salary
    this.salary.min = data.salary_min || 0;
    this.salary.max = data.salary_max || 0;

    // Handle Skills (Array)
    if (data.skills && Array.isArray(data.skills)) {
      this.skills = data.skills;
    } else if (typeof data.skills === 'string') {
      this.skills = data.skills.split(',').map((s: string) => s.trim());
    } else {
      this.skills = [];
    }

    // Handle Location (Array) - support both old string[] and new object[] formats
    if (data.location && Array.isArray(data.location)) {
      this.locations = data.location.map((loc: any) => {
        if (typeof loc === 'string') return { name: loc, lat: null, lng: null };
        return loc;
      });
    } else if (typeof data.location === 'string') {
      this.locations = [{ name: data.location.trim(), lat: null, lng: null }].filter((l: any) => l.name);
    } else {
      this.locations = [];
    }

    this.triggerAlert('JD Parsed successfully!', ['OK']);
  }

  getFileName(): string {
    if (this.selectedFile) {
      return this.selectedFile.name;
    }
    if (this.existingFileUrl) {
      return this.existingFileUrl;
    }
    return '';
  }



  ngOnInit() {
    this.isSuperUser = localStorage.getItem('isSuperUser') === 'true';
    this.fetchRequirements(); // loads the page and the stats once
    this.fetchClientList();
    this.subscriptions.add(
      this.recruiterSearch$.pipe(debounceTime(250), switchMap(term => this.adbService.getRecruiters(term).pipe(catchError(() => of([] as any[]))))).subscribe(users => {
        this.availableUsers = users;
        this.filteredUsers = users.filter(u => !this.isSelected(u));
      })
    );
    this.subscriptions.add(
      this.searchInput$.pipe(debounceTime(400), distinctUntilChanged()).subscribe(() => this.fetchRequirements(1))
    );
    this.userType = localStorage.getItem('userType') || '';
    this.currentUserId = localStorage.getItem('user_id');
    this.setupLocationAutocomplete();
  }

  fetchStatistics() {
    this.adbService.getStatistics().subscribe({
      next: (data) => {
        this.statisticsData = data;
      },
      error: (err) => console.error('Error fetching statistics', err)
    });
  }

  getStatusColor(status: string): string {
    const found = this.statusOptions.find(s => s.label === status);
    return found ? found.color : '#ccc';
  }

  // 3. INLINE EDIT: Toggle Popover
  toggleStatusPopover(item: any, event: Event) {
    event.stopPropagation();

    // PERMISSION CHECK: Only Super User OR Assigned User
    if (!this.isSuperUser && !this.isAssignedToRequirement(item)) {
      this.triggerAlert("Access Denied: Only assigned users can change the status.", ['OK']);
      return;
    }

    // Close others
    this.requirementsList.forEach(req => {
      if (req !== item) req.showStatusDropdown = false;
    });
    item.showStatusDropdown = !item.showStatusDropdown;
  }

  /**
   * Logic to determine if "Create Assessment" button should be visible
   * Requirement 1: Client -> Always Show
   * Requirement 2: Recruiter -> Show ONLY if assigned AND super user enabled it
   */
  canShowAssessmentButton(item: any): boolean {
    // 1. Client User Type: Always allow
    if (this.userType === 'client') {
      return true;
    }

    // 2. Recruiter User Type
    if (this.userType === 'recruiter') {
      return this.isAssignedToRequirement(item);
    }

    // 3. Admin/SuperUser (Optional: usually they can see everything)
    if (this.isSuperUser) {
      return true;
    }

    return false;
  }

  // Placeholder for the button action
  onCreateAssessment(item: any) {
    if (item && item.id) {
      // Navigates to the Job Creation Step 1 with the requirement ID
      this.router.navigate(['/create-job'], { queryParams: { requirementId: item.id } });
    } else {
      console.error('Requirement ID is missing, cannot navigate to Assessment Creation.');
    }
  }


  // 4. INLINE EDIT: Update Status
  updateSingleStatus(item: any, newStatus: string, event: Event) {
    event.stopPropagation();
    item.showStatusDropdown = false;

    // Double Check Permission (Safety)
    if (!this.isSuperUser && !this.isAssignedToRequirement(item)) {
      this.triggerAlert("Access Denied: Only assigned users can change the status.", ['OK']);
      return;
    }

    if (item.status === newStatus) return;

    const oldStatus = item.status;
    item.status = newStatus; // Optimistic update

    const formData = new FormData();
    formData.append('status', newStatus);

    this.adbService.updateRequirement(item.id, formData).subscribe({
      next: () => { this.fetchStatistics(); },
      error: (err) => {
        item.status = oldStatus;
        this.triggerAlert('Failed to update status on server.', ['OK']);
      }
    });
  }

  // 5. BULK UPDATE LOGIC
  // Triggered when the dropdown next to Delete button changes
  onBulkStatusChange(event: any) {
    const newStatus = event.target.value;
    if (!newStatus) return;

    // Filter selected items
    const selectedItems = this.requirementsList.filter(item => item.selected);

    if (selectedItems.length === 0) return;

    // PERMISSION CHECK: Filter list to only items user is allowed to change
    const allowedItems = this.isSuperUser
      ? selectedItems
      : selectedItems.filter(item => this.isAssignedToRequirement(item));

    if (allowedItems.length === 0) {
      this.triggerAlert("Access Denied: You are not assigned to any of the selected requirements.", ['OK']);
      this.bulkStatusSelected = '';
      return;
    }

    if (allowedItems.length < selectedItems.length) {
      // Warn if some were skipped
      this.triggerAlert(`Note: You only have permission to update ${allowedItems.length} out of ${selectedItems.length} selected items. Proceeding with allowed items.`, ['OK']);
    }

    const updateRequests = allowedItems.map(item => {
      const formData = new FormData();
      formData.append('status', newStatus);
      item.status = newStatus;
      return this.adbService.updateRequirement(item.id, formData);
    });

    forkJoin(updateRequests).subscribe({
      next: () => {
        this.fetchStatistics();
        this.bulkStatusSelected = '';
      },
      error: (err) => {
        this.triggerAlert('Some updates failed', ['OK']);
        this.fetchRequirements();
      }
    });
  }


  get isAnySelected(): boolean {
    return this.requirementsList && this.requirementsList.some(item => item.selected);
  }

  fetchClientList() {
    this.adbService.getClientsForDropdown().subscribe({
      next: (data) => {
        this.clientList = data;
      },
      error: (err) => console.error('Error loading clients', err)
    });
  }

  onClientChange() {
    // Find selected client object
    const selectedClientObj = this.clientList.find(c => c.client_name === this.clientName);
    if (selectedClientObj) {
      this.availableSubClients = selectedClientObj.sub_clients;
    } else {
      this.availableSubClients = [];
    }
    // Clear subclient if it doesn't belong to new client
    if (!this.availableSubClients.includes(this.subClientName)) {
      this.subClientName = '';
    }
  }


  // 1. Active recruiters from the server (the backend does the searching)
  private recruiterSearch$ = new Subject<string>();

  fetchAvailableUsers(term: string = '') {
    this.adbService.getRecruiters(term).subscribe({
      next: (users: any[]) => {
        this.availableUsers = users;
        this.filteredUsers = users.filter(u => !this.isSelected(u));
      },
      error: (err) => {
        this.availableUsers = [];
        this.filteredUsers = [];
        this.triggerAlert('The list of recruiters could not be loaded. Please try again.', ['OK']);
      }
    });
  }

  // 2. Search as the user types (first name, last name, e-mail or full name)
  filterUsers() {
    this.isUserDropdownOpen = true;
    this.recruiterSearch$.next(this.userSearchText || '');
  }

  // 3. Helper: Check if user is already selected
  isSelected(user: any): boolean {
    return this.selectedAssignees.some(selected => selected.user_id === user.user_id);
  }

  // 4. Select a User
  selectUser(user: any) {
    this.selectedAssignees.push(user);
    this.userSearchText = ''; // Clear input
    this.isUserDropdownOpen = false;
    this.filteredUsers = this.availableUsers.filter(u => !this.isSelected(u));
  }

  // 5. Remove a User
  removeUser(index: number) {
    this.selectedAssignees.splice(index, 1);
    this.filteredUsers = this.availableUsers.filter(u => !this.isSelected(u));
  }

  // 6. Close dropdown if clicked outside (Optional, simplistic version)
  closeUserDropdown() {
    // A small timeout allows the click event on the list item to fire first
    setTimeout(() => { this.isUserDropdownOpen = false; }, 200);
  }

  // NEW: Dedicated method to handle transition from Details -> Edit
  editRequirementFromModal(item: any): void {
    // 1. Close the details modal immediately so it doesn't cover the edit form
    this.closeDetailsModal();

    // 2. Open the edit form (Permission checks happen inside onEdit)
    // We pass the 'item' explicitly because selectedReqDetails is now null
    this.onEdit(item);
  }


  noticePeriodOptions: string[] = [
    'Immediate',
    'Less than 15 Days',
    'Less than 30 Days',
    'Less than 60 Days',
    'Less than 90 days'
  ];
  genderOptions: string[] = ['Male', 'Female', 'Any', 'Others'];

  selectedNoticePeriod: string = '';
  isNoticePeriodDropdownOpen: boolean = false;
  selectedGender: string = '';
  isGenderDropdownOpen: boolean = false;
  jobDescription: string = '';
  isJobDescriptionInvalid: boolean = false;
  isSortDropdownOpen: boolean = false;

  experience = {
    totalMin: null as number | null,
    totalMax: null as number | null,
    relevantMin: null as number | null,
    relevantMax: null as number | null
  };
  minDate: string = '';

  errors = {
    minExperience: false,
    maxExperience: false,
    totalExpRange: false
  };

  validateClientName(event: any) {
    const input = event.target as HTMLInputElement;
    // Regex explanation:
    // [^a-zA-Z0-9 ] -> Matches any character that is NOT a-z, A-Z, 0-9, or a space.
    // We replace those invalid characters with an empty string.
    input.value = input.value.replace(/[^a-zA-Z0-9 ]/g, '');
  }

  validateJobRoleInput(event: any) {
    const input = event.target as HTMLInputElement;

    // Letters, numbers, spaces and + # . - / & ( ) , so "Full-Stack", "C++" and ".NET" can be typed
    const cleanValue = input.value.replace(/[^a-zA-Z0-9 +#.\-\/&(),]/g, '');

    // Update the input immediately if invalid characters were found
    if (input.value !== cleanValue) {
      input.value = cleanValue;
      this.jobRole = cleanValue; // Sync model
    } else {
      this.jobRole = input.value;
    }

    // 2. CHECK FOR "NUMBERS ONLY"
    // If the string is not empty AND consists only of digits and spaces -> Invalid
    if (this.jobRole.trim().length > 0 && /^[0-9 ]+$/.test(this.jobRole)) {
      this.isJobRoleNumericOnly = true;
    } else {
      this.isJobRoleNumericOnly = false;
    }

    // Reset the "Required" error if user types something
    if (this.jobRole.trim().length > 0) {
      this.isJobRoleInvalid = false;
    }
  }

  validateSubClientName(event: any) {
    const input = event.target as HTMLInputElement;
    // Replace any character that is NOT a-z, A-Z, 0-9, or a space with an empty string
    input.value = input.value.replace(/[^a-zA-Z0-9 ]/g, '');
  }

  validateExperience(event: any = null) {
    // 1. DOM LEVEL ENFORCEMENT (Keep existing logic)
    if (event) {
      const input = event.target as HTMLInputElement;
      const cleanValue = input.value.replace(/[^0-9]/g, '').slice(0, 2);
      if (input.value !== cleanValue) {
        input.value = cleanValue;
        const val = cleanValue === '' ? null : Number(cleanValue);
        if (input.id === 'total-exp-min') this.experience.totalMin = val;
        if (input.id === 'total-exp-max') this.experience.totalMax = val;
        if (input.id === 'rel-exp-min') this.experience.relevantMin = val;
        if (input.id === 'rel-exp-max') this.experience.relevantMax = val;
      }
    }

    // 2. LOGICAL VALIDATION
    // Auto-correct negatives
    if (this.experience.totalMin !== null && this.experience.totalMin < 0) this.experience.totalMin = 0;
    if (this.experience.totalMax !== null && this.experience.totalMax < 0) this.experience.totalMax = 0;
    if (this.experience.relevantMin !== null && this.experience.relevantMin < 0) this.experience.relevantMin = 0;
    if (this.experience.relevantMax !== null && this.experience.relevantMax < 0) this.experience.relevantMax = 0;

    // --- NEW ADDITION START: Clear "Required" errors immediately ---
    if (this.experience.totalMin !== null && this.experience.totalMax !== null) {
      this.isTotalExpInvalid = false;
    }

    if (this.experience.relevantMin !== null && this.experience.relevantMax !== null) {
      this.isRelevantExpInvalid = false;
    }

    // --- NEW LOGIC: Check Total Min vs Total Max ---
    if (
      this.experience.totalMin !== null &&
      this.experience.totalMax !== null &&
      this.experience.totalMin > this.experience.totalMax
    ) {
      this.errors.totalExpRange = true;
    } else {
      this.errors.totalExpRange = false;
    }
    // ------------------------------------------------

    // Existing checks for Relevant vs Total
    if (
      this.experience.totalMin !== null &&
      this.experience.relevantMin !== null &&
      this.experience.relevantMin > this.experience.totalMin
    ) {
      this.errors.minExperience = true;
    } else {
      this.errors.minExperience = false;
    }

    if (
      this.experience.totalMax !== null &&
      this.experience.relevantMax !== null &&
      this.experience.relevantMax > this.experience.totalMax
    ) {
      this.errors.maxExperience = true;
    } else {
      this.errors.maxExperience = false;
    }
  }

  salary = {
    min: null as number | null,
    max: null as number | null
  };

  // Salary error state
  salaryErrors = {
    rangeError: false
  };

  validateSalary() {
    // 1. Prevent Negative Values
    if (this.salary.min !== null && this.salary.min < 0) this.salary.min = 0;
    if (this.salary.max !== null && this.salary.max < 0) this.salary.max = 0;

    // 2. Validate Min <= Max
    if (
      this.salary.min !== null &&
      this.salary.max !== null &&
      this.salary.min > this.salary.max
    ) {
      this.salaryErrors.rangeError = true;
    } else {
      this.salaryErrors.rangeError = false;
    }
  }

  toggleNoticePeriodDropdown() {
    this.isNoticePeriodDropdownOpen = !this.isNoticePeriodDropdownOpen;
  }

  selectNoticePeriod(option: string) {
    this.selectedNoticePeriod = option;
    this.isNoticePeriodDropdownOpen = false;
    this.isNoticePeriodInvalid = false;
  }
  toggleGenderDropdown() {
    this.isGenderDropdownOpen = !this.isGenderDropdownOpen;
  }

  selectGender(option: string) {
    this.selectedGender = option;
    this.isGenderDropdownOpen = false;
    this.isGenderInvalid = false;
  }
  validateJobDescription() {
    // Check if the description is empty or just whitespace
    if (!this.jobDescription || this.jobDescription.trim().length === 0) {
      this.isJobDescriptionInvalid = true;
    } else {
      this.isJobDescriptionInvalid = false;
    }
  }
  additionalDetails: any[] = [
    { location: '', spoc: '', vacancies: '', email: '', phone: '', city: '', district: '', state: '', place_id: '' }
  ];

  // 1. Validate Location: Allows a-z, A-Z, space, and comma
  validateDetailLocation(index: number, event: any) {
    const input = event.target as HTMLInputElement;
    // Regex: Replace anything that is NOT (^) a letter, space, or comma
    const cleanValue = input.value.replace(/[^a-zA-Z, ]/g, '');

    // Update DOM immediately
    input.value = cleanValue;
    // Update Model
    this.additionalDetails[index].location = cleanValue;
  }

  // 2. Validate SPOC: letters, spaces, commas and periods, 50 characters
  validateDetailSpoc(index: number, event: any) {
    const input = event.target as HTMLInputElement;
    const cleanValue = input.value.replace(/[^a-zA-Z,. ]/g, '').slice(0, 50);

    // Update DOM immediately
    input.value = cleanValue;
    // Update Model
    this.additionalDetails[index].spoc = cleanValue;
  }

  // 3. Validate Vacancies: Allows 0-9 only
  validateDetailVacancies(index: number, event: any) {
    const input = event.target as HTMLInputElement;
    // Regex: Replace anything that is NOT (^) a number
    const cleanValue = input.value.replace(/[^0-9]/g, '');

    // Update DOM immediately
    input.value = cleanValue;
    // Update Model
    this.additionalDetails[index].vacancies = cleanValue;
  }

  // 4. Remove Row Functionality
  removeDetail(index: number) {
    this.additionalDetails.splice(index, 1);
  }
  addDetail() {
    this.additionalDetails.push({ location: '', spoc: '', vacancies: '', email: '', phone: '', city: '', district: '', state: '', place_id: '' });
  }

  // --- 🟢 NEW: SKILLS CHIPS LOGIC ---

  /** Same skill whatever the case, spacing or punctuation ("Node.js" = "node js"). */
  private skillKey(name: string): string {
    return (name || '').toLowerCase().replace(/[^a-z0-9+#]/g, '');
  }

  private hasSkill(name: string): boolean {
    const key = this.skillKey(name);
    return this.skills.some(s => this.skillKey(s) === key);
  }

  /** Typing in the skill box: fetch matches from the master list (debounced). */
  onSkillInput(event: Event): void {
    const term = (event.target as HTMLInputElement).value;
    this.skillTerm = term.trim();
    this.activeSkillIndex = -1;
    if (!this.skillTerm) {
      this.closeSkillDropdown();
      return;
    }
    this.showSkillDropdown = true;
    this.skillInput$.next(this.skillTerm);
  }

  /** What the dropdown lists, in order: matches, then "did you mean", then the Add row. */
  get skillOptions(): { name: string; kind: 'match' | 'suggest' | 'add' }[] {
    const out: { name: string; kind: 'match' | 'suggest' | 'add' }[] = [];
    for (const r of this.skillResults) {
      if (!this.hasSkill(r.name)) { out.push({ name: r.name, kind: 'match' }); }
    }
    for (const r of this.skillDidYouMean) {
      if (!this.hasSkill(r.name)) { out.push({ name: r.name, kind: 'suggest' }); }
    }
    if (this.skillCanAdd && this.skillTerm && !this.hasSkill(this.skillTerm)) {
      out.push({ name: this.skillTerm, kind: 'add' });
    }
    return out;
  }

  onSkillKey(event: KeyboardEvent, input: HTMLInputElement): void {
    const options = this.skillOptions;
    if (event.key === 'ArrowDown' && options.length) {
      event.preventDefault();
      this.activeSkillIndex = (this.activeSkillIndex + 1) % options.length;
    } else if (event.key === 'ArrowUp' && options.length) {
      event.preventDefault();
      this.activeSkillIndex = (this.activeSkillIndex - 1 + options.length) % options.length;
    } else if (event.key === 'Escape' && this.showSkillDropdown) {
      event.stopPropagation();
      this.closeSkillDropdown();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const picked = this.activeSkillIndex >= 0 ? options[this.activeSkillIndex] : null;
      if (picked) { this.pickSkill(picked.name, input); return; }
      const typed = (input.value || '').trim();
      if (!typed) { return; }
      // An exact match in the list is that skill; anything else is accepted as a new skill.
      const exact = this.skillResults.find(r => this.skillKey(r.name) === this.skillKey(typed));
      this.pickSkill(exact ? exact.name : typed, input);
    }
  }

  pickSkill(name: string, input: HTMLInputElement): void {
    const value = (name || '').trim();
    if (value && !this.hasSkill(value)) { this.skills.push(value); }
    input.value = '';
    this.skillTerm = '';
    this.closeSkillDropdown();
    input.focus();
  }

  closeSkillDropdown(): void {
    this.showSkillDropdown = false;
    this.skillResults = [];
    this.skillDidYouMean = [];
    this.skillCanAdd = false;
    this.activeSkillIndex = -1;
  }

  /** Close after a click on an option had its chance to run (mousedown on an option keeps focus). */
  onSkillBlur(): void {
    setTimeout(() => this.closeSkillDropdown(), 150);
  }

  // Remove skill on 'x' click
  removeSkill(index: number) {
    this.skills.splice(index, 1);
  }

  // 🟢 NEW: Google Places Autocomplete for Location Chips
  onLocationChipInput(event: Event): void {
    const term = (event.target as HTMLInputElement).value;
    if (!term.trim()) {
      this.showLocationChipSuggestions = false;
      return;
    }
    this.locationChipInput$.next(term);
  }

  selectLocationChip(prediction: PlaceSuggestion, inputElement: HTMLInputElement): void {
    this.places.resolve(prediction).subscribe(entry => {
      const name = prediction.description || entry.name;
      if (!this.locations.some((l: any) => (l.name || '').toLowerCase() === name.toLowerCase())) {
        this.locations.push({ name, lat: entry.lat, lng: entry.lng, placeId: entry.placeId || prediction.place_id });
      }
    });
    inputElement.value = '';
    this.showLocationChipSuggestions = false;
    this.locationChipSuggestions = [];
  }

  // Enter in the box: use Google's best match so the place has an id and coordinates;
  // if there is none, keep the typed text.
  addLocation(event: any) {
    const input = event.target;
    const value = (input.value || '').trim();
    if (!value) return;

    this.places.predictions(value).subscribe(list => {
      if (list.length > 0) {
        this.selectLocationChip(list[0], input);
      } else {
        if (!this.locations.some((l: any) => (l.name || '').toLowerCase() === value.toLowerCase())) {
          this.locations.push({ name: value, lat: null, lng: null });
        }
        input.value = '';
        this.showLocationChipSuggestions = false;
      }
    });
  }

  // 🟢 NEW: Remove Location chip
  removeLocation(index: number) {
    this.locations.splice(index, 1);
  }

  onEdit(item: any) {

    // PERMISSION CHECK: Super User OR Assigned User OR Creator
    const canEdit = this.isSuperUser ||
      this.isAssignedToRequirement(item) ||
      (this.isCreatorOfRequirement(item) && (item.assigned_users || []).length === 0);

    if (!canEdit) {
      this.triggerAlert("You cannot edit this requirement. Only the recruiters it is assigned to can edit it.", ['OK']);
      return;
    }

    this.withFullRequirement(item, (full) => this.openEditForm(full));
  }

  private openEditForm(item: any): void {
    this.isEditMode = true;
    this.currentRequirementId = item.id;
    this.showListing = false; // Switch to form view
    this.isFormVisible = true;
    if (this.isSuperUser) { this.fetchAvailableUsers(); }

    // Populate Fields
    this.clientName = item.client_name;

    this.subClientName = item.sub_client_name;
    this.jobRole = item.job_role;
    this.jobDescription = this.htmlToText(item.job_description);

    // 🟢 NEW: Load Skills
    if (item.skills && Array.isArray(item.skills)) {
      this.skills = [...item.skills];
    } else {
      this.skills = [];
    }

    // 🟢 NEW: Load Locations (support both old string[] and new object[] formats)
    if (item.location && Array.isArray(item.location)) {
      this.locations = item.location.map((loc: any) => {
        if (typeof loc === 'string') return { name: loc, lat: null, lng: null };
        return loc;
      });
    } else {
      this.locations = [];
    }

    // each place stays one item (never split on commas)
    this.interviewLocationsList = (item.interview_locations || []).length > 0
      ? item.interview_locations.map((p: any) => ({
          address: p.address, placeId: p.place_id || null,
          lat: p.latitude != null ? Number(p.latitude) : null,
          lng: p.longitude != null ? Number(p.longitude) : null
        }))
      : (item.interview_location ? [{ address: item.interview_location, placeId: null, lat: null, lng: null }] : []);
    this.interviewDate = item.interview_date;
    this.existingFileUrl = item.file_attachment;
    this.originalInterviewDate = item.interview_date || '';

    this.experience = {
      totalMin: item.total_experience_min,
      totalMax: item.total_experience_max,
      relevantMin: item.relevant_experience_min,
      relevantMax: item.relevant_experience_max
    };

    this.salary = {
      min: item.salary_min,
      max: item.salary_max
    };

    this.selectedNoticePeriod = item.notice_period;
    this.selectedGender = item.gender;
    // POPULATE CREATE ASSESSMENT
    this.createAssessment = item.create_assessment || 'No';

    // Populate Table
    if (item.location_details && item.location_details.length > 0) {
      this.additionalDetails = item.location_details.map((loc: any): any => ({
        location: loc.location,
        spoc: loc.spoc_name,
        vacancies: loc.vacancies ? loc.vacancies.toString() : '',
        email: loc.email || '',
        phone: loc.phone_number || '',
        city: loc.city || '',
        district: loc.district || '',
        state: loc.state || '',
        place_id: loc.place_id || ''
      }));
    } else {
      this.additionalDetails = [{ location: '', spoc: '', vacancies: '', email: '', phone: '', city: '', district: '', state: '', place_id: '' }];
    }

    // POPULATE ASSIGNED USERS
    if (item.assigned_users_details) {
      this.selectedAssignees = [...item.assigned_users_details];
    } else {
      this.selectedAssignees = [];
    }
    setTimeout(() => {
      this.onClientChange();
    }, 100);
  }

  downloadCardAsPdf(index: number) {
    // Find the specific card element by the ID we assigned in HTML
    const data = document.getElementById('requirement-card-' + index);

    if (data) {
      html2canvas(data, { scale: 2 }).then(canvas => {
        // High quality image settings
        const imgWidth = 208; // A4 width in mm
        const pageHeight = 295; // A4 height in mm
        const imgHeight = (canvas.height * imgWidth) / canvas.width;
        const imgData = canvas.toDataURL('image/png');

        const pdf = new jsPDF('p', 'mm', 'a4');
        const position = 0;

        pdf.addImage(imgData, 'PNG', 0, position, imgWidth, imgHeight);
        pdf.save('Job-Requirement-' + (index + 1) + '.pdf');
      });
    } else {
      console.error('Could not find element to print');
    }
  }

  // BULK DELETE FUNCTION
  deleteSelectedRequirements() {
    const selectedItems = this.requirementsList.filter(item => item.selected);

    if (selectedItems.length === 0) {
      this.triggerAlert('Please select at least one requirement to delete.', ['OK']);
      return;
    }

    const msg = selectedItems.length === 1
      ? 'Do you want to delete the selected requirement? It moves to the Deleted tab and can be restored.'
      : `Do you want to delete the ${selectedItems.length} selected requirements? They move to the Deleted tab and can be restored.`;
    this.triggerAlert(msg, ['Delete', 'Cancel'], 'deleteBulk');
  }

  // 3. DELETE FROM UI FUNCTIONALITY
  // Removes from the array list only, does not call API
  deleteCardFromUi(index: number) {
    this.pendingDeleteIndex = index;
    this.triggerAlert(
      'Do you want to delete this requirement? It moves to the Deleted tab and can be restored.',
      ['Delete', 'Cancel'],
      'deleteSingle'
    );
  }


  onSubmit() {
    if (this.isSaving) { return; }

    // 1. Reset Validations initially
    this.isClientNameInvalid = false;
    this.isJobRoleInvalid = false;
    this.isInterviewLocationInvalid = false;
    this.isJobDescriptionInvalid = false; // (Existing)

    this.isFileMissing = false; // 🔴 Reset file error

    this.isTotalExpInvalid = false;
    this.isRelevantExpInvalid = false;
    this.isSalaryInvalid = false;
    // this.isInterviewDateInvalid = false;
    this.isNoticePeriodInvalid = false;
    this.isGenderInvalid = false;

    // 2. Perform Validation Checks
    let isValid = true;

    // --- NEW VALIDATION: Mandatory Assign To for Super User ---
    if (this.isSuperUser) {
      if (this.selectedAssignees.length === 0) {
        // You can create a new boolean flag for specific UI error msg if desired,
        // or just rely on the final alert.
        isValid = false;
        // Optional: Add a specific error flag for UI feedback
        // this.isAssignToInvalid = true; 
      }
    }

    // Validate Client Name
    // --- MODIFICATION: Only validate Client Name if NOT a Client User ---
    // --- MANDATORY FILE CHECK ---
    // Logic: 
    // - New Entry: Must have a selectedFile
    // - Edit Entry: Must have a selectedFile OR an existing file on server (existingFileUrl)
    if (!this.selectedFile) {
      if (this.isEditMode && this.existingFileUrl) {
        // Valid: We are editing and keeping the old file
      } else {
        // Invalid: Creating new without file OR Editing where file was removed (if applicable)
        this.isFileMissing = true;
        isValid = false;
      }
    }

    // Validate Job Role
    if (!this.jobRole || this.jobRole.trim() === '') {
      this.isJobRoleInvalid = true;
      isValid = false;
    } else if (this.isJobRoleNumericOnly) {
      // New Check: Block submission if it's only numbers
      isValid = false;
    }

    // Validate Interview Location
    if (this.interviewLocationsList.length === 0) {
      this.isInterviewLocationInvalid = true;
      isValid = false;
    }

    // Validate Job Description (Existing Logic)
    this.validateJobDescription();
    if (this.isJobDescriptionInvalid) {
      isValid = false;
    }

    if (this.experience.totalMin === null || this.experience.totalMax === null) {
      this.isTotalExpInvalid = true;
      isValid = false;
    }

    // 2. Relevant Experience
    if (this.experience.relevantMin === null || this.experience.relevantMax === null) {
      this.isRelevantExpInvalid = true;
      isValid = false;
    }

    // 3. Salary
    if (this.salary.min === null || this.salary.max === null) {
      this.isSalaryInvalid = true;
      isValid = false;
    }

    // 4. Interview Date
    // if (!this.interviewDate) {
    //      this.isInterviewDateInvalid = true;
    //      isValid = false;
    // }

    // 5. Notice Period
    if (!this.selectedNoticePeriod) {
      this.isNoticePeriodInvalid = true;
      isValid = false;
    }

    // 6. Gender
    if (!this.selectedGender) {
      this.isGenderInvalid = true;
      isValid = false;
    }

    // Past dates are refused; an unchanged old date on an edit is kept
    const pastDate = !!this.interviewDate && this.interviewDate < this.minDate
      && this.interviewDate !== (this.isEditMode ? this.originalInterviewDate : '');
    if (pastDate) { isValid = false; }

    this.isLocationMissing = this.locations.length === 0
      && !this.additionalDetails.some(d => (d.location || '').trim());
    if (this.skills.length === 0 || this.isLocationMissing) { isValid = false; }


    // Validate Additional Details (Existing Logic)
    let hasDetailErrors = false;
    this.additionalDetails.forEach((_, index) => {
      this.validateAdditionalDetails(index);
      if (this.additionalDetailsErrors[index]?.email || this.additionalDetailsErrors[index]?.phone) {
        hasDetailErrors = true;
      }
    });

    if (this.errors.totalExpRange || this.errors.minExperience || this.errors.maxExperience) {
      this.triggerAlert('Please correct the experience range errors.', ['OK']);
      return;
    }

    // 3. Stop if Invalid, naming everything that is missing
    if (!isValid || hasDetailErrors) {
      const missing: string[] = [];
      if (this.isFileMissing) { missing.push('Job Description file'); }
      if (this.userType !== 'client' && !this.clientName) { missing.push('Client'); }
      if (this.isJobRoleInvalid || this.isJobRoleNumericOnly) { missing.push('Job Role'); }
      if (this.isTotalExpInvalid) { missing.push('Total Experience'); }
      if (this.isRelevantExpInvalid) { missing.push('Relevant Experience'); }
      if (this.isSalaryInvalid) { missing.push('Salary'); }
      if (this.isNoticePeriodInvalid) { missing.push('Notice Period'); }
      if (this.isGenderInvalid) { missing.push('Gender'); }
      if (this.isInterviewLocationInvalid) { missing.push('Interview Location'); }
      if (pastDate) { missing.push('Interview Date (cannot be in the past)'); }
      if (this.skills.length === 0) { missing.push('Mandatory Skills'); }
      if (this.isLocationMissing) { missing.push('Locations'); }
      if (this.isSuperUser && this.selectedAssignees.length === 0) { missing.push('Assign To'); }
      if (this.isJobDescriptionInvalid) { missing.push('Job Description'); }
      if (hasDetailErrors) { missing.push('SPOC email or phone'); }
      this.triggerAlert(missing.length
        ? 'Please complete these fields:\n\n' + missing.map(m => '- ' + m).join('\n')
        : 'Please fill in all required fields marked with *.', ['OK']);
      return;
    }

    // --- Build the FormData object ---
    const formData = new FormData();
    // --- MODIFICATION: Only append Client Name if NOT a Client User ---
    // If it IS a client, we send nothing for these fields. 
    // The Backend will auto-fill 'client_name' from the User Profile.
    if (this.userType !== 'client') {
      formData.append('client_name', this.clientName);
      formData.append('sub_client_name', this.subClientName || '');
    }
    formData.append('job_role', this.jobRole);
    if (!this.isEditMode) {
      formData.append('source', 'External');
    }
    formData.append('total_experience_min', (this.experience.totalMin || 0).toString());
    formData.append('total_experience_max', (this.experience.totalMax || 0).toString());
    formData.append('relevant_experience_min', (this.experience.relevantMin || 0).toString());
    formData.append('relevant_experience_max', (this.experience.relevantMax || 0).toString());
    formData.append('salary_min', (this.salary.min || 0).toString());
    formData.append('salary_max', (this.salary.max || 0).toString());
    formData.append('notice_period', this.selectedNoticePeriod || '');
    formData.append('gender', this.selectedGender || '');
    // Append the new field
    formData.append('create_assessment', this.createAssessment);
    formData.append('interview_locations', JSON.stringify(this.interviewLocationsList.map(l => ({
      address: l.address, placeId: l.placeId, lat: l.lat, lng: l.lng
    }))));
    if (this.interviewDate) {
      formData.append('interview_date', this.interviewDate);
    }
    formData.append('job_description', this.jobDescription);

    // 🟢 NEW: Append Skills Array as JSON String
    formData.append('skills', JSON.stringify(this.skills));

    // 🟢 NEW: Append Location Array as JSON String
    formData.append('location', JSON.stringify(this.locations));

    if (this.selectedFile) {
      formData.append('file_attachment', this.selectedFile, this.selectedFile.name);
    }

    // =================================================================
    // === MODIFIED LOGIC: ONLY APPEND 'assigned_users' FOR SUPERUSER ===
    // =================================================================
    if (this.isSuperUser) {
      // Since validation passed, we know length > 0
      this.selectedAssignees.forEach(user => {
        formData.append('assigned_users', user.user_id);
      });
    }
    // For non-superusers, the 'assigned_users' field is never added to formData.
    // When editing, this means the backend will not touch the existing assignments.
    // When creating, the backend will leave the assignments empty.
    // =================================================================


    const validLocationDetails = this.additionalDetails
      .filter(d => d.location.trim() || d.spoc.trim() || d.vacancies.trim() || d.email.trim() || d.phone.trim())
      .map(d => ({
        location: d.location,
        spoc_name: d.spoc,
        email: d.email,
        phone_number: d.phone,
        place_id: d.place_id || null,
        vacancies: parseInt(d.vacancies, 10) || null
      }));
    if (validLocationDetails.length > 0) {
      formData.append('location_details', JSON.stringify(validLocationDetails));
    }

    // --- API Call Logic ---
    if (this.isEditMode && this.currentRequirementId) {
      // Handle UPDATE
      this.isSaving = true;
      this.adbService.updateRequirement(this.currentRequirementId, formData).pipe(finalize(() => this.isSaving = false)).subscribe({
        next: (response) => {
          this.triggerAlert('Requirement updated successfully!', ['OK']);
          this.onCancel();
          this.fetchRequirements();
        },
        error: (err) => {
          const errorMessage = this.parseErrorResponse(err);
          this.triggerAlert(errorMessage, ['OK']);
        }
      });
    } else {
      // Handle CREATE
      this.isSaving = true;
      this.adbService.createRequirement(formData).pipe(finalize(() => this.isSaving = false)).subscribe({
        next: (response) => {
          this.triggerAlert('Requirement created successfully!', ['OK']);
          this.onCancel();
          this.fetchRequirements();
        },
        error: (err) => {
          const errorMessage = this.parseErrorResponse(err);
          this.triggerAlert(errorMessage, ['OK']);
        }
      });
    }
  }
  // 4. UPDATE onCancel Function
  onCancel() {
    this.detailRequest?.unsubscribe();  // a late answer must not replace a form opened since
    this.isFileMissing = false;
    this.isFormVisible = false; // Hide the modal
    this.isEditMode = false;
    this.currentRequirementId = null;
    this.fileUploadError = null;
    this.existingFileUrl = null;
    this.selectedFile = null;

    // Reset all form fields
    this.clientName = '';
    this.subClientName = '';
    this.jobRole = '';
    this.isJobRoleNumericOnly = false;
    this.interviewLocation = '';
    this.interviewLocationsList = [];
    this.interviewLocationSuggestions = [];
    this.showInterviewLocationSuggestions = false;
    this.interviewDate = '';
    this.jobDescription = '';
    this.experience = { totalMin: null, totalMax: null, relevantMin: null, relevantMax: null };
    this.salary = { min: null, max: null };
    this.selectedNoticePeriod = '';
    this.selectedGender = '';
    this.additionalDetails = [{ location: '', spoc: '', vacancies: '', email: '', phone: '', city: '', district: '', state: '', place_id: '' }];
    this.selectedAssignees = [];
    this.userSearchText = '';

    // 🟢 NEW: Clear skills and locations on cancel
    this.skills = [];
    this.locations = [];

    // Reset validation errors
    this.isJobDescriptionInvalid = false;
    this.salaryErrors.rangeError = false;
    this.errors = { minExperience: false, maxExperience: false, totalExpRange: false };

    this.isClientNameInvalid = false;
    this.isJobRoleInvalid = false;
    this.isInterviewLocationInvalid = false;

    this.isTotalExpInvalid = false;
    this.isRelevantExpInvalid = false;
    this.isSalaryInvalid = false;
    this.isInterviewDateInvalid = false;
    this.isNoticePeriodInvalid = false;
    this.isGenderInvalid = false;

    this.createAssessment = 'No';
    this.isAssessmentDropdownOpen = false;

  }

  showAddForm() {
    // 1. Clear any existing data first (reuses your Cancel logic to reset fields)
    this.onCancel();

    // 2. Ensure we are explicitly in "Create" mode, not "Edit" mode
    this.isEditMode = false;
    this.currentRequirementId = null;

    // 3. Show the Form (Hide Listing)
    this.showListing = false;
    this.isFormVisible = true;
    if (this.isSuperUser) { this.fetchAvailableUsers(); }
  }


  // --- FETCH LISTING LOGIC ---
  fetchRequirements(page: number = 1) {
    this.listRequest?.unsubscribe();  // a slow earlier answer must not overwrite this one
    this.isLoading = true;
    this.loadError = null;
    
    // Also refresh statistics when fetching requirements
    this.fetchStatistics();

    this.isAllSelected = false;  // a new page or tab starts with nothing ticked
    const f = this.filterForm.value;
    const filters = { client: f.client_name, location: f.location, skills: f.description, role: f.role };
    this.listRequest = this.adbService.getRequirements(page, this.activeTab, this.searchQuery, filters, this.currentSort).pipe(
      finalize(() => {
        this.isLoading = false;
      })
    ).subscribe({
      next: (response: any) => {
        try {
          this.currentPage = page;  // the pager moves only when the rows have
          // Handle paginated response from DRF
          const data = response.results || response;
          this.totalCount = response.count ?? data.length;
          this.totalPages = Math.max(1, Math.ceil(this.totalCount / 30));
          this.nextPageUrl = response.next;
          this.prevPageUrl = response.previous;

          const processedData = data
            .map((item: any) => ({
              ...item,
              selected: false,
              isExpanded: false
            }));

          this.masterRequirements = processedData;
          this.requirementsList = processedData;
        } catch (e) {
          console.error("Error processing requirements data:", e);
        }
      },
      error: (err) => {
        console.error("Failed to fetch requirements:", err);
        this.failedPage = page;
        this.loadError = this.masterRequirements.length
          ? 'The list could not be loaded. The rows shown may be out of date.'
          : 'The list could not be loaded. Check your connection and try again.';
      }
    });
  }

  /** The interview location, or the job locations when no interview location was recorded. */
  displayLocation(item: any): string {
    if (!item) { return ''; }
    if (item.interview_location) { return item.interview_location; }
    const places = (item.location || []).map((l: any) => typeof l === 'string' ? l : l.name);
    return places.filter(Boolean).join(' | ');
  }

  isHtml(text: string): boolean {
    return /<\/?(a|p|br|b|i|u|ul|ol|li|div|strong|em|span|h[1-6]|table|thead|tbody|tr|th|td)\b[^>]*>/i.test(text || '');
  }

  /** Formatted descriptions are edited as plain text. */
  private htmlToText(text: string): string {
    if (!this.isHtml(text)) { return text || ''; }
    const marked = text
      .replace(/<li\b[^>]*>/gi, '• ')
      .replace(/<br\s*\/?>|<\/(p|li|div|h[1-6]|ul|ol)>/gi, '$&\n');
    const doc = new DOMParser().parseFromString(marked, 'text/html');  // parsed, never executed
    return (doc.body.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
  }

  downloadJd(id: number): void {
    this.adbService.getRequirementFile(id).subscribe({
      next: file => {
        const link = document.createElement('a');
        link.href = file.url;
        link.target = '_blank';
        link.rel = 'noopener';
        link.download = file.name;
        link.click();
      },
      error: () => this.triggerAlert('The file could not be opened. Please try again.', ['OK'])
    });
  }

  onFileDrop(event: DragEvent): void {
    event.preventDefault();
    const file = event.dataTransfer?.files?.[0];
    if (file) { this.onFileSelected({ target: { files: [file], value: '' } }); }
  }

  /** Number boxes: no exponents or signs ("1e3", "-4"). */
  blockNonNumber(event: KeyboardEvent): void {
    if (['e', 'E', '+', '-'].includes(event.key)) { event.preventDefault(); }
  }

  blockNonNumberPaste(event: ClipboardEvent): void {
    const text = (event.clipboardData?.getData('text') || '').trim();
    if (!/^\d+(\.\d+)?$/.test(text)) { event.preventDefault(); }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.showAlert) { return; }
    if (this.showDetailsModal) { this.closeDetailsModal(); return; }
    const open = (this.requirementsList || []).filter(r => r.showStatusDropdown);
    if (open.length) { open.forEach(r => r.showStatusDropdown = false); return; }
    if (this.isFormVisible) { this.onCancel(); }
  }

  @HostListener('document:click')
  onDocumentClick(): void {
    (this.requirementsList || []).forEach(r => r.showStatusDropdown = false);
  }

  trackByRequirement(index: number, item: any): number {
    return item.id;
  }


  // 3. Filter Panel Toggles
  toggleFilterPanel(): void {
    this.isFilterPanelVisible = !this.isFilterPanelVisible;
  }

  clearFilters(): void {
    this.filterForm.reset({ client_name: '', location: '', description: '', ctc: '', role: '' });
    this.searchQuery = '';
    this.bulkStatusSelected = '';
    this.isFilterPanelVisible = false;
    this.fetchRequirements(1);
  }

  applyFiltersFromPanel(): void {
    this.isFilterPanelVisible = false;
    this.fetchRequirements(1);
  }

  /** True when a search or filter narrows the list, so an empty result offers "Clear Filters". */
  get hasActiveFilters(): boolean {
    return !!this.searchQuery.trim() || this.getActiveFilterChips().length > 0;
  }

  // 5. Sort Change Event
  sortRequirementsChange(event: Event): void {
    this.currentSort = (event.target as HTMLSelectElement).value;
    this.fetchRequirements(1);
  }
  toggleDescription(item: any) {
    item.isExpanded = !item.isExpanded;
  }
  // 3. ADD THIS FUNCTION (For the "Select All" checkbox)
  toggleSelectAll() {
    // Loop through all items and set their selected state to match the master checkbox
    if (this.requirementsList) {
      for (const item of this.requirementsList) {
        item.selected = this.isAllSelected;
      }
    }
  }

  // 4. ADD THIS FUNCTION (For individual checkboxes)
  checkIfAllSelected() {
    if (this.requirementsList && this.requirementsList.length > 0) {
      // If every single item is selected, set master checkbox to true. Otherwise false.
      this.isAllSelected = this.requirementsList.every(item => item.selected);
    } else {
      this.isAllSelected = false;
    }
  }
  triggerAlert(message: string, buttons: string[], action: string = '') {
    this.alertMessage = message;
    this.alertButtons = buttons;
    this.pendingAction = action;
    this.showAlert = true;
  }

  onAlertButtonClick(button: string) {
    const btn = button.toLowerCase();

    // HANDLE "YES" ACTIONS
    if (btn === 'yes' || btn === 'delete') {
      if (this.pendingAction === 'deleteSingle' && this.pendingDeleteIndex !== null) {
        this.executeSingleDelete(this.pendingDeleteIndex);
      }
      else if (this.pendingAction === 'deleteBulk') {
        this.executeBulkDelete();
      }
    }
    // CLOSE ALERT
    this.closeAlert();
  }

  closeAlert() {
    this.showAlert = false;
    this.pendingAction = '';
    this.pendingDeleteIndex = null;
  }

  // Logic for Single Delete (Called by Alert)
  executeSingleDelete(index: number) {
    const itemToDelete = this.requirementsList[index];
    this.adbService.deleteRequirement(itemToDelete.id).subscribe({
      next: () => {
        this.triggerAlert('Requirement deleted. You can find it in the Deleted tab.', ['OK']);
        this.reloadAfterRemoving(1);
      },
      error: (err) => this.triggerAlert(this.parseErrorResponse(err), ['OK'])
    });
  }

  // Logic for Bulk Delete (Called by Alert): every selected row is tried, none stops the others
  executeBulkDelete() {
    const selectedItems = this.requirementsList.filter(item => item.selected);
    const requests = selectedItems.map(item =>
      this.adbService.deleteRequirement(item.id).pipe(
        map(() => true),
        catchError(() => of(false))
      )
    );

    forkJoin(requests).subscribe(results => {
      const done = results.filter(Boolean).length;
      this.isAllSelected = false;
      if (done === selectedItems.length) {
        this.triggerAlert(`${done} requirement(s) deleted. You can find them in the Deleted tab.`, ['OK']);
      } else {
        this.triggerAlert(`${done} of ${selectedItems.length} requirements were deleted. The rest could not be deleted. Please try again.`, ['OK']);
      }
      this.reloadAfterRemoving(done);
    });
  }

  private reloadAfterRemoving(count: number): void {
    const onlyThoseOnPage = this.requirementsList.length <= count;
    this.fetchRequirements(onlyThoseOnPage && this.currentPage > 1 ? this.currentPage - 1 : this.currentPage);
  }

  // Deleted tab: bring a requirement back (it returns as On-hold)
  restoreRequirement(item: any): void {
    this.adbService.restoreRequirement(item.id).subscribe({
      next: () => {
        this.triggerAlert('Requirement restored. It is On-hold until you set it to Active.', ['OK']);
        this.reloadAfterRemoving(1);
      },
      error: (err) => this.triggerAlert(this.parseErrorResponse(err), ['OK'])
    });
  }

  navigateToAts(id: number): void {
    if (id) {
      // Navigates to the original ATS workflow page
      this.router.navigate(['/recruiter-workflow-ats', id]);
    } else {
      console.error('Requirement ID is missing, cannot navigate to ATS.');
    }
  }

  // --- 3. LOCATION SEARCH SUGGESTION ---


  selectLocation(loc: any) {
    this.interviewLocation = loc.display_name.split(',')[0]; // Take city name
    this.showLocationSuggestions = false;
  }

  // --- 4. ADDITIONAL DETAILS (EMAIL/PHONE VALIDATION) ---

  // Regex patterns
  emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,4}$/;
  phoneRegex = /^[0-9]{10}$/; // Simple 10 digit validation

  validateSpocPhone(index: number, event: any) {
    const input = event.target as HTMLInputElement;
    let cleanValue = input.value.replace(/[^0-9]/g, '');
    if (cleanValue.length > 10) {
      cleanValue = cleanValue.slice(0, 10);
    }
    input.value = cleanValue;
    this.additionalDetails[index].phone = cleanValue;
    this.validateAdditionalDetails(index);
  }

  validateAdditionalDetails(index: number) {
    // Initialize error object for this index if not exists
    if (!this.additionalDetailsErrors[index]) {
      this.additionalDetailsErrors[index] = { email: '', phone: '' };
    }

    const currentItem = this.additionalDetails[index];
    const errors = this.additionalDetailsErrors[index];

    // 1. Email Format
    if (currentItem.email && !this.emailRegex.test(currentItem.email)) {
      errors.email = 'Invalid email format';
    } else {
      errors.email = '';
    }

    // 2. Phone Format
    if (currentItem.phone && !this.phoneRegex.test(currentItem.phone)) {
      errors.phone = 'Phone must be 10 digits';
    } else {
      errors.phone = '';
    }

    // 3. Duplicate Check (Check against other items in the array)
    const allEmails = this.additionalDetails.map(d => d.email).filter(e => e);
    const allPhones = this.additionalDetails.map(d => d.phone).filter(p => p);

    // Check Duplicate Email
    if (currentItem.email && allEmails.indexOf(currentItem.email) !== allEmails.lastIndexOf(currentItem.email)) {
      errors.email = 'Duplicate Email in list';
    }

    // Check Duplicate Phone
    if (currentItem.phone && allPhones.indexOf(currentItem.phone) !== allPhones.lastIndexOf(currentItem.phone)) {
      errors.phone = 'Duplicate Phone in list';
    }
  }

  isExportingRequirements: boolean = false;

  exportRequirementsData(): void {
    if (!this.isSuperUser) return;
    this.isExportingRequirements = true;
    this.superAdminService.exportRequirements().subscribe({
      next: (blob: Blob) => {
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'requirements_export.zip';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
        this.isExportingRequirements = false;
        this.triggerAlert('Export completed successfully.', ['OK']);
      },
      error: (err) => {
        console.error('Export error:', err);
        this.isExportingRequirements = false;
        this.triggerAlert('Failed to export requirements data.', ['OK']);
      }
    });
  }

  getPageNumbers(): number[] {
    const pages: number[] = [];
    const maxVisible = 5;
    let start = Math.max(1, this.currentPage - Math.floor(maxVisible / 2));
    let end = Math.min(this.totalPages, start + maxVisible - 1);
    if (end - start + 1 < maxVisible) {
      start = Math.max(1, end - maxVisible + 1);
    }
    for (let i = start; i <= end; i++) {
      pages.push(i);
    }
    return pages;
  }

}
