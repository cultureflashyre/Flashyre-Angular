import { Component, OnInit, NgZone, OnDestroy, AfterViewInit, HostListener } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule, ActivatedRoute, Router } from '@angular/router';
import { Title, Meta } from '@angular/platform-browser';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule, AbstractControl, ValidationErrors, FormsModule, FormArray, FormControl } from '@angular/forms';
import { RecruiterSidebarComponent } from '../../components/recruiter-sidebar/recruiter-sidebar.component';
import { RecruiterWorkflowCandidateService, Candidate, RegisteredUser, RatingCriteria, RatingScore, CandidateRating, IntakePerson, IntakeSummary, IntakeUpdateResult } from '../../services/recruiter-workflow-candidate.service';
import { PersonBadgesComponent, missingFieldLabel } from '../../components/person-badges/person-badges.component';
import { IntakeDrawerComponent } from '../../components/intake-drawer/intake-drawer.component';
import { PersonDetailCardComponent } from '../../components/person-detail-card/person-detail-card.component';
import { HttpErrorResponse } from '@angular/common/http';
import { forkJoin, Subject, of, Observable, Subscription, timer } from 'rxjs';
import { catchError, debounceTime, distinctUntilChanged, switchMap, tap, takeWhile } from 'rxjs/operators';
import { RelativeDatePipe } from '../../pipe/relative-date.pipe';
import { AlertMessageComponent } from '../../components/alert-message/alert-message.component';
import { AdbRequirementService } from '../../services/adb-requirement.service';
import { Loader } from '@googlemaps/js-api-loader';
import { environment } from 'src/environments/environment';
import { PollingService } from '../../services/polling.service'; // Import Polling Service
import { SuperAdminService } from '../../services/super-admin.service';
import { AtsPipelineEventService, AtsPipelineEvent } from '../../services/ats-pipeline-event.service';

// Custom Validators
// An empty optional number ('' / null / undefined / NaN) must never fail a cross-field check.
function hasNumber(value: any): boolean {
  return value !== null && value !== undefined && String(value).trim() !== '' && !isNaN(parseFloat(value));
}

export function minMaxValidator(minControlName: string, maxControlName: string) {
  return (formGroup: AbstractControl): ValidationErrors | null => {
    const minControl = formGroup.get(minControlName);
    const maxControl = formGroup.get(maxControlName);

    if (minControl && maxControl && hasNumber(minControl.value) && hasNumber(maxControl.value)) {
      const minVal = parseFloat(minControl.value);
      const maxVal = parseFloat(maxControl.value);

      if (minVal > maxVal) {
        maxControl.setErrors({ ...maxControl.errors, minGreaterThanMax: true });
        return { minGreaterThanMax: true };
      } else {
        if (maxControl.errors && maxControl.errors['minGreaterThanMax']) {
          delete maxControl.errors['minGreaterThanMax'];
          if (Object.keys(maxControl.errors).length === 0) {
            maxControl.setErrors(null);
          }
        }
      }
    }
    return null;
  };
}

export function relevantVsTotalValidator(group: AbstractControl): ValidationErrors | null {
  const totalMax = group.get('total_experience_max');
  const relevantMax = group.get('relevant_experience_max');

  if (totalMax && relevantMax && totalMax.value != null && relevantMax.value != null) {
    const totalVal = parseFloat(totalMax.value);
    const relevantVal = parseFloat(relevantMax.value);

    if (relevantVal > totalVal) {
      relevantMax.setErrors({ ...relevantMax.errors, relevantExceedsTotal: true });
      return { relevantExceedsTotal: true };
    } else {
      if (relevantMax.errors && relevantMax.errors['relevantExceedsTotal']) {
        delete relevantMax.errors['relevantExceedsTotal'];
        if (Object.keys(relevantMax.errors).length === 0) {
          relevantMax.setErrors(null);
        }
      }
    }
  }
  return null;
}

import { NotificationBellComponent } from '../../components/notification-bell/notification-bell.component';

@Component({
  standalone: true,
  selector: 'recruiter-workflow-candidate',
  templateUrl: 'recruiter-workflow-candidate.component.html',
  styleUrls: ['recruiter-workflow-candidate.component.css'],
  imports: [
    CommonModule,
    RouterModule,
    ReactiveFormsModule,
    FormsModule,
    RecruiterSidebarComponent,
    RelativeDatePipe,
    AlertMessageComponent,
    NotificationBellComponent,
    PersonBadgesComponent,
    IntakeDrawerComponent,
    PersonDetailCardComponent
  ]
})
export class RecruiterWorkflowCandidate implements OnInit, OnDestroy, AfterViewInit {

  // --- TAB STATE MANAGEMENT ---
  activeTab: 'sourced' | 'registered' | 'needs_info' = 'sourced';

  // --- NEEDS INFO (people still missing mandatory fields) ---
  /** Rows of the Needs info tab: inbox people and candidates that are still missing fields (see `kind`). */
  intakePeople: any[] = [];
  intakeSummary: IntakeSummary | null = null;
  isIntakeLoading = false;
  hasIntakeLoaded = false;
  intakePage = 1;
  intakeTotal = 0;
  intakePages = 1;
  intakeMissingFilter = '';
  intakeUnverifiedOnly = false;
  /** The person in the read-only detail card (name click). A candidate or a Needs info person. */
  detailPerson: any | null = null;
  /** The person in the complete-profile sidebar (Needs info badge, Complete profile, edit of an incomplete person). */
  sidebarPerson: any | null = null;
  /** The `?person=` deep link last acted on, so a later query change does not reopen a closed card. */
  private handledPersonLink = '';
  readonly missingFieldChoices = ['first_name', 'last_name', 'phone', 'email', 'skills', 'education', 'preferred_location'];
  missingFieldLabel = missingFieldLabel;
  currentUserId = '';
  isAdminUser = false;
  private intakeSearch$ = new Subject<void>();
  private sourcedSearch$ = new Subject<void>();
  /** Order of the lists by date added; the server sorts so it holds across pages. */
  serverSort: 'newest' | 'oldest' = 'newest';
  registeredCandidates: RegisteredUser[] = [];
  displayRegisteredCandidates: RegisteredUser[] = [];

  // --- General State ---
  showFileError = false;
  isParsingResume = false;
  stagingId: number | null = null;
  isSuperUser: boolean = false;
  isRecruiterUser: boolean = false;

  // --- Loading States ---
  isPageLoading: boolean = true;
  isSourcedLoading: boolean = true;
  isRegisteredLoading: boolean = false;
  hasSourcedLoaded: boolean = false;
  hasRegisteredLoaded: boolean = false;
  isActionLoading: boolean = false;

  // --- Form Properties ---
  candidateForm!: FormGroup;
  isSubmitting = false;
  submissionSuccess = false;
  submissionError = '';
  formVisible = false;
  editingCandidateId: number | null = null;
  formSource: string = 'Naukri';

  // --- Source Selection Modal ---
  showSourceModal = false;
  selectedSourceStr = 'Naukri';
  availableSources = ['Naukri', 'LinkedIn', 'Indeed', 'Apna', 'foundit', 'shine', 'WorkIndia', 'QuikrJobs', 'Freshersworld', 'Internshala', 'External'];

  // --- Alert State ---
  isAlertVisible = false;
  alertMessage = '';
  alertButtons: string[] = [];
  private pendingAction: (() => void) | null = null;
  private isSuccessAlert = false;

  // --- File Management ---
  selectedFile: File | null = null;
  selectedFileName = '';

  // --- Sourced Candidates Data ---
  masterCandidates: Candidate[] = [];
  displayCandidates: Candidate[] = [];

  // --- Placement Cooldown State ---
  cooldownMonths: number = 6;

  isRecentlyPlaced(candidate: any): boolean {
    if (!candidate || !candidate.placement_at) return false;
    const placedDate = new Date(candidate.placement_at);
    if (isNaN(placedDate.getTime())) return false;
    const cooldownMs = this.cooldownMonths * 30 * 24 * 60 * 60 * 1000;
    return (Date.now() - placedDate.getTime()) < cooldownMs;
  }

  // --- Active Pipeline Popover State ---
  activePipelinePopoverCandidateId: number | null = null;

  togglePipelinePopover(candidateId: number | undefined, event?: Event): void {
    if (event) {
      event.stopPropagation();
    }
    if (!candidateId) return;
    if (this.activePipelinePopoverCandidateId === candidateId) {
      this.activePipelinePopoverCandidateId = null;
    } else {
      this.activePipelinePopoverCandidateId = candidateId;
    }
  }

  closePipelinePopover(): void {
    this.activePipelinePopoverCandidateId = null;
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (this.activePipelinePopoverCandidateId !== null) {
      const target = event.target as HTMLElement;
      if (!target.closest('.pipeline-popover-menu') && !target.closest('.pipeline-trigger-btn')) {
        this.activePipelinePopoverCandidateId = null;
      }
    }
  }

  getStageClass(stage: string | undefined | null): string {
    if (!stage) return 'stage-default';
    const s = stage.toLowerCase();
    if (s === 'hired') return 'stage-hired';
    if (s === 'offer') return 'stage-offer';
    if (s === 'interview') return 'stage-interview';
    if (s === 'submission') return 'stage-submission';
    if (s === 'screening') return 'stage-screening';
    if (s === 'sourced') return 'stage-sourced';
    if (s === 'rejected') return 'stage-rejected';
    return 'stage-default';
  }

  getLeadPipeline(candidate: Candidate): any {
    if (candidate.lead_pipeline && candidate.lead_pipeline.stage) return candidate.lead_pipeline;
    if (candidate.active_applications && candidate.active_applications.length > 0) {
      const priorityMap: { [key: string]: number } = {
        'Hired': 7, 'Offer': 6, 'Interview': 5, 'Submission': 4, 'Screening': 3, 'Sourced': 2, 'Rejected': 1
      };
      const validApps = candidate.active_applications.filter(a => a && a.stage);
      if (validApps.length > 0) {
        return [...validApps].sort((a, b) => (priorityMap[b.stage] || 0) - (priorityMap[a.stage] || 0))[0];
      }
    }
    return null;
  }

  // --- List Management ---
  isAllSelected = false;
  isDeleting = false;
  currentSort = 'none';

  // --- Filter Panel ---
  isFilterPanelVisible = false;
  filterForm!: FormGroup;

  // --- Search ---
  searchQuery: string = '';

  // --- Rating Filters ---
  allRatingCriteria: any[] = [];
  filteredRatingCriteria: any[] = [];
  selectedFilterCategory: string = '';
  filterOverallRating: string = '';
  filterUnrated: boolean = false;

  selectedFilterCriterionKey: string = '';
  selectedFilterScore: string = '';
  activeCriteriaFilters: { key: string, label: string, minScore: number }[] = [];

  // --- Skills ---
  skills: string[] = [];

  // --- Workflow Modal ---
  showWorkflowModal = false;
  selectedCandidateCount = 0;
  availableJobs: any[] = [];
  selectedJobId: number | null = null;

  // --- Rating Modal State ---
  showRatingModal = false;
  ratingCandidate: any = null;
  ratingCriteria: RatingCriteria[] = [];
  candidateRatings: CandidateRating[] = [];
  selectedRatingCategory = 'Technical-IT';
  ratingNotes = '';
  criteriaScores: { [key: string]: number } = {};
  selectedRatingJobId: number | null = null;
  ratingCategories = [
    { value: 'Technical-IT', label: 'Technical - IT' },
    { value: 'Technical-NonIT', label: 'Technical - Non-IT' },
    { value: 'Non-Technical', label: 'Non-Technical' }
  ];

  readonly DEFAULT_CRITERIA_BY_CATEGORY: { [category: string]: RatingCriteria[] } = {
    'Technical-IT': [
      { id: 1, category: 'Technical-IT', criterion_key: 'coding_knowledge', criterion_label: 'Coding Knowledge', label_preset: 'standard', display_order: 1, is_active: true },
      { id: 2, category: 'Technical-IT', criterion_key: 'problem_solving', criterion_label: 'Problem Solving', label_preset: 'standard', display_order: 2, is_active: true },
      { id: 3, category: 'Technical-IT', criterion_key: 'system_design', criterion_label: 'System Design', label_preset: 'standard', display_order: 3, is_active: true },
      { id: 4, category: 'Technical-IT', criterion_key: 'tech_stack_familiarity', criterion_label: 'Tech Stack Familiarity', label_preset: 'standard', display_order: 4, is_active: true },
      { id: 5, category: 'Technical-IT', criterion_key: 'communication', criterion_label: 'Communication', label_preset: 'communication', display_order: 5, is_active: true }
    ],
    'Technical-NonIT': [
      { id: 6, category: 'Technical-NonIT', criterion_key: 'domain_knowledge', criterion_label: 'Domain Knowledge', label_preset: 'standard', display_order: 1, is_active: true },
      { id: 7, category: 'Technical-NonIT', criterion_key: 'analytical_thinking', criterion_label: 'Analytical Thinking', label_preset: 'standard', display_order: 2, is_active: true },
      { id: 8, category: 'Technical-NonIT', criterion_key: 'practical_application', criterion_label: 'Practical Application', label_preset: 'standard', display_order: 3, is_active: true },
      { id: 9, category: 'Technical-NonIT', criterion_key: 'safety_compliance', criterion_label: 'Safety & Compliance', label_preset: 'standard', display_order: 4, is_active: true },
      { id: 10, category: 'Technical-NonIT', criterion_key: 'communication', criterion_label: 'Communication', label_preset: 'communication', display_order: 5, is_active: true }
    ],
    'Non-Technical': [
      { id: 11, category: 'Non-Technical', criterion_key: 'communication_fluency', criterion_label: 'Communication Fluency', label_preset: 'communication', display_order: 1, is_active: true },
      { id: 12, category: 'Non-Technical', criterion_key: 'accent_neutrality', criterion_label: 'Accent Neutrality', label_preset: 'standard', display_order: 2, is_active: true },
      { id: 13, category: 'Non-Technical', criterion_key: 'empathy_composure', criterion_label: 'Empathy & Composure', label_preset: 'standard', display_order: 3, is_active: true },
      { id: 14, category: 'Non-Technical', criterion_key: 'grammar_vocabulary', criterion_label: 'Grammar & Vocabulary', label_preset: 'standard', display_order: 4, is_active: true },
      { id: 15, category: 'Non-Technical', criterion_key: 'customer_orientation', criterion_label: 'Customer Orientation', label_preset: 'standard', display_order: 5, is_active: true }
    ]
  };

  getAllDefaultCriteria(): RatingCriteria[] {
    const list: RatingCriteria[] = [];
    Object.values(this.DEFAULT_CRITERIA_BY_CATEGORY).forEach(arr => list.push(...arr));
    return list;
  }

  // --- Dropdown Choices ---
  genderChoices = ['Male', 'Female', 'Others'];
  noticePeriodChoices = ['Immediate', 'Less than 15 Days', 'Less than 30 Days', 'Less than 60 Days', 'Less than 90 days'];
  ctcChoices = ['Fresher', '1 LPA - 3 LPA', '4 LPA - 6 LPA', '7 LPA - 10 LPA', '11 LPA - 15 LPA', '16 LPA - 20 LPA', '21 LPA - 25 LPA', '26 LPA - 30 LPA', '30 LPA+'];

  // --- Google Maps ---
  private readonly googleMapsApiKey: string = environment.googleMapsApiKey;
  private loader: Loader;
  private placesService: google.maps.places.AutocompleteService | undefined;
  private sessionToken: google.maps.places.AutocompleteSessionToken | undefined;
  private google: any;

  private preferredInput$ = new Subject<string>();
  private currentInput$ = new Subject<string>();

  preferredSuggestions: google.maps.places.AutocompletePrediction[] = [];
  currentSuggestions: google.maps.places.AutocompletePrediction[] = [];
  showPreferredSuggestions = false;
  showCurrentSuggestions = false;

  preferredLocationsList: any[] = [];
  currentLocationsList: any[] = [];

  private subscriptions = new Subscription();

  // --- Pagination Properties ---
  currentPage: number = 1;
  totalCount: number = 0;
  totalPages: number = 1;
  nextPageUrl: string | null = null;
  prevPageUrl: string | null = null;

  // --- Structured Location Fields (from Google Places) ---
  selectedCity: string = '';
  selectedState: string = '';
  selectedPlaceId: string = '';

  formIdFilter: string | null = null;
  /** Switch in the filter panel: include suggested skills and "mentioned in resume" matches (on by default). */
  includeSuggested = true;
  private loadedSkills = '|true';
  statisticsData: any = null;

  constructor(
    private title: Title,
    private meta: Meta,
    private fb: FormBuilder,
    private ngZone: NgZone,
    private candidateService: RecruiterWorkflowCandidateService,
    private adbRequirementService: AdbRequirementService,
    private pollingService: PollingService, // Inject Polling Service
    private superAdminService: SuperAdminService,
    private atsPipelineEventService: AtsPipelineEventService,
    private route: ActivatedRoute,
    private router: Router
  ) {
    this.title.setTitle('Recruiter-Workflow-Candidate - Flashyre');
    this.initializeForm();
    this.initializeFilterForm();

    this.loader = new Loader({
      apiKey: this.googleMapsApiKey,
      version: 'weekly',
      libraries: ['places']
    });
  }

  ngOnInit(): void {
    this.isSuperUser = localStorage.getItem('isSuperUser') === 'true';
    this.isRecruiterUser = localStorage.getItem('userType') === 'recruiter';
    this.isAdminUser = this.isSuperUser || localStorage.getItem('userType') === 'admin';
    this.currentUserId = String(localStorage.getItem('user_id') || localStorage.getItem('userId') || '');
    this.subscriptions.add(this.intakeSearch$.pipe(debounceTime(300)).subscribe(() => this.loadIntake(1)));
    this.subscriptions.add(this.sourcedSearch$.pipe(debounceTime(300)).subscribe(() => this.loadCandidates(1)));
    this.loadIntakeSummary();

    // Subscribe to query parameters to detect if form_id is passed as a filter
    this.subscriptions.add(
      this.route.queryParams.subscribe(params => {
        this.formIdFilter = params['form_id'] || null;
        if (params['tab'] === 'needs_info' && this.activeTab !== 'needs_info') {
          this.setActiveTab('needs_info');   // deep link from the bulk import results step
        }
        this.applyPersonLink(params);
        if (params['search']) {
          this.searchQuery = params['search'];
        }
        this.loadCandidates();
      })
    );

    this.setupLocationAutocomplete();
    this.loadPlatformSettings();

    // Fetch all rating criteria for the filter dropdown
    this.candidateService.getRatingCriteria().subscribe({
      next: (res: any) => {
        const criteriaList = Array.isArray(res) && res.length > 0 ? res : this.getAllDefaultCriteria();
        this.allRatingCriteria = criteriaList;
        this.onFilterCategoryChange();
      },
      error: (err) => {
        console.error("Failed to load rating criteria, using defaults", err);
        this.allRatingCriteria = this.getAllDefaultCriteria();
        this.onFilterCategoryChange();
      }
    });

    // Real-time ATS pipeline sync via Firebase Firestore
    const currentUserId = String(localStorage.getItem('user_id') || localStorage.getItem('userId') || '').trim();
    if (currentUserId) {
      this.atsPipelineEventService.startListening(currentUserId);
      this.subscriptions.add(
        this.atsPipelineEventService.pipelineEvents.subscribe(
          (event: AtsPipelineEvent) => {
            console.log('[Candidate Page] Real-time ATS pipeline event received, refreshing candidate table...', event);
            this.loadCandidates(this.currentPage);
          }
        )
      );
    }
  }

  loadPlatformSettings(): void {
    this.candidateService.getPlatformSettings().subscribe({
      next: (res: any) => {
        if (res && res.placement_cooldown_months) {
          this.cooldownMonths = res.placement_cooldown_months;
        }
      },
      error: () => {
        this.cooldownMonths = 6;
      }
    });
  }

  ngAfterViewInit(): void {
    this.initializeGooglePlaces();
  }

  onFilterCategoryChange(): void {
    if (this.selectedFilterCategory) {
      this.filteredRatingCriteria = this.allRatingCriteria.filter(c => c.category === this.selectedFilterCategory);
    } else {
      // filter out duplicates by key if any across categories for the "All" view
      const unique = new Map();
      this.allRatingCriteria.forEach((c: any) => unique.set(c.criterion_key, c));
      this.filteredRatingCriteria = Array.from(unique.values());
    }
    // reset selection if the selected key is no longer in the filtered list
    if (this.selectedFilterCriterionKey && !this.filteredRatingCriteria.find(c => c.criterion_key === this.selectedFilterCriterionKey)) {
      this.selectedFilterCriterionKey = '';
    }
  }

  private getUserIdFromValue(user: any): string {
    if (!user) return '';
    if (typeof user === 'object') {
      return String(user.user_id || user.id || '').trim();
    }
    return String(user).trim();
  }

  private isUserAuthorizedForJob(job: any): boolean {
    if (this.isSuperUser || !this.isRecruiterUser) return true;

    const currentUserId = String(localStorage.getItem('user_id') || '').trim();
    if (!currentUserId || !job) return false;

    const assignedList = Array.isArray(job.assigned_users_details)
      ? job.assigned_users_details
      : (Array.isArray(job.assigned_users) ? job.assigned_users : []);
    const assignedIds = assignedList.map((user: any) => this.getUserIdFromValue(user)).filter(Boolean);

    return assignedIds.includes(currentUserId);
  }


  ngOnDestroy(): void {
    this.atsPipelineEventService.stopListening();
    if (this.subscriptions) {
      this.subscriptions.unsubscribe();
    }
    if (this.pollSubscription) {
      this.pollSubscription.unsubscribe();
    }
  }
  // =========================================================
  // TAB & DATA LOADING LOGIC
  // =========================================================

  setActiveTab(tab: 'sourced' | 'registered' | 'needs_info'): void {
    this.activeTab = tab;

    if (tab === 'needs_info') {
      this.isAllSelected = false;
      if (!this.hasIntakeLoaded && !this.isIntakeLoading) {
        this.loadIntake(1);
      }
      return;
    }

    if (tab === 'registered' && !this.hasRegisteredLoaded && !this.isRegisteredLoading) {
      this.loadRegisteredUsers();
    }

    // Re-apply filters when switching tabs so view is consistent
    this.applyFiltersAndSort();

    // Optional: Reset selection in Sourced tab to avoid confusion
    if (tab === 'registered') {
      this.isAllSelected = false;
    } else {
      this.updateSelectAllState();
    }
  }

  loadRegisteredUsers(): void {
    this.isRegisteredLoading = true;

    this.candidateService.getRegisteredCandidates().subscribe({
      next: (data) => {
        // Map to RegisteredUser array
        this.registeredCandidates = data.map(u => ({ ...u, selected: false }));
        // Apply default sort/filter
        this.applyFiltersAndSort();
        this.isRegisteredLoading = false;
        this.hasRegisteredLoaded = true;
      },
      error: (err) => {
        console.error("Failed to load registered users", err);
        this.isRegisteredLoading = false;
        this.hasRegisteredLoaded = true;
      }
    });
  }

  // =========================================================
  // NEEDS INFO: people who are missing one or more mandatory fields
  // =========================================================

  /** True for a person from Needs info; candidates and inbox people can have the same id number. */
  isIntakeRow(row: any): boolean {
    return row?.kind === 'intake';
  }

  /** The tab count: inbox people plus candidates that are still missing mandatory fields. */
  get needsInfoCount(): number {
    return this.intakeSummary
      ? this.intakeSummary.open + this.intakeSummary.legacy_incomplete_candidates
      : this.intakePeople.length;
  }

  /** Gives a row from the server the fields the table and the filters expect, whatever its kind. */
  private toRow(raw: any): any {
    const row: any = { ...raw, selected: false };
    if (this.isIntakeRow(row)) {
      row.first_name = row.first_name || '';
      row.last_name = row.last_name || '';
      row.email = row.email || '';
      row.phone_number = row.phone_number || '';
      row.resume = row.resume_path || null;
      row.active_applications = row.active_applications || [];
      row.lead_pipeline = row.lead_pipeline || null;
      row.latest_rating_score = row.latest_rating_score ?? null;
      row.latest_rating_breakdown = row.latest_rating_breakdown || null;
      row.placement_status = null;
    }
    return row;
  }

  rowKey(index: number, row: any): string {
    return `${row?.kind || 'candidate'}-${row?.id}`;
  }

  hasRowResume(row: any): boolean {
    return this.isIntakeRow(row) ? !!row.resume_path : !!(row.resume || row.resume_url);
  }

  openRowResume(row: any): void {
    const url = this.isIntakeRow(row) ? row.resume_path : (row.resume || row.resume_url);
    if (url) { this.openResume(url); }
  }

  deleteRow(row: any): void {
    if (this.isIntakeRow(row)) { this.deleteIntakePerson(row); } else { this.deleteCandidate(row.id); }
  }

  /**
   * The card rule, for every list: a click on the name (or the row) opens the read-only detail card, whatever the
   * kind. The Needs info badge, "Complete profile" and the edit action of an incomplete person open the sidebar.
   */
  openRow(row: any): void {
    this.openDetailCard(row);
  }

  /** True while the person is missing mandatory fields (every Needs info person is). */
  isIncomplete(row: any): boolean {
    return this.isIntakeRow(row) || (row?.missing_fields?.length ?? 0) > 0;
  }

  /** The edit action of a row: the sidebar for an incomplete person, the existing edit form for a complete one. */
  editRow(row: any): void {
    if (this.isIncomplete(row)) {
      this.openCompleteProfile(row);
    } else if (this.canEditPerson(row)) {
      this.startEdit(row);
    } else {
      this.openDetailCard(row);
    }
  }

  /** The Edit button of the detail card: closes the card first. */
  editFromCard(row: any): void {
    this.closeDetailCard();
    this.editRow(row);
  }

  openDetailCard(row: any): void {
    this.sidebarPerson = null;
    this.detailPerson = row;
    this.hydrate(row, person => { if (this.detailPerson === row) { this.detailPerson = person; } });
  }

  closeDetailCard(): void {
    this.detailPerson = null;
  }

  /** Retry on the detail card's resume status line: the stored resume is queued again and the card shows 'processing'. */
  retryResumeFromCard(row: any): void {
    if (!row || !this.canEditPerson(row)) { return; }
    const kind = this.sidebarKind(row);
    const request: Observable<any> = kind === 'intake'
      ? this.candidateService.reparseIntakeResume(row.id) : this.candidateService.reparseCandidateResume(row.id);
    request.subscribe({
      next: person => this.applyReloadedCardPerson(row, person, kind),
      error: () => this.showAlert('Could not retry reading the resume. Try again in a moment.', ['Close'])
    });
  }

  /** Refresh on the detail card's resume status line: the person is loaded again. */
  refreshCardPerson(row: any): void {
    if (!row || row.id == null) { return; }
    const kind = this.sidebarKind(row);
    const request: Observable<any> = kind === 'intake' ? this.candidateService.getIntake(row.id) : this.candidateService.getCandidate(row.id);
    request.subscribe({
      next: person => this.applyReloadedCardPerson(row, person, kind),
      error: () => { /* keep the card as it is */ }
    });
  }

  private applyReloadedCardPerson(row: any, person: any, kind: 'candidate' | 'intake'): void {
    const merged = { ...row, ...person, kind, selected: row.selected };
    if (this.detailPerson === row) { this.detailPerson = merged; }
    for (const list of [this.masterCandidates, this.intakePeople]) {
      (list || []).filter((r: any) => (r.kind || 'candidate') === kind && r.id === row.id).forEach((r: any) => {
        r.resume_status = person?.resume_status;
        r.resume_status_detail = person?.resume_status_detail;
      });
    }
  }

  /**
   * The Verify tag (in either list, or on the detail card) never verifies by itself: it opens the sidebar, where the
   * AI-filled values are listed and highlighted and the Verify button is the one action that clears the tag.
   */
  openCompleteProfile(row: any): void {
    this.detailPerson = null;
    this.sidebarPerson = row;
    this.hydrate(row, person => { if (this.sidebarPerson === row) { this.sidebarPerson = person; } });
  }

  closeSidebar(): void {
    this.sidebarPerson = null;
  }

  /** "View full profile" in the sidebar: the sidebar closes and the detail card opens. */
  viewProfileFromSidebar(): void {
    const person = this.sidebarPerson;
    if (person) { this.openDetailCard(person); }
  }

  /** `candidate` rows are saved through the candidate endpoint, `intake` rows through the Needs info one. */
  sidebarKind(row: any): 'candidate' | 'intake' {
    return this.isIntakeRow(row) ? 'intake' : 'candidate';
  }

  /**
   * A list row may lack the sheet details and the rest of the record. In that case the full record is fetched and
   * handed to `apply` (the row stays on screen meanwhile). A failure keeps what the row has.
   */
  private hydrate(row: any, apply: (person: any) => void): void {
    if (!row || row.id == null || 'extra_columns' in row) { return; }
    const kind = this.sidebarKind(row);
    const request: Observable<any> = kind === 'intake' ? this.candidateService.getIntake(row.id) : this.candidateService.getCandidate(row.id);
    request.subscribe({
      next: (full: any) => apply({ ...row, ...full, kind, selected: row.selected }),
      error: () => { /* keep the row as it is */ }
    });
  }

  /**
   * Deep link: `?person=<kind>:<id>&card=detail|sidebar` (kind is candidate or intake). The card is the default.
   * It is acted on once per distinct link.
   */
  applyPersonLink(params: { [key: string]: any }): void {
    const link = String(params?.['person'] || '');
    const key = link + '|' + (params?.['card'] || '');
    if (!link || key === this.handledPersonLink) { return; }
    const match = /^(candidate|intake):(\d+)$/.exec(link);
    if (!match) { return; }
    this.handledPersonLink = key;
    const kind = match[1] as 'candidate' | 'intake';
    const id = Number(match[2]);
    const sidebar = params['card'] === 'sidebar';
    const request: Observable<any> = kind === 'intake' ? this.candidateService.getIntake(id) : this.candidateService.getCandidate(id);
    request.subscribe({
      next: (person: any) => {
        const row = this.toRow({ ...person, kind });
        if (sidebar) { this.openCompleteProfile(row); } else { this.openDetailCard(row); }
      },
      error: () => this.showAlert('Could not open that person. They may have been removed.', ['Close'])
    });
  }

  toggleSelectAllIntake(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.intakePeople.forEach(p => p.selected = checked);
  }

  /** Updates the shown rating of a person in whichever lists they appear. */
  private setRowRating(kind: string, id: number, score: number | null): void {
    for (const list of [this.masterCandidates, this.intakePeople]) {
      list.filter((r: any) => (r.kind || 'candidate') === kind && r.id === id)
          .forEach((r: any) => r.latest_rating_score = score);
    }
  }

  loadIntakeSummary(): void {
    this.candidateService.getIntakeSummary().subscribe({
      next: summary => { this.intakeSummary = summary; },
      error: () => { /* the tab still works without the counts */ }
    });
  }

  loadIntake(page: number = 1): void {
    this.isIntakeLoading = true;
    this.intakePage = page;
    this.candidateService.getPeople({
      page,
      status: 'incomplete',
      sort: this.serverSort,
      missing: this.intakeMissingFilter || undefined,
      q: this.searchQuery.trim() || undefined,
      formId: this.formIdFilter,
      unverified: this.intakeUnverifiedOnly,
    }).subscribe({
      next: (response: any) => {
        const data: any[] = response.results || response;
        this.intakeTotal = response.count ?? data.length;
        this.intakePages = Math.max(1, Math.ceil(this.intakeTotal / 30));
        this.intakePeople = data.map(p => this.toRow(p));
        this.isIntakeLoading = false;
        this.hasIntakeLoaded = true;
        this.isPageLoading = false;
      },
      error: () => {
        this.isIntakeLoading = false;
        this.hasIntakeLoaded = true;
        this.showAlert('Could not load the Needs info list.', ['Close']);
      }
    });
  }

  /**
   * Reloads everything a change to a person can touch (Sourced Database, Needs info, the tab counts and
   * the statistics) from the server. Filters, search, sort and the active tab are kept, and the lists on
   * screen stay until the new data arrives. After a create the lists go back to page 1.
   */
  refreshAfterChange(opts: { goToFirstPage?: boolean } = {}): void {
    const first = !!opts.goToFirstPage;
    this.loadCandidates(first ? 1 : this.currentPage);
    this.loadIntake(first ? 1 : this.intakePage);
    this.loadIntakeSummary();
    this.fetchStatistics();
  }

  onIntakeFilterChange(): void {
    this.loadIntake(1);
  }

  /** Only the recruiter who sourced a person, or an admin, may change them (the server enforces the same rule). */
  canEditPerson(person: { sourced_by_id?: string | null; sourced_by?: string | number | null }): boolean {
    if (this.isAdminUser) { return true; }
    const owner = person.sourced_by_id ?? (person.sourced_by != null ? String(person.sourced_by) : null);
    return !!owner && !!this.currentUserId && owner === this.currentUserId;
  }

  /** After the sidebar saved or verified: refresh the row and the lists, and the sidebar itself. */
  onIntakeUpdated(event: { result?: IntakeUpdateResult; promoted: boolean; candidate?: Candidate; saved?: boolean }): void {
    if (event.candidate) {
      this.onCandidateUpdated(event.candidate, !!event.saved);
      return;
    }
    const open = this.sidebarPerson;
    if (event.promoted) {
      this.sidebarPerson = null;
      this.showAlert('All mandatory fields are filled in. The person has moved to Sourced Database.', ['Close']);
    }
    this.refreshAfterChange();   // the same person also shows in Sourced Database
    if (!event.promoted && open) {
      this.candidateService.getIntake(open.id).subscribe({
        next: person => { if (this.sidebarPerson === open) { this.sidebarPerson = { ...person, kind: 'intake' }; } },
        error: () => { /* keep the panel as it is */ }
      });
    }
  }

  /** A candidate saved from the sidebar: the server's record replaces the row everywhere it is shown. */
  private onCandidateUpdated(updated: Candidate, saved: boolean): void {
    const open = this.sidebarPerson;
    const merged = { ...(open || {}), ...updated, kind: 'candidate' } as any;
    for (const list of [this.masterCandidates, this.intakePeople]) {
      list.filter((r: any) => (r.kind || 'candidate') === 'candidate' && r.id === updated.id).forEach((r: any) => {
        const selected = r.selected;
        Object.assign(r, merged, { selected });
      });
    }
    const complete = !(updated.missing_fields && updated.missing_fields.length);
    if (saved && complete) {
      this.sidebarPerson = null;
      this.showAlert('All mandatory fields are filled in.', ['Close']);
    } else if (open && open.id === updated.id) {
      this.sidebarPerson = merged;
    }
    this.refreshAfterChange();
  }

  deleteIntakePerson(person: IntakePerson): void {
    this.alertMessage = `Delete ${person.first_name || person.email || 'this person'}? This cannot be undone.`;
    this.alertButtons = ['Cancel', 'Delete'];
    this.pendingAction = () => {
      this.candidateService.deleteIntake(person.id).subscribe({
        next: () => {
          this.intakePeople = this.intakePeople.filter(p => !(this.isIntakeRow(p) && p.id === person.id));
          this.masterCandidates = this.masterCandidates.filter(p => !(this.isIntakeRow(p) && p.id === person.id));
          this.intakeTotal = Math.max(0, this.intakeTotal - 1);
          this.applyFiltersAndSort();
          this.refreshAfterChange();
        },
        error: () => this.showAlert('Only a super admin can delete.', ['Close'])
      });
    };
    this.isAlertVisible = true;
  }

  intakeName(person: IntakePerson): string {
    return `${person.first_name || ''} ${person.last_name || ''}`.trim() || person.email || person.phone_number || 'Unnamed person';
  }

  hasResume(person: IntakePerson): boolean {
    return !!person.resume_path;
  }

  getIntakePageNumbers(): number[] {
    const pages: number[] = [];
    const start = Math.max(1, this.intakePage - 2);
    const end = Math.min(this.intakePages, start + 4);
    for (let p = start; p <= end; p++) { pages.push(p); }
    return pages;
  }

  loadCandidates(page: number = 1): void {
    this.isSourcedLoading = true;
    this.currentPage = page;
    // Everyone: candidates and people from Needs info, each row tells its `kind`
    const skills = this.skillSearchTerms();
    this.loadedSkills = skills.join(',') + '|' + this.includeSuggested;
    this.candidateService.getPeople({
      page, status: 'all', sort: this.serverSort, formId: this.formIdFilter,
      q: this.searchQuery.trim() || undefined,
      skills, includeSuggested: this.includeSuggested
    }).subscribe({
      next: (response: any) => {
        // Handle paginated response
        const data = response.results || response;
        this.totalCount = response.count || data.length;
        this.totalPages = Math.ceil(this.totalCount / 30);
        this.nextPageUrl = response.next;
        this.prevPageUrl = response.previous;

        this.masterCandidates = data.map((c: any) => this.toRow(c));
        this.applyFiltersAndSort();
        this.isSourcedLoading = false;
        this.hasSourcedLoaded = true;
        this.isPageLoading = false;
      },
      error: (err) => {
        console.error("Failed to load candidates.", err);
        this.isSourcedLoading = false;
        this.hasSourcedLoaded = true;
        this.isPageLoading = false;
      }
    });
    this.fetchStatistics();
  }

  fetchStatistics(): void {
    this.candidateService.getStatistics().subscribe({
      next: (res: any) => {
        this.statisticsData = res;
      },
      error: (err) => console.error("Failed to load candidate statistics", err)
    });
  }

  // =========================================================
  // SHARED FILTERING & SORTING LOGIC (UPDATED)
  // =========================================================

  applyFiltersAndSort(): void {
    const filterValues = this.filterForm.value;
    const isSourced = this.activeTab === 'sourced';

    // 1. Select the Source Array
    // We create a copy to avoid mutating the master list
    let candidates: any[] = isSourced ? [...this.masterCandidates] : [...this.registeredCandidates];

    // --- SHARED TEXT FILTERS (SUBSTRING MATCH) ---

    // Name Filter
    if (filterValues.name) {
      const nameFilter = filterValues.name.toLowerCase();
      candidates = candidates.filter(c =>
        `${c.first_name || ''} ${c.last_name || ''}`.toLowerCase().includes(nameFilter)
      );
    }

    // Email Filter
    if (filterValues.email) {
      const emailFilter = filterValues.email.toLowerCase();
      candidates = candidates.filter(c => (c.email || '').toLowerCase().includes(emailFilter));
    }

    // Phone Filter
    if (filterValues.phone) {
      const phoneFilter = filterValues.phone.trim();
      candidates = candidates.filter(c => (c.phone_number || '').includes(phoneFilter));
    }

    // --- COMPLEX FILTERS (DATA SOURCE DIFFERS) ---

    // Location Filter (Dynamic Substring)
    if (filterValues.location) {
      const locFilter = filterValues.location.toLowerCase();
      candidates = candidates.filter(c => {
        const val = isSourced ? c.current_location : (c.sourced_data?.current_location || '');
        // Substring match: "Mountain" matches "Mountain View"
        return val ? val.toLowerCase().includes(locFilter) : false;
      });
    }

    // Skills are searched on the server (whole skill names, every page, ranked); see loadCandidates.

    // CTC Filter (Numerical comparison: Candidate CTC <= Filter CTC)
    if (filterValues.current_ctc) {
      const maxCtc = Number(filterValues.current_ctc);
      if (!isNaN(maxCtc)) {
        candidates = candidates.filter(c => {
          const val = Number(isSourced ? c.current_ctc : (c.sourced_data?.current_ctc || 0));
          return !isNaN(val) && val <= maxCtc;
        });
      }
    }

    // --- RATING FILTERS ---
    if (this.filterUnrated) {
      candidates = candidates.filter(c => {
        const score = isSourced ? c.latest_rating_score : c.sourced_data?.latest_rating_score;
        return !score;
      });
    } else {
      if (this.filterOverallRating) {
        const target = Number(this.filterOverallRating);
        candidates = candidates.filter(c => {
          const score = isSourced ? c.latest_rating_score : c.sourced_data?.latest_rating_score;
          return score && score >= target;
        });
      }

      if (this.activeCriteriaFilters.length > 0) {
        candidates = candidates.filter(c => {
          const breakdown = isSourced ? c.latest_rating_breakdown : c.sourced_data?.latest_rating_breakdown;
          if (!breakdown) return false;

          // Must meet ALL applied active criteria filters
          return this.activeCriteriaFilters.every(filter => {
            const val = breakdown[filter.key];
            return val !== undefined && val !== null && Number(val) >= filter.minScore;
          });
        });
      }
    }

    // --- SORTING ---
    const fullName = (c: any) => `${c.first_name || ''} ${c.last_name || ''}`;
    if (this.currentSort === 'a-z') {
      candidates.sort((a, b) => fullName(a).localeCompare(fullName(b)));
    } else if (this.currentSort === 'z-a') {
      candidates.sort((a, b) => fullName(b).localeCompare(fullName(a)));
    }
    // newest / oldest come from the server in date order; nothing to re-sort here

    // 2. Assign Back to Display Array
    if (isSourced) {
      this.displayCandidates = candidates;
      this.updateSelectAllState();
    } else {
      this.displayRegisteredCandidates = candidates;
    }
  }

  toggleFilterPanel(): void {
    this.isFilterPanelVisible = !this.isFilterPanelVisible;
  }

  applyFiltersFromPanel(): void {
    if (this.skillsSearchChanged()) {
      this.loadCandidates(1);
    } else {
      this.applyFiltersAndSort();
    }
    this.isFilterPanelVisible = false;
  }

  /** Skills typed in the filter panel, as a clean list (the server finds whole skills, through the alias list). */
  skillSearchTerms(): string[] {
    const raw = String(this.filterForm?.value?.skills || '');
    return raw.split(',').map(s => s.trim()).filter(Boolean);
  }

  private skillsSearchChanged(): boolean {
    return (this.skillSearchTerms().join(',') + '|' + this.includeSuggested) !== this.loadedSkills;
  }

  onIncludeSuggestedChange(event: Event): void {
    this.includeSuggested = (event.target as HTMLInputElement).checked;
  }

  /** "Add as skill" on a person whose resume only mentions the searched skill: it is saved as a confirmed skill. */
  addMentionedSkill(row: any): void {
    const names = this.skillSearchTerms();
    if (!names.length) { return; }
    this.candidateService.addSkills(row.kind === 'intake' ? 'intake' : 'candidate', row.id, names).subscribe({
      next: () => this.loadCandidates(this.currentPage),
      error: () => this.showAlert('Could not add the skill. Only the sourcing recruiter or an admin can.', ['Close'])
    });
  }

  clearFilters(): void {
    const hadSkills = this.skillSearchTerms().length > 0;
    this.filterForm.reset({ name: '', location: '', skills: '', current_ctc: '', email: '', phone: '' });
    if (hadSkills) { this.loadCandidates(1); }
    this.filterOverallRating = '';
    this.filterUnrated = false;
    this.activeCriteriaFilters = [];
    this.selectedFilterCriterionKey = '';
    this.selectedFilterScore = '';
    if (this.formIdFilter) {
      this.formIdFilter = null;
      this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { form_id: null },
        queryParamsHandling: 'merge'
      });
    }
    this.applyFiltersAndSort();
    this.isFilterPanelVisible = false;
  }

  // --- RATING FILTER METHODS ---
  onRatingFilterChange(): void {
    this.applyFiltersAndSort();
  }

  onCriterionSelectChange(): void {
    if (this.selectedFilterCriterionKey && this.selectedFilterScore) {
      this.addCriterionFilter();
    }
  }

  addCriterionFilter(): void {
    if (!this.selectedFilterCriterionKey || !this.selectedFilterScore) return;

    const criterion = this.allRatingCriteria.find(c => c.criterion_key === this.selectedFilterCriterionKey);
    if (!criterion) return;

    // Remove existing filter for same key if exists to replace it
    this.activeCriteriaFilters = this.activeCriteriaFilters.filter(f => f.key !== this.selectedFilterCriterionKey);

    this.activeCriteriaFilters.push({
      key: this.selectedFilterCriterionKey,
      label: criterion.criterion_label,
      minScore: Number(this.selectedFilterScore)
    });

    // Reset inputs
    this.selectedFilterCriterionKey = '';
    this.selectedFilterScore = '';

    this.applyFiltersAndSort();
  }

  removeCriterionFilter(key: string): void {
    this.activeCriteriaFilters = this.activeCriteriaFilters.filter(f => f.key !== key);
    this.applyFiltersAndSort();
  }

  sortCandidates(event: Event): void {
    this.currentSort = (event.target as HTMLSelectElement).value;
    if (this.currentSort === 'newest' || this.currentSort === 'oldest') {
      // Date order is decided by the server so it holds across all pages
      this.serverSort = this.currentSort;
      if (this.activeTab === 'needs_info') {
        this.loadIntake(1);
      } else if (this.activeTab === 'sourced') {
        this.loadCandidates(1);
      }
      return;
    }
    this.applyFiltersAndSort();
  }

  // =========================================================
  // ACTIONS (Delete, Details, Workflow)
  // =========================================================

  deleteRegisteredUser(userId: string): void {
    if (!userId) return;

    this.alertMessage = 'Are you sure you want to delete this User Account? This will remove their access permanently.';
    this.alertButtons = ['Cancel', 'Delete'];

    this.pendingAction = () => {
      this.isActionLoading = true;
      this.candidateService.deleteRegisteredUser(userId).subscribe({
        next: () => {
          // Remove from master list
          this.registeredCandidates = this.registeredCandidates.filter(u => u.user_id !== userId);
          // Re-apply filter to update display list
          this.applyFiltersAndSort();

          this.isActionLoading = false;
          this.showAlert('User account deleted successfully.', ['Close']);
        },
        error: (err) => {
          this.isActionLoading = false;
          this.showAlert('Error: Could not delete user. Permission denied or server error.', ['Close']);
        }
      });
    };
    this.isAlertVisible = true;
  }

  deleteSelected(): void {
    const selectedCandidates = this.masterCandidates.filter(c => c.selected && c.id);
    if (selectedCandidates.length === 0) {
      this.showAlert('Please select at least one candidate to delete.', ['Close']);
      return;
    }
    const removeRow = (c: any) => this.isIntakeRow(c)
      ? this.candidateService.deleteIntake(c.id!)
      : this.candidateService.deleteCandidate(c.id!);

    this.alertMessage = `Are you sure you want to delete ${selectedCandidates.length} selected candidate(s)?`;
    this.alertButtons = ['Cancel', 'Delete'];

    this.pendingAction = () => {
      this.isDeleting = true;
      const deleteRequests = selectedCandidates.map(c =>
        (removeRow(c) as Observable<any>).pipe(catchError(err => of(c.id)))
      );

      forkJoin(deleteRequests).subscribe(results => {
        const failedIds = results.filter(id => id !== null);
        this.isDeleting = false;

        const successCount = selectedCandidates.length - failedIds.length;
        this.showAlert(`${successCount} candidate(s) successfully deleted.`, ['Close']);

        if (this.masterCandidates.length === successCount && this.currentPage > 1) {
          this.currentPage = this.currentPage - 1;
        }
        this.refreshAfterChange();
      });
    };

    this.isAlertVisible = true;
  }

  deleteCandidate(id: number | undefined): void {
    if (!id) return;

    this.alertMessage = 'Are you sure you want to delete this candidate?';
    this.alertButtons = ['Cancel', 'Delete'];

    this.pendingAction = () => {
      this.candidateService.deleteCandidate(id).subscribe({
        next: () => {
          this.showAlert('Candidate successfully deleted.', ['Close']);
          if (this.masterCandidates.length === 1 && this.currentPage > 1) {
            this.currentPage = this.currentPage - 1;
          }
          this.refreshAfterChange();
        },
        error: (err) => {
          console.error('Failed to delete candidate', err);
          this.showAlert('Error: Could not delete the candidate.', ['Close']);
        }
      });
    };
    this.isAlertVisible = true;
  }

  toggleSelectAll(event: Event): void {
    const isChecked = (event.target as HTMLInputElement).checked;
    this.isAllSelected = isChecked;
    this.displayCandidates.forEach(c => c.selected = isChecked);
  }

  updateSelectAllState(): void {
    if (this.displayCandidates.length === 0) {
      this.isAllSelected = false;
      return;
    }
    this.isAllSelected = this.displayCandidates.every(c => c.selected);
  }

  // =========================================================
  // GOOGLE MAPS AUTOCOMPLETE
  // =========================================================

  private async initializeGooglePlaces(): Promise<void> {
    try {
      this.google = await this.loader.load();
      this.placesService = new this.google.maps.places.AutocompleteService();
    } catch (error) {
      console.error('Fatal error: Google Maps script could not be loaded.', error);
    }
  }

  private setupLocationAutocomplete(): void {
    this.subscriptions.add(
      this.preferredInput$.pipe(
        debounceTime(300),
        distinctUntilChanged(),
        tap(() => {
          this.showPreferredSuggestions = true;
          this.initSessionToken();
        }),
        switchMap(term => this.getPlacePredictions(term))
      ).subscribe(suggestions => {
        this.ngZone.run(() => {
          this.preferredSuggestions = suggestions;
        });
      })
    );

    this.subscriptions.add(
      this.currentInput$.pipe(
        debounceTime(300),
        distinctUntilChanged(),
        tap(() => {
          this.showCurrentSuggestions = true;
          this.initSessionToken();
        }),
        switchMap(term => this.getPlacePredictions(term))
      ).subscribe(suggestions => {
        this.ngZone.run(() => {
          this.currentSuggestions = suggestions;
        });
      })
    );
  }

  private initSessionToken(): void {
    if (this.google && !this.sessionToken) {
      this.sessionToken = new this.google.maps.places.AutocompleteSessionToken();
    }
  }

  private getPlacePredictions(term: string): Observable<google.maps.places.AutocompletePrediction[]> {
    if (!term.trim() || !this.placesService) {
      return of([]);
    }

    if (!this.sessionToken && this.google) {
      this.sessionToken = new this.google.maps.places.AutocompleteSessionToken();
    }

    return new Observable(observer => {
      const request = {
        input: term,
        types: ['(regions)'],
        sessionToken: this.sessionToken
      };

      this.placesService!.getPlacePredictions(request, (predictions, status) => {
        this.ngZone.run(() => {
          if (status === google.maps.places.PlacesServiceStatus.OK && predictions) {
            observer.next(predictions);
          } else {
            observer.next([]);
          }
          observer.complete();
        });
      });
    });
  }

  onPreferredLocationInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    input.value = input.value.replace(/[^a-zA-Z, \-]/g, '');
    const term = input.value;
    if (!term.trim()) {
      this.showPreferredSuggestions = false;
      return;
    }
    this.preferredInput$.next(term);
  }

  onCurrentLocationInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    input.value = input.value.replace(/[^a-zA-Z, \-]/g, '');
    const term = input.value;
    if (!term.trim()) {
      this.showCurrentSuggestions = false;
      return;
    }
    this.currentInput$.next(term);
  }

  selectPreferredLocation(prediction: google.maps.places.AutocompletePrediction, inputElement: HTMLInputElement): void {
    if (prediction.place_id) {
      const placesService = new google.maps.places.PlacesService(
        document.createElement('div')
      );
      placesService.getDetails(
        { placeId: prediction.place_id, fields: ['address_components', 'name', 'geometry'] },
        (place, status) => {
          if (status === google.maps.places.PlacesServiceStatus.OK && place?.address_components) {
            this.ngZone.run(() => {
              let area = '';
              let city = '';
              let district = '';
              let state = '';

              for (const component of place.address_components!) {
                if (component.types.includes('sublocality') || component.types.includes('neighborhood')) {
                  if (!area) area = component.long_name;
                } else if (component.types.includes('locality')) {
                  city = component.long_name;
                } else if (component.types.includes('administrative_area_level_3') && !district) {
                  district = component.long_name;
                } else if (component.types.includes('administrative_area_level_2') && !district) {
                  district = component.long_name;
                } else if (component.types.includes('administrative_area_level_1')) {
                  state = component.long_name;
                }
              }

              if (!city) city = prediction.structured_formatting?.main_text || '';

              const formattedLocation = [area, city, district, state].filter(Boolean).join(', ');
              const lat = place.geometry?.location?.lat() || null;
              const lng = place.geometry?.location?.lng() || null;
              const locationName = formattedLocation || prediction.description;

              if (!this.preferredLocationsList.some((l: any) => l.name === locationName)) {
                this.preferredLocationsList.push({ name: locationName, lat, lng });
                this.updateLocationControl('preferred_location', this.preferredLocationsList);
              }

              inputElement.value = '';
              this.showPreferredSuggestions = false;
              this.preferredSuggestions = [];
              this.sessionToken = undefined;
            });
          }
        }
      );
    } else {
      if (!this.preferredLocationsList.some((l: any) => l.name === prediction.description)) {
        this.preferredLocationsList.push({ name: prediction.description, lat: null, lng: null });
        this.updateLocationControl('preferred_location', this.preferredLocationsList);
      }
      inputElement.value = '';
      this.showPreferredSuggestions = false;
      this.preferredSuggestions = [];
      this.sessionToken = undefined;
    }
  }

  selectCurrentLocation(prediction: google.maps.places.AutocompletePrediction, inputElement: HTMLInputElement): void {
    if (prediction.place_id) {
      this.selectedPlaceId = prediction.place_id;

      const placesService = new google.maps.places.PlacesService(
        document.createElement('div')
      );
      placesService.getDetails(
        { placeId: prediction.place_id, fields: ['address_components', 'name', 'geometry'] },
        (place, status) => {
          if (status === google.maps.places.PlacesServiceStatus.OK && place?.address_components) {
            this.ngZone.run(() => {
              let area = '';
              let city = '';
              let district = '';
              let state = '';

              for (const component of place.address_components!) {
                if (component.types.includes('sublocality') || component.types.includes('neighborhood')) {
                  if (!area) area = component.long_name;
                } else if (component.types.includes('locality')) {
                  city = component.long_name;
                } else if (component.types.includes('administrative_area_level_3') && !district) {
                  district = component.long_name;
                } else if (component.types.includes('administrative_area_level_2') && !district) {
                  district = component.long_name;
                } else if (component.types.includes('administrative_area_level_1')) {
                  state = component.long_name;
                }
              }

              if (!city) city = prediction.structured_formatting?.main_text || '';

              this.selectedCity = city;
              this.selectedState = state;

              const formattedLocation = [area, city, district, state].filter(Boolean).join(', ');
              const lat = place.geometry?.location?.lat() || null;
              const lng = place.geometry?.location?.lng() || null;
              const locationName = formattedLocation || prediction.description;

              if (!this.currentLocationsList.some((l: any) => l.name === locationName)) {
                this.currentLocationsList.push({ name: locationName, lat, lng });
                this.updateLocationControl('current_location', this.currentLocationsList);
              }

              inputElement.value = '';
              this.showCurrentSuggestions = false;
              this.currentSuggestions = [];
              this.sessionToken = undefined;
            });
          }
        }
      );
    } else {
      if (!this.currentLocationsList.some((l: any) => l.name === prediction.description)) {
        this.currentLocationsList.push({ name: prediction.description, lat: null, lng: null });
        this.updateLocationControl('current_location', this.currentLocationsList);
      }
      inputElement.value = '';
      this.showCurrentSuggestions = false;
      this.currentSuggestions = [];
      this.sessionToken = undefined;
    }
  }

  addManualLocation(event: any, type: 'preferred' | 'current'): void {
    const value = event.target.value.trim();
    if (!value) { event.preventDefault(); return; }

    // Force-resolve the manual text via Google Places Autocomplete
    this.initSessionToken();
    this.placesService!.getPlacePredictions(
      { input: value, types: ['(regions)'], sessionToken: this.sessionToken },
      (predictions: google.maps.places.AutocompletePrediction[] | null, status: google.maps.places.PlacesServiceStatus) => {
        this.ngZone.run(() => {
          if (status === google.maps.places.PlacesServiceStatus.OK && predictions && predictions.length > 0) {
            // Auto-select the first (best) match
            if (type === 'preferred') {
              this.selectPreferredLocation(predictions[0], event.target);
            } else {
              this.selectCurrentLocation(predictions[0], event.target);
            }
          } else {
            // Could not resolve - add as plain text with no coordinates
            const list = type === 'preferred' ? this.preferredLocationsList : this.currentLocationsList;
            if (!list.some((l: any) => (l.name || '').toLowerCase() === value.toLowerCase())) {
              list.push({ name: value, lat: null, lng: null });
              this.updateLocationControl(
                type === 'preferred' ? 'preferred_location' : 'current_location',
                list
              );
            }
            event.target.value = '';
            if (type === 'preferred') this.showPreferredSuggestions = false;
            else this.showCurrentSuggestions = false;
          }
        });
      }
    );
    event.preventDefault();
  }

  removeLocation(type: 'preferred' | 'current', index: number): void {
    if (type === 'preferred') {
      this.preferredLocationsList.splice(index, 1);
      this.updateLocationControl('preferred_location', this.preferredLocationsList);
    } else {
      this.currentLocationsList.splice(index, 1);
      this.updateLocationControl('current_location', this.currentLocationsList);
    }
  }

  private updateLocationControl(controlName: string, list: any[]): void {
    this.candidateForm.controls[controlName].setValue(list.map((l: any) => l.name || l).join(', '));
  }

  // =========================================================
  // FORM & PARSING LOGIC
  // =========================================================

  openResume(url: string | undefined | null): void {
    if (!url) {
      this.showAlert('No resume file attached for this candidate.', ['Close']);
      return;
    }
    // A bare storage path (e.g. "processing/<uuid>_name.pdf") would resolve against
    // the app's own origin, so exchange it for a signed URL first.
    if (/^https?:\/\//i.test(url)) {
      window.open(url, '_blank');
      return;
    }
    this.candidateService.getSignedUrl(url).subscribe({
      next: (res) => window.open(res.signed_url, '_blank'),
      error: () => this.showAlert('Could not open the resume. Please try again.', ['Close'])
    });
  }

  private initializeForm(): void {
    const locationPattern = /.*[a-zA-Z].*/;
    this.candidateForm = this.fb.group({
      first_name: ['', [
        Validators.required,
        Validators.pattern(/^[a-zA-Z\s]*$/),
        Validators.maxLength(15)
      ]],
      last_name: ['', [
        Validators.required,
        Validators.pattern(/^[a-zA-Z\s]*$/),
        Validators.maxLength(15)
      ]],
      // CHANGED: phone_number is now a FormArray. Mandatory: first name, last name, at least one phone.
      // Every other control is optional: no 'required', but entered values are still format-checked.
      phone_numbers: this.fb.array([], [Validators.required, this.minPhoneNumbersValidator]),
      email: ['', [Validators.email]],
      total_experience: [null, [Validators.min(0), Validators.max(99)]],
      relevant_experience: [null, [Validators.min(0), Validators.max(99)]],
      expected_ctc_min: [null, [Validators.min(0)]],
      expected_ctc_max: [null, [Validators.min(0)]],
      current_ctc: [null, [Validators.min(0), Validators.pattern(/^\d+(\.\d{1,2})?$/)]],
      preferred_location: ['', [Validators.pattern(locationPattern)]],
      current_location: ['', [Validators.pattern(locationPattern)]],
      notice_period: [''],
      gender: [''],
      work_experience: ['', [Validators.maxLength(100)]],
      skills: [''],
      latest_education_level: ['', [Validators.maxLength(255)]],
      latest_university: ['', [Validators.maxLength(255)]],
    }, {
      validators: [
        minMaxValidator('expected_ctc_min', 'expected_ctc_max'),
        this.singleRelevantVsTotalValidator
      ]
    });
    // Add the first phone number control initially
    this.addPhoneNumber();
  }

  // Validator to ensure at least one phone number exists
  minPhoneNumbersValidator(array: FormArray): ValidationErrors | null {
    return array.length >= 1 ? null : { minPhoneNumbers: true };
  }

  // Validator for individual phone number (10 digits)
  phoneNumberValidator(control: AbstractControl): ValidationErrors | null {
    const value = control.value;
    if (!value) return null; // 'required' handles empty
    const cleanValue = value.replace(/\D/g, '');
    if (cleanValue.length !== 10) {
      return { invalidPhone: true };
    }
    return null;
  }

  // Getter for easy access in template
  get phoneNumbersArray(): FormArray {
    return this.candidateForm.get('phone_numbers') as FormArray;
  }

  addPhoneNumber(value: string = ''): void {
    this.phoneNumbersArray.push(new FormControl(value, [Validators.required, this.phoneNumberValidator]));
  }

  removePhoneNumber(index: number): void {
    if (this.phoneNumbersArray.length > 1) {
      this.phoneNumbersArray.removeAt(index);
    }
  }

  // Custom Validator: Duplicate check within the form
  duplicatePhoneValidator(group: FormGroup): ValidationErrors | null {
    const phoneArray = group.get('phone_numbers') as FormArray;
    if (!phoneArray) return null;

    const values = phoneArray.value.map((v: string) => v.replace(/\D/g, '')); // Normalize
    const uniqueValues = new Set(values);

    if (uniqueValues.size !== values.length) {
      // We set an error on the array level so template can show it
      phoneArray.setErrors({ ...phoneArray.errors, duplicate: true });
      return { duplicate: true };
    } else {
      // Clear duplicate error if fixed
      if (phoneArray.errors && phoneArray.errors['duplicate']) {
        delete phoneArray.errors['duplicate'];
        if (Object.keys(phoneArray.errors).length === 0) {
          phoneArray.setErrors(null);
        }
      }
    }
    return null;
  }


  singleRelevantVsTotalValidator(group: AbstractControl): ValidationErrors | null {
    const total = group.get('total_experience');
    const relevant = group.get('relevant_experience');

    if (total && relevant && hasNumber(total.value) && hasNumber(relevant.value)) {
      if (parseFloat(relevant.value) > parseFloat(total.value)) {
        relevant.setErrors({ ...relevant.errors, relevantExceedsTotal: true });
        return { relevantExceedsTotal: true };
      } else {
        if (relevant.errors && relevant.errors['relevantExceedsTotal']) {
          delete relevant.errors['relevantExceedsTotal'];
          if (Object.keys(relevant.errors).length === 0) {
            relevant.setErrors(null);
          }
        }
      }
    }
    return null;
  }

  private initializeFilterForm(): void {
    this.filterForm = this.fb.group({
      name: [''],
      location: [''],
      skills: [''],
      current_ctc: [''],
      email: [''],
      phone: ['']
    });
  }

  preventInvalidChars(event: KeyboardEvent): void {
    if (['e', 'E', '+', '-'].includes(event.key)) {
      event.preventDefault();
    }
  }

  enforceTwoDigits(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.value && input.value.length > 2) {
      input.value = input.value.slice(0, 2);
      const controlName = input.getAttribute('formControlName');
      if (controlName && this.candidateForm && this.candidateForm.get(controlName)) {
        this.candidateForm.get(controlName)?.setValue(input.value);
      }
    }
  }

  private showAlert(message: string, buttons: string[]): void {
    this.alertMessage = message;
    this.alertButtons = buttons;
    this.isAlertVisible = true;
    this.pendingAction = null;
  }

  handleAlertAction(button: string): void {
    const action = button.toLowerCase();
    if (action === 'delete') {
      if (this.pendingAction) {
        this.pendingAction();
      }
    } else {
      this.closeAlert();
      if (this.isSuccessAlert) {
        this.onCancel();
      }
    }
  }

  closeAlert(): void {
    this.isAlertVisible = false;
    this.pendingAction = null;
    this.isSuccessAlert = false;
  }

  get f() { return this.candidateForm.controls; }

  openSourceModal(): void {
    this.showSourceModal = true;
    this.selectedSourceStr = 'Naukri';
  }

  closeSourceModal(): void {
    this.showSourceModal = false;
  }

  proceedWithSource(): void {
    this.showSourceModal = false;
    this.showForm(this.selectedSourceStr);
  }

  showForm(source: string): void {
    this.formSource = source;
    this.formVisible = true;
    this.submissionSuccess = false;
    this.submissionError = '';
  }

  addSkill(event: KeyboardEvent): void {
    const input = event.target as HTMLInputElement;
    let value = input.value.trim();
    value = value.replace(/[^a-zA-Z #+]/g, '');
    if (value) {
      if (!this.skills.includes(value)) {
        this.skills.push(value);
      }
      input.value = '';
      this.updateSkillsFormControl();
    }
    event.preventDefault();
  }

  removeSkill(index: number): void {
    this.skills.splice(index, 1);
    this.updateSkillsFormControl();
  }

  private updateSkillsFormControl(): void {
    this.candidateForm.controls['skills'].setValue(this.skills.join(', '));
  }

  startEdit(candidate: Candidate): void {
    if (this.isIncomplete(candidate)) {
      this.openCompleteProfile(candidate);   // fixing what is missing happens in the sidebar
      return;
    }
    // Same rule as the server: the recruiter who sourced the candidate, or an admin
    if (this.canEditPerson(candidate)) {
      if (candidate.id) {
        this.editingCandidateId = candidate.id;
        this.selectedFile = null;
        this.selectedFileName = candidate.resume ? this.getFileNameFromUrl(candidate.resume) : '';

        // Clear skills/location arrays before populating
        this.skills = [];
        this.preferredLocationsList = [];
        this.currentLocationsList = [];

        // Manually handle phone numbers for the FormArray
        const rawPhones = candidate.phone_number || '';
        const phoneList = rawPhones.split(',').map(p => p.trim()).filter(Boolean);

        // Reset array
        while (this.phoneNumbersArray.length !== 0) {
          this.phoneNumbersArray.removeAt(0);
        }

        if (phoneList.length > 0) {
          phoneList.forEach(p => this.addPhoneNumber(p));
        } else {
          this.addPhoneNumber();
        }

        this.candidateForm.patchValue(candidate);

        this.skills = candidate.skills ? candidate.skills.split(',').map(s => s.trim()).filter(Boolean) : [];
        if (candidate.preferred_location) {
          if (Array.isArray(candidate.preferred_location)) {
            this.preferredLocationsList = candidate.preferred_location.map((loc: any) => {
              if (typeof loc === 'string') return { name: loc, lat: null, lng: null };
              return loc;
            });
          } else if (typeof candidate.preferred_location === 'string') {
            this.preferredLocationsList = candidate.preferred_location.split(',').map((s: string) => s.trim()).filter(Boolean).map((s: string) => ({ name: s, lat: null, lng: null }));
          }
        } else {
          this.preferredLocationsList = [];
        }
        if (candidate.current_location) {
          if (typeof candidate.current_location === 'string') {
            this.currentLocationsList = candidate.current_location.split(',').map((s: string) => s.trim()).filter(Boolean).map((s: string) => ({ name: s, lat: null, lng: null }));
          } else if (Array.isArray(candidate.current_location)) {
            this.currentLocationsList = (candidate.current_location as any[]).map((loc: any) => {
              if (typeof loc === 'string') return { name: loc, lat: null, lng: null };
              return loc;
            });
          }
        } else {
          this.currentLocationsList = [];
        }

        this.candidateForm.controls['skills'].setValue(this.skills.join(', '));
        this.updateLocationControl('preferred_location', this.preferredLocationsList);
        this.updateLocationControl('current_location', this.currentLocationsList);

        const sourceToOpen = candidate.source ? candidate.source : 'External';
        this.showForm(sourceToOpen);
      }
    } else {
      this.showAlert(
        "Access Denied: Only the recruiter who sourced this candidate, or an admin, can edit them.",
        ['Close']
      );
    }
  }

  getFileNameFromUrl(url: string): string {
    try {
      const urlObject = new URL(url);
      const pathSegments = urlObject.pathname.split('/');
      return decodeURIComponent(pathSegments.pop() || '');
    } catch (e) {
      return url;
    }
  }

  onFileSelected(event: Event): void {
    const target = event.target as HTMLInputElement;
    const file: File | null = (target.files as FileList)[0];

    if (!file) { return; }

    const maxSizeInBytes = 5 * 1024 * 1024;
    if (file.size > maxSizeInBytes) {
      alert('File is too large. Max 5 MB.');
      target.value = '';
      return;
    }

    if (file.size === 0) {
      this.showAlert("The uploaded file is empty. Please upload a valid Resume.", ['Close']);
      target.value = '';
      return;
    }

    this.selectedFile = file;
    this.stagingId = null;   // a new file: the earlier upload no longer applies
    this.selectedFileName = file.name;

    this.isParsingResume = true;
    this.showFileError = false;

    this.candidateService.parseResume(file).subscribe({
      next: (response: any) => {

        // CASE 1: Queued (Production Mode)
        const statusUpper = (response.status || '').toUpperCase();
        if ((statusUpper === 'PROCESSING' || statusUpper === 'PENDING') && response.staging_id) {
          this.stagingId = response.staging_id;
          this.startPollingResume(response.staging_id);
        }
        // CASE 2: Sync Success (Local Dev Fallback)
        else if (response.success && response.data) {
          this.stagingId = response.staging_id; // Might be present
          this.handleParsingSuccess(response.data);
        }
        // CASE 3: Immediate Duplicate/Error
        else if (response.errors) {
          const phoneErrStr = response.errors.phone_number ? JSON.stringify(response.errors.phone_number) : '';
          const emailErrStr = response.errors.email ? JSON.stringify(response.errors.email) : '';
          if (phoneErrStr.includes('unique') || emailErrStr.includes('unique')) {
            this.showAlert("Duplicate detected.", ['Close']);
          } else {
            this.showAlert("Validation error.", ['Close']);
          }
          this.isParsingResume = false;
        }
        else {
          // Unknown response structure
          this.isParsingResume = false;
          this.showAlert("Unexpected server response.", ['Close']);
        }
      },
      error: (err) => {
        this.isParsingResume = false;
        if (err.status === 409) {
          this.showAlert("Duplicate Candidate.", ['Close']);
          this.selectedFile = null;
          this.selectedFileName = '';
          target.value = '';
        } else {
          this.showAlert("Upload failed.", ['Close']);
        }
      }
    });
  }

  /**
   * Polls the status endpoint every 3 seconds for up to 1 minute.
   */
  // Add this property near your other state variables at the top of the class
  private pollSubscription?: Subscription;

  // Replace your existing startPollingResume function with this:
  private startPollingResume(stagingId: number): void {
    let attempt = 0;
    const maxAttempts = 125; // 25 attempts * 3 seconds = 75 seconds timeout

    console.log(`[Resume Parse] Starting to poll for staging_id: ${stagingId}`);

    // Native RxJS polling: start at 0ms, ping every 3000ms
    this.pollSubscription = timer(0, 3000).pipe(
      switchMap(() => {
        console.log(`[Resume Parse] Polling attempt ${attempt + 1}/${maxAttempts}...`);
        return this.candidateService.checkResumeStatus(stagingId);
      }),
      takeWhile((res: any) => {
        attempt++;
        console.log(`[Resume Parse] Backend Response:`, res);

        // Stop polling if we hit max attempts
        if (attempt >= maxAttempts) return false;

        // Keep polling if the status is still processing
        return res.status === 'PENDING' || res.status === 'PROCESSING';
      }, true) // 'true' ensures the final COMPLETED/FAILED emission triggers the 'next' block
    ).subscribe({
      next: (res: any) => {
        if (res.status === 'COMPLETED' && res.data) {
          console.log(`[Resume Parse] COMPLETED! Populating form with:`, res.data);

          let parsedData = res.data;

          // Safety Check: If Django sent the dict as a string, parse it
          if (typeof parsedData === 'string') {
            try {
              const cleanStr = parsedData.replace(/'/g, '"');
              parsedData = JSON.parse(cleanStr);
            } catch (e) {
              console.error("[Resume Parse] Failed to parse AI data string:", e);
            }
          }

          // Populate form and kill spinner
          this.handleParsingSuccess(parsedData);

        } else if (res.status === 'FAILED') {
          console.error(`[Resume Parse] FAILED:`, res.error);
          this.isParsingResume = false;
          this.showAlert("Parsing failed: " + (res.error || 'Unknown error'), ['Close']);
        }
      },
      error: (err) => {
        console.error("[Resume Parse] HTTP ERROR:", err);
        this.isParsingResume = false;
        // If this alert shows up, it means the URL is wrong or blocked by CORS
        this.showAlert(`Network error checking status: ${err.statusText}. Open Console (F12) for details.`, ['Close']);
      },
      complete: () => {
        if (this.isParsingResume) {
          console.warn("[Resume Parse] Polling timed out.");
          this.isParsingResume = false;
          this.showAlert("Parsing is taking longer than expected. Please refresh.", ['Close']);
        }
      }
    });
  }

  /**
   * Shared logic to populate the form
   */
  private handleParsingSuccess(data: any): void {
    this.isParsingResume = false; // STOP SPINNER
    this.editingCandidateId = null;

    // Populate logic
    if (data.skills) {
      if (Array.isArray(data.skills)) this.skills = data.skills;
      else this.skills = data.skills.split(',').map((s: string) => s.trim()).filter(Boolean);
      this.updateSkillsFormControl();
    }
    if (data.preferred_location) {
      if (Array.isArray(data.preferred_location)) {
        this.preferredLocationsList = data.preferred_location.map((loc: any) => {
          if (typeof loc === 'string') return { name: loc, lat: null, lng: null };
          return loc;
        });
      } else if (typeof data.preferred_location === 'string') {
        this.preferredLocationsList = data.preferred_location.split(',').map((s: string) => s.trim()).filter(Boolean).map((s: string) => ({ name: s, lat: null, lng: null }));
      }
      this.updateLocationControl('preferred_location', this.preferredLocationsList);
    }
    if (data.current_location) {
      if (typeof data.current_location === 'string') {
        this.currentLocationsList = data.current_location.split(',').map((s: string) => s.trim()).filter(Boolean).map((s: string) => ({ name: s, lat: null, lng: null }));
      } else if (Array.isArray(data.current_location)) {
        this.currentLocationsList = (data.current_location as any[]).map((loc: any) => {
          if (typeof loc === 'string') return { name: loc, lat: null, lng: null };
          return loc;
        });
      }
      this.updateLocationControl('current_location', this.currentLocationsList);
    }

    // Handle Phone Numbers
    while (this.phoneNumbersArray.length !== 0) this.phoneNumbersArray.removeAt(0);
    const rawPhones = data.phone_number || '';
    const phoneList = rawPhones.split(',').map((p: string) => p.trim()).filter(Boolean);
    if (phoneList.length > 0) phoneList.forEach(p => this.addPhoneNumber(p));
    else this.addPhoneNumber();

    this.candidateForm.patchValue({
      first_name: data.first_name,
      last_name: data.last_name,
      email: data.email,
      work_experience: data.work_experience,
      total_experience: data.total_experience || data.total_experience_years,
      relevant_experience: data.relevant_experience || data.relevant_experience_years,
      expected_ctc_min: data.expected_ctc_min,
      expected_ctc_max: data.expected_ctc_max,
      current_ctc: data.current_ctc,
      notice_period: this.matchDropdown(data.notice_period, this.noticePeriodChoices),
      gender: this.matchDropdown(data.gender, this.genderChoices),
      latest_education_level: data.latest_education_level || '',
      latest_university: data.latest_university || '',
    });

    this.showAlert("Resume parsed! Please review.", ['Close']);
  }



  populateFormWithData(data: any): void {
    if (!data) return;

    if (data.skills) {
      if (Array.isArray(data.skills)) {
        this.skills = data.skills;
      } else {
        this.skills = data.skills.split(',').map((s: string) => s.trim()).filter(Boolean);
      }
      this.updateSkillsFormControl();
    }

    if (data.preferred_location) {
      if (Array.isArray(data.preferred_location)) {
        this.preferredLocationsList = data.preferred_location.map((loc: any) => {
          if (typeof loc === 'string') return { name: loc, lat: null, lng: null };
          return loc;
        });
      } else if (typeof data.preferred_location === 'string') {
        this.preferredLocationsList = data.preferred_location.split(',').map((s: string) => s.trim()).filter(Boolean).map((s: string) => ({ name: s, lat: null, lng: null }));
      }
      this.updateLocationControl('preferred_location', this.preferredLocationsList);
    }

    if (data.current_location) {
      if (typeof data.current_location === 'string') {
        this.currentLocationsList = data.current_location.split(',').map((s: string) => s.trim()).filter(Boolean).map((s: string) => ({ name: s, lat: null, lng: null }));
      } else if (Array.isArray(data.current_location)) {
        this.currentLocationsList = (data.current_location as any[]).map((loc: any) => {
          if (typeof loc === 'string') return { name: loc, lat: null, lng: null };
          return loc;
        });
      }
      this.updateLocationControl('current_location', this.currentLocationsList);
    }

    // CHANGED: Handle Phone Numbers
    // Clear existing controls
    while (this.phoneNumbersArray.length !== 0) {
      this.phoneNumbersArray.removeAt(0);
    }

    const rawPhones = data.phone_number || '';
    const phoneList = rawPhones.split(',').map((p: string) => p.trim()).filter(Boolean);

    if (phoneList.length > 0) {
      phoneList.forEach(p => this.addPhoneNumber(p));
    } else {
      this.addPhoneNumber(); // Add at least one
    }


    this.candidateForm.patchValue({
      first_name: data.first_name,
      last_name: data.last_name,
      email: data.email,
      work_experience: data.work_experience,
      total_experience: data.total_experience,
      relevant_experience: data.relevant_experience,
      expected_ctc_min: data.expected_ctc_min,
      expected_ctc_max: data.expected_ctc_max,
      current_ctc: data.current_ctc,
      notice_period: this.matchDropdown(data.notice_period, this.noticePeriodChoices),
      gender: this.matchDropdown(data.gender, this.genderChoices),
      latest_education_level: data.latest_education_level || '',
      latest_university: data.latest_university || '',
    });
  }

  matchDropdown(value: string, options: string[]): string {
    if (!value) return '';
    const match = options.find(opt => opt.toLowerCase() === value.toLowerCase());
    return match || '';
  }

  formatLocationList(locations: any): string {
    if (!locations) return 'Not Specified';
    if (typeof locations === 'string') {
      try {
        const parsed = JSON.parse(locations);
        if (Array.isArray(parsed)) {
          return parsed.map(loc => loc.name || loc).join(', ');
        }
      } catch (e) {
        return locations;
      }
    }
    if (Array.isArray(locations)) {
      return locations.map(loc => loc.name || loc).join(', ');
    }
    return String(locations);
  }

  onSubmit(): void {
    this.candidateForm.markAllAsTouched();
    this.duplicatePhoneValidator(this.candidateForm); // Check for internal duplicates

    // The resume is optional; only first name, last name and a valid phone number block the save.
    if (this.candidateForm.invalid || this.phoneNumbersArray.invalid) {
      const invalidFields: string[] = [];

      // Collect errors for alert (only controls that are actually invalid)
      Object.keys(this.candidateForm.controls).forEach(key => {
        if (this.candidateForm.get(key)?.invalid) {
          // Handle FormArray separately for better naming
          if (key === 'phone_numbers') {
            invalidFields.push('Phone Numbers');
          } else {
            invalidFields.push(key.replace(/_/g, ' '));
          }
        }
      });

      if (this.phoneNumbersArray.errors) {
        if (this.phoneNumbersArray.errors['duplicate']) invalidFields.push('Duplicate Phone Numbers');
      }

      this.showAlert(`Please check the following fields: ${invalidFields.join(', ')}`, ['Close']);
      return;
    }

    this.isSubmitting = true;
    const formData = new FormData();

    this.buildCandidateFormData(formData);

    // Append structured location fields
    if (this.selectedCity) formData.append('city', this.selectedCity);
    if (this.selectedState) formData.append('state', this.selectedState);
    if (this.selectedPlaceId) formData.append('place_id', this.selectedPlaceId);

    if (this.stagingId) {
      formData.append('staging_id', this.stagingId.toString());
    } else if (this.selectedFile) {
      formData.append('resume', this.selectedFile);
    }

    // The logged-in recruiter is identified by the auth token on the server and saved as
    // 'Sourced by'. Do not send the recruiter's user_id here: it would be saved as the
    // candidate's own login account, which can only belong to one candidate.
    formData.append('source', this.formSource);

    const handleSuccess = (candidate: Candidate) => {
      // Every list, tab count and statistic comes from the server (no hand-built rows). A person saved
      // without an email is stored in Needs info (the server answers kind 'intake') and shows on both tabs.
      const isEdit = !!this.editingCandidateId;
      this.refreshAfterChange(isEdit ? {} : { goToFirstPage: true });
      this.isSuccessAlert = true;
      if (isEdit) {
        this.showAlert('Updated successfully!', ['Close']);
      } else if (this.serverSort === 'oldest') {
        this.showAlert('Created. The list is sorted oldest first, so the new person is on the last page.', ['Close']);
      } else if ((candidate as any)?.kind === 'intake') {
        this.showAlert('Created successfully! This person is in Needs info until the missing details are added.', ['Close']);
      } else {
        this.showAlert('Created successfully!', ['Close']);
      }
      this.onCancel();
    };

    // UPDATED ENHANCED ERROR HANDLING
    const handleError = (err: HttpErrorResponse) => {
      this.isSubmitting = false;

      // 1. Handle Backend Validation Errors (Status 400)
      if (err.status === 400 && err.error) {
        const errors = err.error;
        let alertMessages: string[] = [];

        // Check for phone_number errors specifically
        if (errors.phone_number) {
          const msg = Array.isArray(errors.phone_number) ? errors.phone_number[0] : errors.phone_number;

          // Set error on the FormArray so it shows in the UI
          this.phoneNumbersArray.setErrors({ serverError: msg });
          this.phoneNumbersArray.markAsTouched();

          alertMessages.push(msg);
        }

        // Check for email errors
        if (errors.email) {
          const msg = Array.isArray(errors.email) ? errors.email[0] : errors.email;
          this.candidateForm.get('email')?.setErrors({ serverError: msg });
          this.candidateForm.get('email')?.markAsTouched();
          alertMessages.push(msg);
        }

        // Check for non_field_errors or detail
        if (errors.detail || errors.non_field_errors) {
          alertMessages.push(errors.detail || errors.non_field_errors[0]);
        }

        // Show Alert with specific messages
        if (alertMessages.length > 0) {
          this.showAlert(alertMessages.join(' | '), ['Close']);
        } else {
          this.showAlert("Submission failed. Please check the form for errors.", ['Close']);
        }
      } else {
        // Generic server error
        this.showAlert("Server error. Please try again later.", ['Close']);
      }
    };

    if (this.editingCandidateId) {
      this.candidateService.updateCandidate(this.editingCandidateId, formData).subscribe({ next: handleSuccess, error: handleError });
    } else {
      this.candidateService.createCandidate(formData).subscribe({ next: handleSuccess, error: handleError });
    }
  }

  /**
   * Adds the form values to `formData`, skipping empty optional values (no '' , null or NaN is sent), so a
   * candidate with only first name, last name and phone is accepted by the server as a partial candidate.
   * When editing, an emptied preferred location is still sent (as []) so a recruiter can clear it.
   */
  buildCandidateFormData(formData: FormData): FormData {
    const hasValue = (v: any): boolean =>
      v !== null && v !== undefined && !(typeof v === 'number' && isNaN(v)) && String(v).trim() !== '';

    Object.keys(this.candidateForm.controls).forEach(key => {
      const value = this.candidateForm.get(key)?.value;
      if (key === 'phone_numbers') {
        const phones = (this.phoneNumbersArray.value as string[]).map(p => (p || '').trim()).filter(Boolean);
        if (phones.length) formData.append('phone_number', phones.join(', '));
      } else if (key === 'preferred_location') {
        if (this.preferredLocationsList.length || this.editingCandidateId) {
          formData.append('preferred_location', JSON.stringify(this.preferredLocationsList));
        }
      } else if (hasValue(value)) {
        formData.append(key, typeof value === 'string' ? value.trim() : value);
      }
    });
    return formData;
  }

  onCancel(): void {
    this.stagingId = null;
    this.formVisible = false;
    this.editingCandidateId = null;
    this.candidateForm.reset();
    this.submissionError = '';
    this.selectedFile = null;
    this.selectedFileName = '';
    this.isSubmitting = false;
    this.skills = [];
    this.preferredLocationsList = [];
    this.currentLocationsList = [];
    this.preferredSuggestions = [];
    this.currentSuggestions = [];
    this.showFileError = false;
  }

  allowAlphanumericOnly(event: Event): void {
    const input = event.target as HTMLInputElement;
    input.value = input.value.replace(/[^a-zA-Z0-9 .,&\/'-]/g, '');   // Sr. Developer, Sales & Marketing
    this.candidateForm.get('work_experience')?.setValue(input.value);
  }

  allowAlphabetsOnly(event: Event): void {
    const input = event.target as HTMLInputElement;
    input.value = input.value.replace(/[^a-zA-Z0-9 #+.&\/-]/g, '');   // C++, C#, Node.js, Python3, CI/CD, R&D
  }

  /** Loads the job requirements the user may use and opens the "Add to ATS" modal. */
  private loadJobsForWorkflowModal(): void {
    this.adbRequirementService.getRequirements().subscribe({
      next: (jobs: any) => {
        const allJobs = Array.isArray(jobs) ? jobs : (jobs?.results || []);
        this.availableJobs = (this.isRecruiterUser && !this.isSuperUser)
          ? allJobs.filter((job: any) => this.isUserAuthorizedForJob(job))
          : allJobs;

        if (this.availableJobs.length === 0) {
          this.showAlert("No authorized job requirements available for ATS.", ["Close"]);
          return;
        }

        this.showWorkflowModal = true;
      },
      error: () => this.showAlert("Failed to load job requirements.", ["Close"])
    });
  }

  openAddToWorkflowModal() {
    // Candidates and people from Needs info can be mixed in one selection
    const rows: any[] = this.activeTab === 'needs_info' ? this.intakePeople : this.masterCandidates;
    const chosenRows = rows.filter(r => r.selected);
    if (chosenRows.length === 0) {
      this.showAlert("Please select at least one candidate.", ["Close"]);
      return;
    }
    const withoutResume = chosenRows.filter(r => this.isIntakeRow(r) && !this.hasRowResume(r));
    if (withoutResume.length > 0) {
      this.showAlert(
        `A resume is needed before someone from Needs info can be added to a pipeline. Missing resume: ${withoutResume.map(p => this.intakeName(p)).join(', ')}. Please uncheck them or upload a resume first.`,
        ["Close"]
      );
      return;
    }
    const selected = chosenRows.filter(r => !this.isIntakeRow(r));

    const placedInCooldown = selected.filter(c => c.placement_status === 'Hired' && this.isRecentlyPlaced(c));
    if (placedInCooldown.length > 0) {
      const names = placedInCooldown.map(c => `${c.first_name} ${c.last_name}`).join(', ');
      this.showAlert(
        `The following candidate(s) are currently placed and in cooldown: ${names}. Ongoing interview pipelines can continue, but adding them to new requirements is restricted. Please uncheck them to proceed.`,
        ["Close"]
      );
      return;
    }

    this.selectedCandidateCount = chosenRows.length;
    this.selectedJobId = null;
    this.loadJobsForWorkflowModal();
  }

  closeWorkflowModal() {
    this.showWorkflowModal = false;
  }

  confirmAddToWorkflow() {
    if (!this.selectedJobId) return;

    this.isActionLoading = true;

    const rows: any[] = this.activeTab === 'needs_info' ? this.intakePeople : this.masterCandidates;
    const chosen = rows.filter(r => r.selected && r.id);
    const selectedIds = chosen.filter(r => !this.isIntakeRow(r)).map(r => r.id as number);
    const intakeIds = chosen.filter(r => this.isIntakeRow(r)).map(r => r.id as number);

    this.candidateService.addCandidatesToJob(this.selectedJobId, selectedIds, intakeIds).subscribe({
      next: (res: any) => {
        this.isActionLoading = false;
        this.closeWorkflowModal();

        let msg = '';
        if (res.no_resume_skipped > 0) {
          msg = `Added ${res.added}. Note: ${res.no_resume_skipped} skipped because they have no resume.`;
        } else if (res.cooldown_skipped > 0) {
          msg = `Added ${res.added}. Note: ${res.cooldown_skipped} candidate(s) were skipped as they are currently placed in cooldown.`;
        } else if (res.existing > 0) {
          msg = `Added ${res.added}. Note: ${res.existing} already in workflow.`;
        } else {
          msg = `Successfully added ${res.added} candidate(s).`;
        }

        this.showAlert(msg, ["Close"]);
        this.masterCandidates.forEach(c => c.selected = false);
        this.intakePeople.forEach(c => c.selected = false);
        this.updateSelectAllState();
      },
      error: (err) => {
        this.isActionLoading = false;
        this.closeWorkflowModal();
        this.showAlert("Failed to add candidates to workflow.", ["Close"]);
      }
    });
  }

  openRatingModal(candidate: any): void {
    this.ratingCandidate = candidate;
    this.showRatingModal = true;
    this.selectedRatingJobId = null;
    this.ratingNotes = '';
    this.criteriaScores = {};
    this.selectedRatingCategory = 'Technical-IT';

    this.adbRequirementService.getRequirements().subscribe({
      next: (jobs: any) => {
        const allJobs = Array.isArray(jobs) ? jobs : (jobs?.results || []);
        this.availableJobs = (this.isRecruiterUser && !this.isSuperUser)
          ? allJobs.filter((job: any) => this.isUserAuthorizedForJob(job))
          : allJobs;
      }
    });

    this.onRatingCategoryChange(this.selectedRatingCategory);

    if (this.isIntakeRow(candidate)) {
      this.candidateService.getIntakeRatings(candidate.id).subscribe({
        next: (history) => { this.candidateRatings = history; },
        error: (err) => { console.error("Failed to load rating history", err); }
      });
      return;
    }

    const candId = this.activeTab !== 'registered' ? candidate.id : (candidate.sourced_data?.id || null);
    if (candId) {
      this.candidateService.getCandidateRatings(candId).subscribe({
        next: (history) => {
          this.candidateRatings = history;
        },
        error: (err) => {
          console.error("Failed to load rating history", err);
        }
      });
    } else {
      this.candidateRatings = [];
    }
  }
  isExportingCandidates: boolean = false;

  exportCandidatesData(): void {
    if (!this.isSuperUser) return;
    this.isExportingCandidates = true;
    this.superAdminService.exportCandidates().subscribe({
      next: (blob: Blob) => {
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'candidates_export.zip';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
        this.isExportingCandidates = false;
        this.showAlert('Export completed successfully.', ['Close']);
      },
      error: (err) => {
        console.error('Export error:', err);
        this.isExportingCandidates = false;
        this.showAlert('Failed to export candidate data.', ['Close']);
      }
    });
  }

  onRatingCategoryChange(category: string): void {
    this.selectedRatingCategory = category;
    this.candidateService.getRatingCriteria(category).subscribe({
      next: (criteria) => {
        const list = Array.isArray(criteria) && criteria.length > 0
          ? criteria
          : (this.DEFAULT_CRITERIA_BY_CATEGORY[category] || []);
        this.ratingCriteria = [...list].sort((a, b) => a.display_order - b.display_order);
        this.criteriaScores = {};
        this.ratingCriteria.forEach(c => {
          this.criteriaScores[c.criterion_key] = 0;
        });
      },
      error: (err) => {
        console.error("Failed to load rating criteria, falling back to defaults", err);
        const fallback = this.DEFAULT_CRITERIA_BY_CATEGORY[category] || [];
        this.ratingCriteria = [...fallback].sort((a, b) => a.display_order - b.display_order);
        this.criteriaScores = {};
        this.ratingCriteria.forEach(c => {
          this.criteriaScores[c.criterion_key] = 0;
        });
      }
    });
  }

  closeRatingModal(): void {
    this.showRatingModal = false;
    this.ratingCandidate = null;
    this.ratingCriteria = [];
    this.candidateRatings = [];
    this.criteriaScores = {};
  }

  submitRating(): void {
    const scoresPayload: { criterion_key: string; score: number }[] = [];
    let hasUnrated = false;

    for (const criterion of this.ratingCriteria) {
      const score = Number(this.criteriaScores[criterion.criterion_key]);
      if (!score || score < 1 || score > 4) {
        hasUnrated = true;
        break;
      }
      scoresPayload.push({
        criterion_key: criterion.criterion_key,
        score: score
      });
    }

    if (hasUnrated) {
      this.showAlert("Please select a rating for all criteria.", ["Close"]);
      return;
    }

    const isIntake = this.isIntakeRow(this.ratingCandidate);
    const isSourced = this.activeTab !== 'registered' && !isIntake;
    const payload: any = {
      job_requirement_id: this.selectedRatingJobId,
      rating_category: this.selectedRatingCategory,
      notes: this.ratingNotes,
      scores: scoresPayload
    };

    if (isSourced) {
      payload.candidate_id = this.ratingCandidate.id;
    } else if (isIntake) {
      payload.intake_id = this.ratingCandidate.id;
    } else {
      const candId = this.ratingCandidate.sourced_data?.id;
      if (candId) {
        payload.candidate_id = candId;
      } else {
        payload.user_id = this.ratingCandidate.user_id;
      }
    }

    this.isActionLoading = true;
    this.candidateService.submitRating(payload).subscribe({
      next: (newRating) => {
        this.isActionLoading = false;

        if (isSourced || isIntake) {
          this.setRowRating(isIntake ? 'intake' : 'candidate', this.ratingCandidate.id, newRating.overall_score);
        } else {
          const user = this.registeredCandidates.find(u => u.user_id === this.ratingCandidate.user_id);
          if (user) {
            if (!user.sourced_data) {
              user.sourced_data = {
                id: newRating.candidate,
                work_experience: 'Not Specified',
                skills: 'Not Specified',
                current_location: 'Not Specified',
                preferred_location: 'Not Specified',
                current_ctc: 'Fresher',
                total_experience: 0,
                relevant_experience: 0,
                source: 'External',
                resume: null,
                latest_rating_score: newRating.overall_score
              } as any;
            } else {
              user.sourced_data.latest_rating_score = newRating.overall_score;
              user.sourced_data.id = newRating.candidate;
            }
          }
        }

        this.applyFiltersAndSort();
        this.showAlert("Rating submitted successfully!", ["Close"]);
        this.closeRatingModal();
      },
      error: (err) => {
        this.isActionLoading = false;
        console.error("Failed to submit rating", err);
        const errMsg = err.error?.detail || err.error?.non_field_errors?.[0] || "Failed to submit rating. Please try again.";
        this.showAlert(errMsg, ["Close"]);
      }
    });
  }

  deleteRating(ratingId: number): void {
    this.alertMessage = 'Are you sure you want to delete this rating entry?';
    this.alertButtons = ['Cancel', 'Delete'];

    this.pendingAction = () => {
      this.isActionLoading = true;
      this.candidateService.deleteRating(ratingId).subscribe({
        next: () => {
          this.isActionLoading = false;
          this.candidateRatings = this.candidateRatings.filter(r => r.id !== ratingId);

          const latest = this.candidateRatings[0];
          const latestScore = latest ? latest.overall_score : null;

          if (this.activeTab !== 'registered') {
            this.setRowRating(this.isIntakeRow(this.ratingCandidate) ? 'intake' : 'candidate', this.ratingCandidate.id, latestScore);
          } else {
            const user = this.registeredCandidates.find(u => u.user_id === this.ratingCandidate.user_id);
            if (user && user.sourced_data) {
              user.sourced_data.latest_rating_score = latestScore;
            }
          }
          this.applyFiltersAndSort();
          this.showAlert('Rating deleted successfully.', ['Close']);
        },
        error: (err) => {
          this.isActionLoading = false;
          console.error("Failed to delete rating", err);
          this.showAlert('Error: Could not delete rating. Only superusers are authorized.', ['Close']);
        }
      });
    };
    this.isAlertVisible = true;
  }

  getScoreLabels(labelPreset: string): string[] {
    if (labelPreset === 'communication') {
      return ['Needs Improvement', 'Average', 'Fluent', 'Native'];
    } else if (labelPreset === 'proficiency') {
      return ['Beginner', 'Intermediate', 'Advanced', 'Expert'];
    }
    return ['Needs Improvement', 'Average', 'Good', 'Excellent'];
  }

  trackByCandidate(index: number, candidate: any): string {
    return `${candidate?.kind || 'candidate'}-${candidate?.id}`;
  }

  // =========================================================
  // UI HELPER METHODS (for table layout)
  // =========================================================

  getInitials(candidate: any): string {
    const first = candidate.first_name?.charAt(0) || '';
    const last = candidate.last_name?.charAt(0) || '';
    return (first + last).toUpperCase();
  }

  getInitialsFromUser(user: any): string {
    const first = user.first_name?.charAt(0) || '';
    const last = user.last_name?.charAt(0) || '';
    return (first + last).toUpperCase();
  }

  getSkillsList(skills: string): { visible: string[], overflow: number } {
    if (!skills) return { visible: [], overflow: 0 };
    const all = skills.split(',').map(s => s.trim()).filter(Boolean);
    return {
      visible: all.slice(0, 3),
      overflow: Math.max(0, all.length - 3)
    };
  }

  getSourceClass(source: string): string {
    if (!source) return 'direct';
    const s = source.toLowerCase();
    if (s.includes('linkedin')) return 'linkedin';
    if (s.includes('naukri')) return 'naukri';
    if (s.includes('indeed')) return 'indeed';
    if (s.includes('referral')) return 'referral';
    if (s.includes('direct')) return 'direct';
    return 'external';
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

  getActiveFilterChips(): { label: string, value: string, key: string }[] {
    const chips: { label: string, value: string, key: string }[] = [];
    if (!this.filterForm) return chips;
    const vals = this.filterForm.value;
    if (vals.name) chips.push({ label: 'Name', value: vals.name, key: 'name' });
    if (vals.location) chips.push({ label: 'Location', value: vals.location, key: 'location' });
    if (vals.skills) chips.push({ label: 'Skills', value: vals.skills, key: 'skills' });
    if (vals.current_ctc) chips.push({ label: 'CTC', value: vals.current_ctc, key: 'current_ctc' });
    if (vals.email) chips.push({ label: 'Email', value: vals.email, key: 'email' });
    if (vals.phone) chips.push({ label: 'Phone', value: vals.phone, key: 'phone' });
    if (this.filterUnrated) chips.push({ label: 'Unrated', value: 'Only', key: 'unrated' });
    if (this.filterOverallRating) chips.push({ label: 'Min Rating', value: this.filterOverallRating + '+', key: 'rating' });
    if (this.searchQuery) chips.push({ label: 'Search', value: this.searchQuery, key: 'search' });
    return chips;
  }

  removeFilterChip(key: string): void {
    if (key === 'unrated') {
      this.filterUnrated = false;
    } else if (key === 'rating') {
      this.filterOverallRating = '';
    } else if (key === 'search') {
      this.searchQuery = '';
      this.onSearchChange();
      return;
    } else {
      this.filterForm.get(key)?.setValue('');
    }
    this.applyFiltersAndSort();
  }

  onSearchChange(): void {
    if (this.activeTab === 'needs_info') {
      this.intakeSearch$.next();   // the Needs info list is searched on the server
      return;
    }
    if (this.activeTab === 'registered') {
      // Registered users are loaded as one full list, so filtering by name or email covers all of them
      const q = (this.searchQuery || '').trim();
      this.filterForm?.get('name')?.setValue(q.includes('@') ? '' : q);
      this.filterForm?.get('email')?.setValue(q.includes('@') ? q : '');
      this.applyFiltersAndSort();
      return;
    }
    // Sourced Database: searched on the server across every page (partial, case-insensitive), back to page 1
    this.sourcedSearch$.next();
  }
}
