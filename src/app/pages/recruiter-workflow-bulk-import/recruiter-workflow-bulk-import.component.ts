import { Component, OnInit, OnDestroy, HostListener } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule, Router, ActivatedRoute } from '@angular/router';
import { HttpResponse } from '@angular/common/http';
import { RecruiterSidebarComponent } from '../../components/recruiter-sidebar/recruiter-sidebar.component';
import { AlertMessageComponent } from '../../components/alert-message/alert-message.component';
import {
  RecruiterWorkflowBulkImportService,
  UploadBatchDetail,
  ResumeBatchDetail,
  UnmatchedResumeItem,
  ErrorLogItem,
  HeaderPreviewResponse,
  SheetLayoutOptions,
  HeaderResolutionItem,
  CanonicalFieldMeta,
  ExportableField,
  ReportFieldsResponse,
  ReportGenerateRequest,
  ReportApprovalRequest,
  ImportPreviewSummary
} from '../../services/recruiter-workflow-bulk-import.service';
import { ImportReviewGridComponent } from '../../components/import-review-grid/import-review-grid.component';
import {
  ImportWizardStepperComponent,
  ImportWizardStep,
  WizardStepInfo
} from '../../components/import-wizard-stepper/import-wizard-stepper.component';
import { ApprovalNotificationService } from '../../services/approval-notification.service';
import {
  RecruiterWorkflowCandidateService,
  Candidate
} from '../../services/recruiter-workflow-candidate.service';

import { Subscription, Subject } from 'rxjs';
import { finalize, debounceTime, distinctUntilChanged } from 'rxjs/operators';

import { NotificationBellComponent } from '../../components/notification-bell/notification-bell.component';
import { tokenStore } from '../../utils/token-store';
import { saveDownload } from '../../utils/save-download';

@Component({
  standalone: true,
  selector: 'app-bulk-import',
  templateUrl: './recruiter-workflow-bulk-import.component.html',
  styleUrls: ['./recruiter-workflow-bulk-import.component.css'],
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    RecruiterSidebarComponent,
    AlertMessageComponent,
    NotificationBellComponent,
    ImportReviewGridComponent,
    ImportWizardStepperComponent
  ]
})
export class RecruiterWorkflowBulkImportComponent implements OnInit, OnDestroy {
  // Navigation / Tabs
  activeTab: 'history' | 'upload' | 'live' | 'unmatched' | 'reports' | 'approvals' = 'history';
  historySubTab: 'trackers' | 'resumes' = 'trackers';


  // Loading States
  isLoading: boolean = false;
  isUploadingTracker: boolean = false;
  isUploadingResumes: boolean = false;
  isPreviewingHeaders: boolean = false;
  isProcessing: boolean = false;
  isReconciling: boolean = false;
  isLoadingHistory: boolean = false;
  isLoadingErrors: boolean = false;
  isLoadingUnmatched: boolean = false;
  isResolving: boolean = false;

  // Dual-Dropzone Files
  selectedTrackerFile: File | null = null;
  selectedResumeFiles: File[] = [];
  trackerUploadErrorMsg: string | null = null;
  resumeUploadErrorMsg: string | null = null;
  duplicateTrackerConflict: any = null;
  duplicateResumeConflict: any = null;

  get hasResumeFiles(): boolean {
    return this.selectedResumeFiles.length > 0;
  }

  get totalResumeFilesSize(): number {
    return this.selectedResumeFiles.reduce((acc, f) => acc + f.size, 0);
  }

  get isSingleZip(): boolean {
    return this.selectedResumeFiles.length === 1 && this.selectedResumeFiles[0].name.toLowerCase().endsWith('.zip');
  }

  get resumeFilesSummary(): string {
    if (this.selectedResumeFiles.length === 0) return '';
    if (this.isSingleZip) {
      return this.selectedResumeFiles[0].name;
    }
    if (this.selectedResumeFiles.length === 1) {
      return this.selectedResumeFiles[0].name;
    }
    return `${this.selectedResumeFiles[0].name} and ${this.selectedResumeFiles.length - 1} more file(s)`;
  }

  // Import wizard state
  step: ImportWizardStep = 'upload';
  previewData: HeaderPreviewResponse | null = null;
  userCustomMapping: Record<string, string> = {};
  canonicalFieldsList: CanonicalFieldMeta[] = [];
  previewReportItems: HeaderResolutionItem[] = [];
  missingRequiredFields: string[] = [];
  headerRowIndex: number = 0;
  /** Sheet the recruiter picked and the header row they typed; null means "found automatically". */
  sheetOverride: string | null = null;
  headerRowOverride: number | null = null;
  showHeaderRowEditor: boolean = false;
  /** Sheets ticked for import, when the workbook has several. */
  selectedSheets: string[] = [];
  /** The sheets of this upload (or waiting from earlier), each with its own review. */
  previews: ImportPreviewSummary[] = [];
  skippedSheets: { sheet: string; reason: string }[] = [];
  waitingPreviews: ImportPreviewSummary[] = [];
  private previewPolls: Subscription[] = [];
  headerRowInput: number | string | null = null;
  previewId: string | null = null;
  previewSummary: ImportPreviewSummary | null = null;
  previewCounts: Record<string, number> = {};
  isCreatingPreview: boolean = false;
  isExecuting: boolean = false;
  isDownloadingProblems: boolean = false;
  mapErrorMsg: string | null = null;
  importErrorMsg: string | null = null;
  showLeaveReviewConfirm: boolean = false;
  pendingStep: ImportWizardStep | null = null;
  resultsJobId: string | null = null;

  // Batch History State
  recentTrackerBatches: UploadBatchDetail[] = [];
  recentResumeBatches: ResumeBatchDetail[] = [];
  searchQuery: string = '';
  statusFilter: string = '';
  historyPage: number = 1;
  historyPageSize: number = 20;
  historyTotalCount: number = 0;
  resumeHistoryTotalCount: number = 0;
  resumeHistoryPage: number = 1;
  /** The newest uploads, whatever the list is searched or paged to: header figures and pickers. */
  latestTrackerBatches: UploadBatchDetail[] = [];
  latestResumeBatches: ResumeBatchDetail[] = [];
  latestTrackerTotal: number = 0;
  latestResumeTotal: number = 0;
  historyFailed = false;
  resumeHistoryFailed = false;
  unmatchedFailed = false;
  approvalsFailed = false;
  myRequestsFailed = false;
  progressCheckFailed = false;
  resumeCheckFailed = false;
  previewCheckFailed = false;
  private historySearch$ = new Subject<string>();
  private historySearchSub?: Subscription;
  private historyRequest?: Subscription;
  private resumeHistoryRequest?: Subscription;
  private unmatchedRequest?: Subscription;

  // Live Batch Execution State
  currentTrackerBatch: UploadBatchDetail | null = null;
  currentResumeBatch: ResumeBatchDetail | null = null;
  activeLiveType: 'tracker' | 'resume' = 'tracker';
  private pollingSub: Subscription | null = null;
  private resumePollingSub: Subscription | null = null;


  // Error Logs State
  errorLogs: ErrorLogItem[] = [];
  errorPage: number = 1;
  errorPageSize: number = 20;
  errorTotalCount: number = 0;
  selectedSheetFilter: string = '';

  // Unmatched Resumes Resolver State
  unmatchedResumes: UnmatchedResumeItem[] = [];
  unmatchedPage: number = 1;
  unmatchedPageSize: number = 20;
  unmatchedTotalCount: number = 0;
  selectedUnmatchedBatchFilter: string = '';

  // Manual Resolution Modal & Candidate Lookup State
  showResolveModal: boolean = false;
  activeResolvingResume: UnmatchedResumeItem | null = null;
  candidateSearchTerm: string = '';
  private candidateSearch$ = new Subject<string>();
  private candidateRequest?: Subscription;
  private candidateSearchSub?: Subscription;
  filteredCandidates: Candidate[] = [];
  selectedCandidateForResolve: Candidate | null = null;
  isLoadingCandidates: boolean = false;

  // Raw Data Modal
  showRawDataModal: boolean = false;
  selectedRawDataSnippet: any = null;

  // Dynamic Report Generator State
  reportDatePreset: 'last_7_days' | 'last_30_days' | 'this_month' | 'last_month' | 'last_3_months' | 'last_6_months' | 'custom' = 'last_7_days';
  reportDateFrom: string = '';
  reportDateTo: string = '';
  reportFormat: 'xlsx' | 'csv' = 'xlsx';
  reportBatchFilter: string = '';
  reportSourceFilter: string = '';
  availableReportFields: ExportableField[] = [];
  reportCategories: string[] = [];
  selectedReportFields: string[] = [];
  isGeneratingReport: boolean = false;
  isLoadingReportFields: boolean = false;
  reportSuccessMsg: string | null = null;
  reportErrorMsg: string | null = null;

  // Alert State
  showAlert: boolean = false;
  alertMessage: string = '';
  alertButtons: string[] = ['OK'];

  // Report Approval Workflow State
  approvalRequests: ReportApprovalRequest[] = [];
  myApprovalRequests: ReportApprovalRequest[] = [];
  pendingApprovalCount: number = 0;
  unreadApprovalCount: number = 0;
  isLoadingApprovals: boolean = false;
  isLoadingMyRequests: boolean = false;
  isActingOnApproval: boolean = false;
  approvalStatusFilter: string = '';
  approvalPage: number = 1;
  approvalTotalCount: number = 0;
  showApprovalPendingModal: boolean = false;
  lastApprovalCandidateCount: number = 0;
  lastApprovalThreshold: number = 50;
  private approvalNotificationSub: Subscription | null = null;
  private pendingCountSub: Subscription | null = null;
  private unreadApprovalSub: Subscription | null = null;

  // User Authentication & RBAC State
  currentUserId: string | null = null;
  currentUserType: string = 'recruiter';
  isSuperAdmin: boolean = false;

  get isRecruiterRole(): boolean {
    return this.currentUserType === 'recruiter' && !this.isSuperAdmin;
  }

  get todayDateStr(): string {
    return this.formatDateToYMD(new Date());
  }

  get minRecruiterDate(): string {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    return this.formatDateToYMD(d);
  }

  get myPendingApprovalCount(): number {
    return this.myApprovalRequests.filter(r => r.status === 'PENDING').length;
  }

  get myApprovedReportCount(): number {
    return this.myApprovalRequests.filter(r => r.status === 'APPROVED').length;
  }

  get filteredMyApprovalRequests(): ReportApprovalRequest[] {
    if (!this.approvalStatusFilter) {
      return this.myApprovalRequests;
    }
    return this.myApprovalRequests.filter(r => r.status === this.approvalStatusFilter);
  }

  /** The one progress bar of the wizard: what is being worked on now, or null. */
  get work(): { step: string; percent: number | null; detail: string; skeleton: boolean } | null {
    const wait = (step: string, percent: number | null, detail: string) => ({ step, percent, detail, skeleton: true });
    if (this.isPreviewingHeaders || this.isCreatingPreview) {
      const sent = this.bulkImportService.uploadProgress.value;
      if (sent !== null) { return wait('Uploading', sent, 'Sending your file'); }
      return wait('Reading', null, this.isCreatingPreview ? 'Reading your rows' : 'Reading the columns');
    }
    const sheet = this.previewSummary;
    if (this.step === 'review' && sheet?.status === 'reading') {
      return wait('Reading', sheet.read_percent || 0, `${sheet.rows_read || 0} rows so far`);
    }
    if (this.step === 'review' && sheet?.status === 'checking') {
      const checked = sheet.rows_checked || 0;
      const total = sheet.rows_read || 0;
      return wait('Checking', total ? Math.round((100 * checked) / total) : 0, `${checked} of ${total} rows`);
    }
    if (this.step !== 'import') { return null; }
    const job = this.currentTrackerBatch;
    const detail = !job ? 'Starting...'
      : job.status === 'PENDING' ? 'Waiting to start'
      : `${job.success_rows + job.failed_rows} of ${job.total_rows || this.importRowCount} rows`;
    return { step: 'Importing', percent: this.getProgressPercentage(job), detail, skeleton: false };
  }

  private checkedForRunningImport = false;

  /** Coming back to the page while my own import runs: show its progress again. */
  private followRunningImport(batches: UploadBatchDetail[]): void {
    if (this.checkedForRunningImport) { return; }
    this.checkedForRunningImport = true;
    if (this.step !== 'upload' || this.selectedTrackerFile || !this.currentUserId) { return; }
    const running = batches.find(b => (b.status === 'PENDING' || b.status === 'PROCESSING')
      && String(b.uploaded_by_id) === this.currentUserId);
    if (running) { this.startWizardImport(running.id, running); }
  }

  constructor(
    private bulkImportService: RecruiterWorkflowBulkImportService,
    private candidateService: RecruiterWorkflowCandidateService,
    private approvalNotificationService: ApprovalNotificationService,
    private router: Router,
    private route: ActivatedRoute
  ) {}

  ngOnInit(): void {
    this.initCurrentUser();
    this.loadBatchHistory();
    this.loadResumeBatches();
    this.loadUnmatchedResumes();
    this.loadWaitingPreviews();
    this.candidateSearchSub = this.candidateSearch$.pipe(debounceTime(300)).subscribe(term => this.searchCandidates(term));
    this.historySearchSub = this.historySearch$.pipe(debounceTime(300), distinctUntilChanged())
      .subscribe(() => this.reloadHistory());
    this.applyDatePreset(this.isRecruiterRole ? 'last_7_days' : 'last_30_days');

    // Handle deep-linked query parameters (e.g. ?tab=approvals)
    this.route.queryParams.subscribe(params => {
      if (params && params['tab']) {
        const tab = params['tab'];
        if (['history', 'upload', 'live', 'unmatched', 'reports', 'approvals'].includes(tab)) {
          this.setTab(tab as any);
        }
      }
    });

    // Real-time Approval Notifications
    // Synchronize unread count with bell badge and sidebar Import badge
    this.unreadApprovalSub = this.approvalNotificationService.unreadCount.subscribe(count => {
      this.unreadApprovalCount = count;
    });

    if (this.isSuperAdmin) {
      this.loadPendingCount();
      this.approvalNotificationService.startListeningForSuperAdmin();
      this.pendingCountSub = this.approvalNotificationService.pendingCount.subscribe(count => {
        this.pendingApprovalCount = count;
      });
      this.approvalNotificationSub = this.approvalNotificationService.notificationEvents.subscribe(ev => {
        if (ev.type === 'NEW_REQUEST') {
          this.loadPendingCount();
          if (this.activeTab === 'approvals') {
            this.loadApprovalRequests(this.approvalPage);
          }
        }
      });
    } else if (this.isRecruiterRole) {
      this.loadMyApprovalRequests();
      if (this.currentUserId) {
        this.approvalNotificationService.startListeningForRecruiter(this.currentUserId);
        this.approvalNotificationSub = this.approvalNotificationService.notificationEvents.subscribe(ev => {
          if (ev.type === 'STATUS_CHANGE') {
            this.loadMyApprovalRequests();
          }
        });
      }
    }
  }

  initCurrentUser(): void {
    this.currentUserId = localStorage.getItem('user_id') || localStorage.getItem('userId');
    this.currentUserType = (
      localStorage.getItem('userType') ||
      localStorage.getItem('user_type') ||
      localStorage.getItem('user_role') ||
      'recruiter'
    ).toLowerCase();
    this.isSuperAdmin = localStorage.getItem('isSuperUser') === 'true' || this.currentUserType === 'admin';

    // Fallback: Check decoded JWT token if fields missing in localStorage
    if (!this.currentUserId || !this.currentUserType) {
      const token = tokenStore.getAccess() || localStorage.getItem('token') || localStorage.getItem('auth_token');
      if (token) {
        try {
          const parts = token.split('.');
          if (parts.length === 3) {
            const payload = JSON.parse(atob(parts[1]));
            if (!this.currentUserId && (payload.user_id || payload.userId || payload.sub)) {
              this.currentUserId = String(payload.user_id || payload.userId || payload.sub);
            }
            if (payload.user_type || payload.role) {
              this.currentUserType = String(payload.user_type || payload.role).toLowerCase();
            }
            if (payload.is_superuser !== undefined) {
              this.isSuperAdmin = payload.is_superuser === true || this.currentUserType === 'admin';
            }
          }
        } catch (e) {
          console.warn('Could not decode auth token for RBAC:', e);
        }
      }
    }
  }

  canDeleteBatch(batch: UploadBatchDetail | ResumeBatchDetail | null | undefined): boolean {
    if (!batch) return false;
    // Admins and Super Admins have universal deletion rights across all uploads
    if (this.currentUserType === 'admin' || this.isSuperAdmin) {
      return true;
    }
    // Recruiters can only delete batches they uploaded themselves
    if (this.currentUserType === 'recruiter') {
      const batchOwnerId = (batch as any).uploaded_by_id;
      return !!this.currentUserId && !!batchOwnerId && String(batchOwnerId) === String(this.currentUserId);
    }
    return false;
  }

  ngOnDestroy(): void {
    this.candidateSearchSub?.unsubscribe();
    this.historySearchSub?.unsubscribe();
    this.historyRequest?.unsubscribe();
    this.resumeHistoryRequest?.unsubscribe();
    this.unmatchedRequest?.unsubscribe();
    this.candidateRequest?.unsubscribe();
    this.stopPolling();
    this.stopResumePolling();
    this.stopPreviewPolls();
    this.stopPreparingWatch();
    if (this.approvalNotificationSub) {
      this.approvalNotificationSub.unsubscribe();
      this.approvalNotificationSub = null;
    }
    if (this.pendingCountSub) {
      this.pendingCountSub.unsubscribe();
      this.pendingCountSub = null;
    }
    if (this.unreadApprovalSub) {
      this.unreadApprovalSub.unsubscribe();
      this.unreadApprovalSub = null;
    }
  }

  // ==========================================
  // TAB NAVIGATION
  // ==========================================
  setTab(tab: 'history' | 'upload' | 'live' | 'unmatched' | 'reports' | 'approvals'): void {
    this.activeTab = tab;
    if (tab === 'history') {
      this.loadBatchHistory();
      this.loadResumeBatches();
    } else if (tab === 'upload') {
      this.loadWaitingPreviews();
    } else if (tab === 'unmatched') {
      this.loadUnmatchedResumes();
    } else if (tab === 'reports') {
      if (this.availableReportFields.length === 0) {
        this.loadReportFields();
      }
      if (!this.reportDateFrom && !this.reportDateTo) {
        this.applyDatePreset(this.isRecruiterRole ? 'last_7_days' : 'last_30_days');
      }
    } else if (tab === 'approvals') {
      this.approvalNotificationService.markNotificationsAsSeen();
      if (this.isSuperAdmin) {
        this.loadApprovalRequests(1);
      } else {
        this.loadMyApprovalRequests();
      }
    }
  }


  setHistorySubTab(subTab: 'trackers' | 'resumes'): void {
    this.historySubTab = subTab;
  }

  // ==========================================
  // STATS GETTERS
  // ==========================================
  get totalBatchesCount(): number {
    return (this.latestTrackerTotal || this.latestTrackerBatches.length) +
           (this.latestResumeTotal || this.latestResumeBatches.length);
  }

  private serverImported: number | null = null;
  private serverMatched: number | null = null;

  get totalImportedCandidates(): number {
    return this.serverImported ?? this.latestTrackerBatches.reduce((acc, b) => acc + (b.success_rows || 0), 0);
  }

  get totalMatchedResumes(): number {
    return this.serverMatched ?? this.latestResumeBatches.reduce((acc, b) => acc + (b.matched_files || 0), 0);
  }

  /** The header figures come from the history lists: nothing to show when those never arrived. */
  get figuresMissing(): boolean {
    return (this.historyFailed && !this.latestTrackerBatches.length) ||
           (this.resumeHistoryFailed && !this.latestResumeBatches.length);
  }

  get totalUnmatchedResumesCount(): number {
    return this.unmatchedTotalCount;
  }

  get activeProcessingCount(): number {
    const activeTrackers = this.latestTrackerBatches.filter(
      b => b.status === 'PROCESSING' || b.status === 'PENDING'
    ).length;
    const activeResumes = this.latestResumeBatches.filter(
      b => b.status === 'PROCESSING' || b.status === 'PENDING'
    ).length;
    return activeTrackers + activeResumes;
  }

  getDisplayFileName(filename: string | null | undefined): string {
    if (!filename) return 'Unnamed File';
    const baseName = filename.split('/').pop()?.split('\\').pop() || filename;
    const clean = baseName
      .replace(/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}_?/, '')
      .replace(/^[0-9a-fA-F]{32}_?/, '');
    return clean || baseName;
  }

  // ==========================================
  // DUAL DROPZONE FILE SELECTION
  // ==========================================
  onTrackerFileSelected(event: any): void {
    const file = event.target.files?.[0];
    if (file) {
      this.selectedTrackerFile = file;
      this.resetPreviewState();
      this.trackerUploadErrorMsg = null;
      this.duplicateTrackerConflict = null;
    }
  }

  onTrackerDrop(event: DragEvent): void {
    event.preventDefault();
    if (event.dataTransfer?.files?.length) {
      this.selectedTrackerFile = event.dataTransfer.files[0];
      this.resetPreviewState();
      this.trackerUploadErrorMsg = null;
      this.duplicateTrackerConflict = null;
    }
  }

  removeTrackerFile(): void {
    this.selectedTrackerFile = null;
    this.resetPreviewState();
    this.trackerUploadErrorMsg = null;
    this.duplicateTrackerConflict = null;
  }

  onZipFileSelected(event: any): void {
    const files = event.target.files;
    if (files && files.length > 0) {
      this.selectedResumeFiles = Array.from(files);
      this.resumeUploadErrorMsg = null;
      this.duplicateResumeConflict = null;
    }
  }

  onZipDrop(event: DragEvent): void {
    event.preventDefault();
    if (event.dataTransfer?.files?.length) {
      this.selectedResumeFiles = Array.from(event.dataTransfer.files);
      this.resumeUploadErrorMsg = null;
      this.duplicateResumeConflict = null;
    }
  }

  removeZipFile(): void {
    this.selectedResumeFiles = [];
    this.resumeUploadErrorMsg = null;
    this.duplicateResumeConflict = null;
  }

  onDragOver(event: DragEvent): void {
    event.preventDefault();
  }

  // ==========================================
  // IMPORT WIZARD (Upload -> Map columns -> Review rows -> Import -> Results)
  // ==========================================
  get wizardSteps(): WizardStepInfo[] {
    const items = this.previewReportItems;
    const used = items.filter(i => (this.userCustomMapping[i.column_index.toString()] || i.canonical) !== '_unmapped').length;
    const needInfo = this.previewCounts['created_incomplete'] || 0;
    return [
      { key: 'upload', label: 'Upload', sub: this.selectedTrackerFile?.name || (this.hasResumeFiles ? this.resumeFilesSummary : '') },
      { key: 'map', label: 'Map columns', sub: items.length ? `${used} of ${items.length} used` : '' },
      { key: 'review', label: 'Review rows', sub: this.previewId ? (needInfo ? `${needInfo} need info` : 'Nothing is saved yet') : '' },
      { key: 'import', label: 'Import', sub: 'Runs in background' },
      { key: 'results', label: 'Results', sub: 'Counts and problem rows' },
    ];
  }

  /** Once the import has started the earlier steps can no longer be reopened. */
  get wizardLocked(): boolean {
    return this.step === 'import' || this.step === 'results';
  }

  /** Mandatory fields that no column is mapped to. Preferred location is never required: Location fills it. */
  get missingRequiredList(): string[] {
    const mapped = new Set(Object.values(this.userCustomMapping));
    const required = this.canonicalFieldsList.filter(f => f.required);
    if (required.length === 0) {
      return [['email', 'Email Address'], ['phone', 'Phone Number']].filter(([k]) => !mapped.has(k)).map(([, l]) => l);
    }
    return required.filter(f => !mapped.has(f.key)).map(f => f.label);
  }

  /** At least one column is mapped to a field. Import is never blocked by unmapped mandatory fields. */
  get hasMappedColumn(): boolean {
    return Object.values(this.userCustomMapping).some(v => !!v && v !== '_unmapped');
  }

  get canContinueFromMap(): boolean {
    return !!this.previewData && this.hasMappedColumn && !this.isCreatingPreview
      && (this.sheetNames.length < 2 || this.sheetsToImport.length > 0);
  }

  /** A Location column is mapped but no Preferred location column: the server uses Location as preferred location. */
  get showLocationHint(): boolean {
    const mapped = new Set(Object.values(this.userCustomMapping));
    return mapped.has('current_location') && !mapped.has('preferred_location');
  }

  get importRowCount(): number {
    return this.previewSummary?.total || 0;
  }

  /** Forgets everything computed from the chosen sheet; used when the sheet changes or the wizard restarts. */
  private resetPreviewState(): void {
    this.previewData = null;
    this.previewReportItems = [];
    this.userCustomMapping = {};
    this.missingRequiredFields = [];
    this.headerRowIndex = 0;
    this.sheetOverride = null;
    this.headerRowOverride = null;
    this.showHeaderRowEditor = false;
    this.headerRowInput = null;
    this.selectedSheets = [];
    this.discardPreview();
  }

  private discardPreview(): void {
    this.stopPreviewPolls();
    this.previews = [];
    this.skippedSheets = [];
    this.previewId = null;
    this.previewSummary = null;
    this.previewCounts = {};
  }

  /** Upload step "Continue": reads the headers and opens the Map step. A resumes-only upload is sent straight away. */
  continueFromUpload(): void {
    if (!this.selectedTrackerFile && this.selectedResumeFiles.length === 0) {
      this.trackerUploadErrorMsg = 'Please select at least one file (Tracker or Resumes) to import.';
      return;
    }
    if (!this.selectedTrackerFile) {
      this.uploadResumeZipArchive();
      return;
    }
    if (this.previewData) {   // coming back from Map: the file and the mapping are kept
      this.step = 'map';
      return;
    }

    this.trackerUploadErrorMsg = null;
    this.readHeaders(undefined, (message) => { this.trackerUploadErrorMsg = message; });
  }

  /** Asks the server for the columns of the table (optionally a given sheet / header row) and opens the Map step. */
  private readHeaders(layout: SheetLayoutOptions | undefined, onError: (message: string) => void): void {
    if (!this.selectedTrackerFile) { return; }
    this.isPreviewingHeaders = true;
    const request = layout
      ? this.bulkImportService.previewHeaders(this.selectedTrackerFile, layout)
      : this.bulkImportService.previewHeaders(this.selectedTrackerFile);
    request
      .pipe(finalize(() => { this.isPreviewingHeaders = false; }))
      .subscribe({
        next: (res: HeaderPreviewResponse) => {
          this.previewData = res;
          this.canonicalFieldsList = res.canonical_fields || [];
          this.previewReportItems = res.resolution_report || [];
          this.userCustomMapping = { ...res.mapping };
          this.headerRowIndex = res.header_row_index || 0;
          this.discardPreview();
          if (!this.selectedSheets.length && res.sheet) {
            this.selectedSheets = [res.sheet];
          }
          this.missingRequiredFields = this.missingRequiredList;
          this.mapErrorMsg = null;
          this.step = 'map';
        },
        error: (err: any) => {
          onError(err.error?.error || 'Failed to inspect tracker headers.');
        }
      });
  }

  // ---- where the table is: the note, the sheet picker and "My header is on another row"
  get sheetNames(): string[] {
    return this.previewData?.sheet_names || [];
  }

  get chosenSheet(): string {
    return this.previewData?.sheet || '';
  }

  /** "Table found at row 3, starting at column C (sheet 'Candidates')"; empty for an old server answer. */
  get tableLocationNote(): string {
    const data = this.previewData;
    if (!data || !data.header_row_number) { return ''; }
    const column = data.first_data_column_letter || 'A';
    const sheet = data.sheet ? ` (sheet '${data.sheet}')` : '';
    return `Table found at row ${data.header_row_number}, starting at column ${column}${sheet}`;
  }

  /** What to send with createPreview so it reads the same sheet and header row the Map step showed. */
  get sheetLayout(): SheetLayoutOptions | undefined {
    const layout: SheetLayoutOptions = {};
    if (this.sheetOverride || (this.previewData?.sheet && this.sheetNames.length > 1)) {
      layout.sheet = this.sheetOverride || this.previewData?.sheet;
    }
    const sheets = this.sheetsToImport;
    if (sheets.length > 1 || (sheets.length === 1 && layout.sheet && sheets[0] !== layout.sheet)) {
      layout.sheets = sheets;
      delete layout.sheet;
    }
    if (this.headerRowOverride) {
      layout.headerRow = this.headerRowOverride;
    }
    return layout.sheet || layout.sheets || layout.headerRow ? layout : undefined;
  }

  /** Ticked sheets, the one shown on the Map step first (a typed header row belongs to it). */
  get sheetsToImport(): string[] {
    const shown = this.chosenSheet;
    const ticked = this.sheetNames.filter(name => this.selectedSheets.includes(name));
    return ticked.includes(shown) ? [shown, ...ticked.filter(n => n !== shown)] : ticked;
  }

  get allSheetsSelected(): boolean {
    return this.sheetNames.length > 0 && this.sheetsToImport.length === this.sheetNames.length;
  }

  toggleSheet(name: string, ticked: boolean): void {
    this.selectedSheets = ticked
      ? [...this.selectedSheets.filter(n => n !== name), name]
      : this.selectedSheets.filter(n => n !== name);
  }

  toggleAllSheets(ticked: boolean): void {
    this.selectedSheets = ticked ? [...this.sheetNames] : [];
  }

  onSheetChange(sheet: string): void {
    if (!sheet || sheet === this.chosenSheet) { return; }
    // a single ticked sheet follows the picker; several ticked sheets stay as they are
    if (this.selectedSheets.length <= 1) { this.selectedSheets = [sheet]; }
    this.sheetOverride = sheet;
    this.headerRowOverride = null;      // the typed row belonged to the other sheet
    this.mapErrorMsg = null;
    this.readHeaders({ sheet }, (message) => { this.mapErrorMsg = message; });
  }

  toggleHeaderRowEditor(): void {
    this.showHeaderRowEditor = !this.showHeaderRowEditor;
    if (this.showHeaderRowEditor && !this.headerRowInput) {
      this.headerRowInput = this.previewData?.header_row_number || null;
    }
  }

  /** "Use this row": reads the columns again with the header on the row the recruiter typed. */
  applyHeaderRow(): void {
    const row = Number(this.headerRowInput);
    if (!Number.isInteger(row) || row < 1) {
      this.mapErrorMsg = 'Type the row number of your header row, for example 3.';
      return;
    }
    this.headerRowOverride = row;
    this.mapErrorMsg = null;
    this.readHeaders(this.sheetLayoutForHeaders(row), (message) => {
      this.mapErrorMsg = message;
      this.headerRowOverride = null;
    });
  }

  private sheetLayoutForHeaders(headerRow: number): SheetLayoutOptions {
    const sheet = this.sheetOverride || this.previewData?.sheet || '';
    return sheet ? { sheet, headerRow } : { headerRow };
  }

  onColumnMappingChange(colIndex: number, newCanonical: string): void {
    this.userCustomMapping[colIndex.toString()] = newCanonical;
    const reportItem = this.previewReportItems.find(r => r.column_index === colIndex);
    if (reportItem) {
      reportItem.canonical = newCanonical;
      reportItem.tier = 0;
      reportItem.tier_name = 'Manual Override';
      reportItem.confidence = 100.0;
      reportItem.reason = 'manual';
    }
    this.missingRequiredFields = this.missingRequiredList;
  }

  /** Friendly label for the chip that says why a column was mapped the way it was. */
  reasonLabel(item: HeaderResolutionItem): string {
    const labels: { [key: string]: string } = {
      manual: 'Chosen by you',
      matched_name: 'Matched name',
      similar_name: 'Close match',
      ai_guess: 'AI guess',
      looks_like_email: 'Looks like emails',
      looks_like_phone: 'Looks like phone numbers',
      ignored_yes_no: 'Yes/No answers ignored',
      serial_number: 'Row numbers ignored',
      no_header: 'No header, no match',
    };
    return (item.reason && labels[item.reason]) || (item.canonical === '_unmapped' ? 'No matching field' : 'Matched name');
  }

  /** createPreview's optional last argument, left out when nothing was overridden. */
  private layoutArgs(): [SheetLayoutOptions] | [] {
    const layout = this.sheetLayout;
    return layout ? [layout] : [];
  }

  reasonIsWarning(item: HeaderResolutionItem): boolean {
    return item.reason === 'ignored_yes_no' || item.reason === 'ai_guess';
  }

  sampleValues(item: HeaderResolutionItem): string {
    return (item.profile?.sample || []).slice(0, 3).join(' · ');
  }

  /** Map step "Continue": parses the whole sheet on the server and opens the Review step. Nothing is saved yet. */
  continueFromMap(): void {
    if (!this.selectedTrackerFile || !this.canContinueFromMap) { return; }
    this.isCreatingPreview = true;
    this.mapErrorMsg = null;
    this.bulkImportService
      .createPreview(this.selectedTrackerFile, this.userCustomMapping, undefined, ...this.layoutArgs())
      .pipe(finalize(() => { this.isCreatingPreview = false; }))
      .subscribe({
        next: (summary: ImportPreviewSummary) => {
          this.importErrorMsg = null;
          this.step = 'review';
          this.skippedSheets = summary.skipped_sheets || [];
          this.showPreviews(summary.previews?.length ? summary.previews : [summary], summary);
        },
        error: (err: any) => {
          this.mapErrorMsg = err.error?.error || err.error?.detail || 'Could not read the rows of this sheet.';
        }
      });
  }

  // ---- sheets waiting for review: progress while the server reads them, and coming back later
  private showPreviews(previews: ImportPreviewSummary[], first: ImportPreviewSummary = previews[0]): void {
    this.stopPreviewPolls();
    this.previewCheckFailed = false;
    this.previews = previews;
    this.openPreview(first);
    previews.filter(p => p.status === 'reading' || p.status === 'checking').forEach(p => {
      this.previewPolls.push(this.bulkImportService.pollPreview(p.id).subscribe({
        next: state => this.onPreviewState(state),
        error: (err: any) => {
          this.previewCheckFailed = true;
          this.importErrorMsg = err.error?.error || 'Could not check on this sheet.';
        }
      }));
    });
  }

  retryPreviewCheck(): void {
    this.importErrorMsg = null;
    this.showPreviews(this.previews, this.previews.find(p => p.id === this.previewId));
  }

  openPreview(preview: ImportPreviewSummary): void {
    this.previewSummary = preview;
    this.previewId = preview.id;
    this.previewCounts = preview.counts || {};
  }

  private onPreviewState(state: ImportPreviewSummary): void {
    this.previews = this.previews.map(p => p.id === state.id ? { ...p, ...state } : p);
    if (state.id === this.previewId) {
      this.openPreview(this.previews.find(p => p.id === state.id)!);
    }
  }

  private stopPreviewPolls(): void {
    this.previewPolls.forEach(s => s.unsubscribe());
    this.previewPolls = [];
  }

  get previewPending(): boolean {
    const status = this.previewSummary?.status;
    return status === 'reading' || status === 'checking';
  }

  get previewReady(): boolean {
    return !!this.previewId && !this.previewPending && this.previewSummary?.status !== 'failed';
  }

  previewProgress(p: ImportPreviewSummary): string {
    if (p.status === 'reading') { return `Reading rows: ${p.rows_read || 0} so far`; }
    if (p.status === 'checking') { return `Checking rows: ${p.rows_checked || 0} of ${p.rows_read || 0}`; }
    if (p.status === 'failed') { return p.error || 'This sheet could not be read.'; }
    return `${p.total} rows ready to review`;
  }

  loadWaitingPreviews(): void {
    this.bulkImportService.listPreviews().subscribe({
      next: res => { this.waitingPreviews = res.results || []; },
      error: () => { this.waitingPreviews = []; }
    });
  }

  resumePreview(preview: ImportPreviewSummary): void {
    this.resetPreviewState();
    this.importErrorMsg = null;
    this.step = 'review';
    this.showPreviews([preview]);
  }

  /** Results step: the next sheet of the same upload that has not been imported. */
  reviewNextSheet(): void {
    this.stopPolling();
    this.resultsJobId = null;
    this.importErrorMsg = null;
    this.step = 'review';
    this.showPreviews(this.previews);
  }

  /** Moves between steps. Leaving Review for an earlier step discards the staged rows, so it asks first. */
  requestStep(target: ImportWizardStep): void {
    if (this.wizardLocked || target === this.step) { return; }
    if (this.step === 'review' && (target === 'upload' || target === 'map')) {
      if (!this.previewData) {   // opened from the waiting list: leaving keeps it waiting
        this.discardPreview();
        this.step = 'upload';
        this.loadWaitingPreviews();
        return;
      }
      this.pendingStep = target;
      this.showLeaveReviewConfirm = true;
      return;
    }
    this.step = target;
  }

  confirmLeaveReview(): void {
    const target = this.pendingStep || 'map';
    this.showLeaveReviewConfirm = false;
    this.pendingStep = null;
    // a new preview is built from the mapping when the recruiter continues again
    this.previews.forEach(p => this.bulkImportService.discardPreview(p.id).subscribe({ error: () => {} }));
    this.discardPreview();
    this.step = target;
  }

  cancelLeaveReview(): void {
    this.showLeaveReviewConfirm = false;
    this.pendingStep = null;
  }

  onReviewCountsChange(counts: Record<string, number>): void {
    this.previewCounts = counts || {};
  }

  /** Review step "Import": always allowed, whatever problems are left. */
  importNow(): void {
    if (!this.previewId || !this.previewReady || this.isExecuting) { return; }
    this.isExecuting = true;
    this.importErrorMsg = null;
    this.bulkImportService
      .executePreview(this.previewId)
      .pipe(finalize(() => { this.isExecuting = false; }))
      .subscribe({
        next: res => this.startWizardImport(res.job_id, res.batch),
        error: (err: any) => {
          if (err.status === 409 && err.error?.job_id) {   // already running: follow that job instead
            this.startWizardImport(String(err.error.job_id));
            return;
          }
          this.importErrorMsg = err.error?.error || err.error?.detail || 'Could not start the import.';
        }
      });
  }

  private startWizardImport(jobId: string, batch?: UploadBatchDetail): void {
    this.previews = this.previews.filter(p => p.id !== this.previewId);
    this.resultsJobId = jobId;
    this.currentTrackerBatch = batch || null;
    this.activeLiveType = 'tracker';
    this.step = 'import';
    this.trackBatchProgress(jobId);
    if (this.selectedResumeFiles.length > 0) {
      this.sendResumesAfterImport(jobId);
    }
  }

  /** The resumes cannot go through execute-from-preview, so they are sent right after Import, linked to the same job. */
  private sendResumesAfterImport(jobId: string): void {
    this.isUploadingResumes = true;
    this.resumeUploadErrorMsg = null;
    this.bulkImportService
      .uploadResumeZip(this.selectedResumeFiles, jobId)
      .pipe(finalize(() => { this.isUploadingResumes = false; }))
      .subscribe({
        next: (res: any) => {
          this.selectedResumeFiles = [];
          if (res.resume_batch?.id) {
            this.currentResumeBatch = res.resume_batch;
            this.trackResumeBatchProgress(res.resume_batch.id);
          }
        },
        error: (err: any) => {
          this.resumeUploadErrorMsg = err.error?.error || 'Resume upload failed.';
        }
      });
  }

  // ---- Results step ----
  get resultTiles(): { key: string; label: string; count: number }[] {
    const b = this.currentTrackerBatch;
    const tiles = [
      { key: 'created_complete', label: 'New candidates' },
      { key: 'created_incomplete', label: 'Added to Needs info' },
      { key: 'updated', label: 'Updated' },
      { key: 'promoted', label: 'Completed and promoted' },
      { key: 'skipped_owned', label: 'Skipped, owned by other recruiters' },
    ].map(t => ({ ...t, count: this.outcomeCount(b, t.key) }));
    const invalid = this.outcomeCount(b, 'skipped_invalid');
    if (invalid > 0) { tiles.push({ key: 'skipped_invalid', label: 'Empty or unreadable rows', count: invalid }); }
    return tiles;
  }

  downloadProblemRows(source: 'job' | 'preview' = 'job'): void {
    const id = source === 'job' ? this.resultsJobId : this.previewId;
    if (!id) { return; }
    this.isDownloadingProblems = true;
    this.bulkImportService.downloadProblems(id, source)
      .pipe(finalize(() => { this.isDownloadingProblems = false; }))
      .subscribe({
        next: blob => this.saveBlob(blob, 'problem_rows.csv'),
        error: () => { this.alertMessage = 'Could not download the problem rows.'; this.showAlert = true; }
      });
  }

  downloadTemplate(): void {
    this.bulkImportService.downloadTemplate().subscribe({
      next: blob => this.saveBlob(blob, 'candidate_import_template.xlsx'),
      error: () => { this.alertMessage = 'Could not download the template.'; this.showAlert = true; }
    });
  }

  private saveBlob(blob: Blob, filename: string): void {
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
  }

  /** The candidate page opens on its Needs info tab with ?tab=needs_info. */
  openNeedsInfo(): void {
    this.router.navigate(['/recruiter-workflow-candidate'], { queryParams: { tab: 'needs_info' } });
  }

  /** Results step "Import another sheet": back to a clean Upload step. */
  importAnother(): void {
    this.stopPolling();
    this.stopResumePolling();
    this.isProcessing = false;
    this.selectedTrackerFile = null;
    this.selectedResumeFiles = [];
    this.trackerUploadErrorMsg = null;
    this.resumeUploadErrorMsg = null;
    this.importErrorMsg = null;
    this.mapErrorMsg = null;
    this.resultsJobId = null;
    this.showLeaveReviewConfirm = false;
    this.pendingStep = null;
    this.resetPreviewState();
    this.step = 'upload';
  }

  uploadResumeZipArchive(uploadBatchId?: string): void {
    if (this.selectedResumeFiles.length === 0) return;

    this.isUploadingResumes = true;
    this.resumeUploadErrorMsg = null;

    this.bulkImportService
      .uploadResumeZip(this.selectedResumeFiles, uploadBatchId)
      .pipe(finalize(() => { this.isUploadingResumes = false; }))
      .subscribe({
        next: (res: any) => {
          this.selectedResumeFiles = [];
          if (res.resume_batch?.id) {
            this.currentResumeBatch = res.resume_batch;
            this.activeLiveType = 'resume';
            this.activeTab = 'live';
            this.trackResumeBatchProgress(res.resume_batch.id);
          }
        },
        error: (err: any) => {
          this.resumeUploadErrorMsg = err.error?.error || 'Resume upload failed.';
        }
      });
  }

  // ==========================================
  // BATCH MONITORING & POLLING
  // ==========================================
  private watchedBatchId = '';
  private watchedResumeBatchId = '';

  retryProgressCheck(): void {
    this.trackBatchProgress(this.watchedBatchId);
  }

  retryResumeCheck(): void {
    this.trackResumeBatchProgress(this.watchedResumeBatchId);
  }

  trackBatchProgress(batchId: string): void {
    this.isProcessing = true;
    this.progressCheckFailed = false;
    this.watchedBatchId = batchId;
    this.stopPolling();

    this.pollingSub = this.bulkImportService
      .pollBatchProgress(batchId, 2000)
      .subscribe({
        next: (batch: UploadBatchDetail) => {
          this.currentTrackerBatch = batch;
          if (
            batch.status === 'COMPLETED' ||
            batch.status === 'COMPLETED_WITH_ERRORS' ||
            batch.status === 'FAILED'
          ) {
            this.isProcessing = false;
            if (this.step === 'import') {
              this.step = 'results';
            }
            this.loadBatchHistory();
            if (batch.failed_rows > 0) {
              this.loadErrorLogs(1);
            }
          }
        },
        error: (err) => {
          console.error('Polling Error:', err);
          this.progressCheckFailed = true;
          this.isProcessing = false;
        }
      });
  }

  trackResumeBatchProgress(batchId: string): void {
    this.isProcessing = true;
    this.resumeCheckFailed = false;
    this.watchedResumeBatchId = batchId;
    this.stopResumePolling();

    this.resumePollingSub = this.bulkImportService
      .pollResumeBatchProgress(batchId, 2000)
      .subscribe({
        next: (batch: ResumeBatchDetail) => {
          this.currentResumeBatch = batch;
          if (
            batch.status === 'COMPLETED' ||
            batch.status === 'COMPLETED_WITH_ERRORS' ||
            batch.status === 'FAILED'
          ) {
            this.isProcessing = false;
            this.loadResumeBatches();
            this.loadUnmatchedResumes();
          }
        },
        error: (err) => {
          console.error('Resume Polling Error:', err);
          this.resumeCheckFailed = true;
          this.isProcessing = false;
        }
      });
  }

  stopPolling(): void {
    if (this.pollingSub) {
      this.pollingSub.unsubscribe();
      this.pollingSub = null;
    }
  }

  stopResumePolling(): void {
    if (this.resumePollingSub) {
      this.resumePollingSub.unsubscribe();
      this.resumePollingSub = null;
    }
  }

  selectHistoryBatch(batch: UploadBatchDetail): void {
    this.progressCheckFailed = false;
    this.currentTrackerBatch = batch;
    this.activeLiveType = 'tracker';
    this.activeTab = 'live';
    if (batch.status === 'PROCESSING' || batch.status === 'PENDING') {
      this.trackBatchProgress(batch.id);
    } else if (batch.failed_rows > 0) {
      this.loadErrorLogs(1);
    } else {
      this.errorLogs = [];
    }
  }

  selectResumeHistoryBatch(batch: ResumeBatchDetail): void {
    this.resumeCheckFailed = false;
    this.currentResumeBatch = batch;
    this.loadFailedFiles(batch);
    this.activeLiveType = 'resume';
    this.activeTab = 'live';
    if (batch.status === 'PROCESSING' || batch.status === 'PENDING') {
      this.trackResumeBatchProgress(batch.id);
    }
  }

  /** The history list has only the number of failed files; their names and reasons come per batch. */
  private loadFailedFiles(batch: ResumeBatchDetail): void {
    if (!batch.failed_files || batch.failed_list || batch.status === 'PROCESSING' || batch.status === 'PENDING') {
      return;
    }
    this.bulkImportService.getResumeBatchDetail(batch.id).subscribe({
      next: detail => {
        if (this.currentResumeBatch?.id === detail.id) { this.currentResumeBatch = detail; }
      },
      error: err => console.warn('Could not load the failed files:', err)
    });
  }

  deleteTrackerBatchItem(batch: UploadBatchDetail, event: Event): void {
    event.stopPropagation();
    const displayName = this.getDisplayFileName(batch.file_name);
    if (!confirm(`Delete the import "${displayName}"? The people it added are removed, except anyone who has been `
      + 'worked on since (added to a job, edited, given a resume, or updated by a later import). Those are kept.')) {
      return;
    }
    this.bulkImportService.deleteTrackerBatch(batch.id).subscribe({
      next: (res) => {
        this.alertMessage = res.message;
        this.showAlert = true;
        this.loadBatchHistory();
      },
      error: (err) => {
        console.error('Failed to delete tracker batch:', err);
        this.alertMessage = err.error?.error || 'Could not delete the import.';
        this.showAlert = true;
      }
    });
  }

  deleteResumeBatchItem(batch: ResumeBatchDetail, event: Event): void {
    event.stopPropagation();
    const displayName = this.getDisplayFileName(batch.zip_file_name);
    if (!confirm(`Are you sure you want to delete resume batch "${displayName}"?`)) {
      return;
    }
    this.bulkImportService.deleteResumeBatch(batch.id).subscribe({
      next: () => {
        this.loadResumeBatches();
        this.loadUnmatchedResumes();
      },
      error: (err) => {
        console.error('Failed to delete resume batch:', err);
      }
    });
  }

  // ==========================================
  // UNMATCHED RESUME RESOLVER (PHASE 7)
  // ==========================================
  loadUnmatchedResumes(page: number = 1): void {
    this.unmatchedRequest?.unsubscribe(); // first: cancelling lowers the loading flag
    this.isLoadingUnmatched = true;
    this.unmatchedFailed = false;
    this.unmatchedPage = page;

    this.unmatchedRequest = this.bulkImportService
      .getUnmatchedResumes(this.selectedUnmatchedBatchFilter || undefined, this.unmatchedPage)
      .pipe(finalize(() => { this.isLoadingUnmatched = false; }))
      .subscribe({
        next: (res) => {
          this.unmatchedResumes = res.results;
          this.unmatchedTotalCount = res.count;
          // past the end (the last card of a page was dealt with) the server sends the last page
          this.unmatchedPage = Math.min(page, this.pagesOf(res.count));
        },
        error: (err) => {
          this.unmatchedFailed = true;
          console.error('Failed to load unmatched resumes:', err);
        }
      });
  }

  /** The resolve dialog's picker: the server searches names, e-mails and phones, fifty people at most. */
  searchCandidates(term: string): void {
    this.candidateRequest?.unsubscribe();
    this.isLoadingCandidates = true;
    this.filteredCandidates = [];
    this.candidateRequest = this.candidateService
      .getPeople({ status: 'complete', pick: true, q: term || undefined })
      .pipe(finalize(() => { this.isLoadingCandidates = false; }))
      .subscribe({
        next: (res: any) => { this.filteredCandidates = res?.results || []; },
        error: (err) => {
          console.error('Failed to search candidates:', err);
        }
      });
  }

  @HostListener('document:keydown.escape')
  closeOpenModal(): void {
    if (this.showResolveModal) { this.closeResolveModal(); }
    if (this.showRawDataModal) { this.closeRawDataModal(); }
    this.showApprovalPendingModal = false;
  }

  openResolveModal(resume: UnmatchedResumeItem): void {
    this.activeResolvingResume = resume;
    this.selectedCandidateForResolve = null;
    this.candidateSearchTerm = resume.ai_parsed_data?.first_name || '';
    this.searchCandidates(this.candidateSearchTerm.trim());
    this.showResolveModal = true;
  }

  closeResolveModal(): void {
    this.showResolveModal = false;
    this.activeResolvingResume = null;
    this.selectedCandidateForResolve = null;
    this.candidateSearchTerm = '';
  }

  filterCandidates(): void {
    this.candidateSearch$.next(this.candidateSearchTerm.trim());
  }

  selectCandidateForResolve(candidate: Candidate): void {
    this.selectedCandidateForResolve = candidate;
  }

  // ---- Create a new person from an unmatched resume (it is independent: not in the sheet, not in the database) ----
  selectedUnmatchedIds = new Set<number>();
  isCreatingPeople = false;
  readonly maxCreatePeople = 50;

  toggleUnmatchedSelected(id: number): void {
    if (this.selectedUnmatchedIds.has(id)) { this.selectedUnmatchedIds.delete(id); } else { this.selectedUnmatchedIds.add(id); }
  }

  createPersonFromResume(resume: UnmatchedResumeItem): void {
    this.createPeople([resume.id]);
  }

  createPeopleFromSelected(): void {
    this.createPeople(Array.from(this.selectedUnmatchedIds).slice(0, this.maxCreatePeople));
  }

  private createPeople(ids: number[]): void {
    if (!ids.length || this.isCreatingPeople) return;
    this.isCreatingPeople = true;
    this.bulkImportService
      .createPeopleFromUnmatched(ids)
      .pipe(finalize(() => { this.isCreatingPeople = false; }))
      .subscribe({
        next: (res) => {
          const failed = res.failed || [];
          const reasons = failed.slice(0, 3).map(f => f.detail).join(' ');
          this.alertMessage = `${res.created} new ${res.created === 1 ? 'person' : 'people'} created in Needs info.`
            + (failed.length ? ` ${failed.length} could not be created. ${reasons}` : '');
          this.showAlert = true;
          this.selectedUnmatchedIds.clear();
          this.loadUnmatchedResumes();
          this.loadResumeBatches();
        },
        error: (err: any) => {
          this.alertMessage = `Failed to create people: ${err.error?.detail || 'Server error'}`;
          this.showAlert = true;
        }
      });
  }

  confirmResolveUnmatched(): void {
    if (!this.activeResolvingResume || !this.selectedCandidateForResolve?.id) return;

    this.isResolving = true;
    this.bulkImportService
      .resolveUnmatchedResume(
        this.activeResolvingResume.id,
        this.selectedCandidateForResolve.id
      )
      .pipe(finalize(() => { this.isResolving = false; }))
      .subscribe({
        next: (res: any) => {
          this.alertMessage = `Resume '${this.activeResolvingResume?.original_filename}' successfully attached to ${this.selectedCandidateForResolve?.first_name} ${this.selectedCandidateForResolve?.last_name || ''}. Vector embeddings enqueued.`;
          this.showAlert = true;
          this.closeResolveModal();
          this.loadUnmatchedResumes();
          this.loadResumeBatches();
        },
        error: (err: any) => {
          this.alertMessage = `Failed to resolve resume: ${err.error?.error || 'Server error'}`;
          this.showAlert = true;
        }
      });
  }

  // ==========================================
  // ERROR LOGS
  // ==========================================
  loadErrorLogs(page: number = 1): void {
    if (!this.currentTrackerBatch) return;

    this.isLoadingErrors = true;
    this.errorPage = page;

    this.bulkImportService
      .getBatchErrors(
        this.currentTrackerBatch.id,
        this.errorPage,
        this.errorPageSize,
        this.selectedSheetFilter || undefined
      )
      .pipe(finalize(() => { this.isLoadingErrors = false; }))
      .subscribe({
        next: (res) => {
          this.errorLogs = res.results;
          this.errorTotalCount = res.count;
        },
        error: (err) => {
          console.error('Failed to load error logs:', err);
        }
      });
  }

  onSheetFilterChange(): void {
    this.loadErrorLogs(1);
  }

  get totalErrorPages(): number {
    return Math.ceil(this.errorTotalCount / this.errorPageSize) || 1;
  }

  // ==========================================
  // BATCH HISTORY
  // ==========================================
  private get historyTerm(): string | undefined {
    return this.searchQuery.trim() || undefined;
  }

  /** The list as it arrives when nobody has searched, filtered or turned a page. */
  private isNewest(page: number): boolean {
    return page === 1 && !this.statusFilter && !this.historyTerm;
  }

  loadBatchHistory(): void {
    this.historyRequest?.unsubscribe(); // first: cancelling lowers the loading flag
    this.isLoadingHistory = true;
    this.historyFailed = false;
    const page = this.historyPage;
    const newest = this.isNewest(page);
    this.historyRequest = this.bulkImportService
      .getBatches(this.statusFilter || undefined, page, this.historyTerm)
      .pipe(finalize(() => { this.isLoadingHistory = false; }))
      .subscribe({
        next: (res) => {
          this.recentTrackerBatches = res.results;
          this.historyTotalCount = res.count;
          this.historyPage = Math.min(page, this.pagesOf(res.count));
          if (newest) {
            this.latestTrackerBatches = res.results;
            this.latestTrackerTotal = res.count;
            this.serverImported = res.total_success_rows ?? null;
          }
          this.followRunningImport(res.results);
        },
        error: (err) => {
          this.historyFailed = true;
          console.error('Failed to load tracker batch history:', err);
        }
      });
  }

  loadResumeBatches(): void {
    this.resumeHistoryFailed = false;
    this.resumeHistoryRequest?.unsubscribe();
    const page = this.resumeHistoryPage;
    const newest = this.isNewest(page);
    this.resumeHistoryRequest = this.bulkImportService
      .getResumeBatches(this.statusFilter || undefined, page, this.historyTerm)
      .subscribe({
        next: (res) => {
          this.recentResumeBatches = res.results;
          this.resumeHistoryTotalCount = res.count;
          this.resumeHistoryPage = Math.min(page, this.pagesOf(res.count));
          if (newest) {
            this.latestResumeBatches = res.results;
            this.latestResumeTotal = res.count;
            this.serverMatched = res.total_matched_files ?? null;
          }
        },
        error: (err) => {
          this.resumeHistoryFailed = true;
          console.error('Failed to load resume batch history:', err);
        }
      });
  }

  /** A new search or status starts from the first page of both lists. */
  reloadHistory(): void {
    this.historyPage = 1;
    this.resumeHistoryPage = 1;
    this.loadBatchHistory();
    this.loadResumeBatches();
  }

  onHistorySearch(): void {
    this.historySearch$.next(this.searchQuery.trim());
  }

  /** The server sends twenty to a page. */
  pagesOf(count: number): number {
    return Math.ceil(count / 20) || 1;
  }

  // the pager in the template calls these
  readonly toHistoryPage = (page: number) => this.goToHistoryPage(page);
  readonly toResumeHistoryPage = (page: number) => this.goToResumeHistoryPage(page);
  readonly toUnmatchedPage = (page: number) => this.loadUnmatchedResumes(page);
  readonly toApprovalPage = (page: number) => this.loadApprovalRequests(page);

  goToHistoryPage(page: number): void {
    this.historyPage = page;
    this.loadBatchHistory();
  }

  goToResumeHistoryPage(page: number): void {
    this.resumeHistoryPage = page;
    this.loadResumeBatches();
  }

  // ==========================================
  // SWEEPER RECONCILIATION
  // ==========================================
  reconcileBatches(): void {
    this.isReconciling = true;
    this.bulkImportService
      .reconcileBatches(15)
      .pipe(finalize(() => { this.isReconciling = false; }))
      .subscribe({
        next: (res) => {
          this.alertMessage = `Reconciliation completed: ${res.stats?.stalled_found || 0} stalled batch(es) checked (${res.stats?.reenqueued || 0} re-enqueued).`;
          this.showAlert = true;
          this.loadBatchHistory();
          this.loadResumeBatches();
          this.loadUnmatchedResumes();
        },
        error: (err) => {
          this.alertMessage = `Sweeper reconciliation failed: ${err.error?.error || 'Server error'}`;
          this.showAlert = true;
        }
      });
  }

  closeAlert(): void {
    this.showAlert = false;
  }

  onAlertButtonClick(btn: string): void {
    this.closeAlert();
  }

  // ==========================================
  // RAW DATA MODAL
  // ==========================================
  openRawDataModal(rawData: any): void {
    this.selectedRawDataSnippet = rawData;
    this.showRawDataModal = true;
  }

  closeRawDataModal(): void {
    this.showRawDataModal = false;
    this.selectedRawDataSnippet = null;
  }

  formatRawDataSnippet(rawData: any): string {
    if (!rawData) return '—';
    if (typeof rawData === 'string') return rawData;
    try {
      return JSON.stringify(rawData);
    } catch {
      return String(rawData);
    }
  }

  formatRawDataFormatted(rawData: any): string {
    if (!rawData) return 'No data captured.';
    try {
      return JSON.stringify(rawData, null, 2);
    } catch {
      return String(rawData);
    }
  }

  // ==========================================
  // UTILITIES & NAVIGATION
  // ==========================================
  navigateToCandidates(): void {
    this.router.navigate(['/recruiter-workflow-candidate']);
  }

  getFileExtension(filename: string): string {
    if (!filename) return 'FILE';
    const cleanName = this.getDisplayFileName(filename);
    const parts = cleanName.split('.');
    return parts.length > 1 ? parts[parts.length - 1].toUpperCase() : 'FILE';
  }

  formatFileSize(bytes: number): string {
    if (!bytes) return '0 KB';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  /** True when the server reported per-row outcomes for this batch. */
  hasOutcomeCounts(batch: UploadBatchDetail | null): boolean {
    return !!batch && !!batch.outcome_counts && Object.keys(batch.outcome_counts).length > 0;
  }

  outcomeCount(batch: UploadBatchDetail | null, outcome: string): number {
    return batch?.outcome_counts?.[outcome] || 0;
  }

  getProgressPercentage(batch: UploadBatchDetail | null): number {
    if (!batch) return 0;
    if (batch.progress_percentage !== undefined && batch.progress_percentage !== null) {
      return batch.progress_percentage;
    }
    if (batch.total_rows <= 0) {
      return batch.status === 'COMPLETED' || batch.status === 'COMPLETED_WITH_ERRORS' ? 100 : 0;
    }
    const processed = (batch.success_rows || 0) + (batch.failed_rows || 0);
    return Math.min(100, Math.round((processed / batch.total_rows) * 100));
  }

  getResumeProgressPercentage(batch: ResumeBatchDetail | null): number {
    if (!batch) return 0;
    if (batch.progress_percentage !== undefined && batch.progress_percentage !== null) {
      return batch.progress_percentage;
    }
    if (batch.total_files <= 0) {
      return batch.status === 'COMPLETED' || batch.status === 'COMPLETED_WITH_ERRORS' ? 100 : 0;
    }
    const processed = (batch.matched_files || 0) + (batch.unmatched_files || 0) + (batch.failed_files || 0);
    return Math.min(100, Math.round((processed / batch.total_files) * 100));
  }

  // ==========================================
  // DYNAMIC REPORT GENERATION (PHASE 4)
  // ==========================================
  loadReportFields(): void {
    this.isLoadingReportFields = true;
    this.bulkImportService
      .getReportFields()
      .pipe(finalize(() => { this.isLoadingReportFields = false; }))
      .subscribe({
        next: (res: ReportFieldsResponse) => {
          this.availableReportFields = res.fields || [];
          this.reportCategories = res.categories || [];
          if (this.selectedReportFields.length === 0) {
            this.selectedReportFields = [...(res.default_selection || [])];
          }
        },
        error: (err) => {
          console.error('Failed to load report fields:', err);
          this.reportErrorMsg = 'Failed to load report columns definition.';
        }
      });
  }

  applyDatePreset(preset: string): void {
    if (this.isRecruiterRole && preset !== 'last_7_days' && preset !== 'custom') {
      preset = 'last_7_days';
    }
    this.reportDatePreset = preset as any;
    const now = new Date();
    const todayStr = this.formatDateToYMD(now);

    if (preset === 'last_7_days') {
      const d = new Date(now);
      d.setDate(d.getDate() - 7);
      this.reportDateFrom = this.formatDateToYMD(d);
      this.reportDateTo = todayStr;
    } else if (preset === 'last_30_days') {
      const d = new Date(now);
      d.setDate(d.getDate() - 30);
      this.reportDateFrom = this.formatDateToYMD(d);
      this.reportDateTo = todayStr;
    } else if (preset === 'this_month') {
      const d = new Date(now.getFullYear(), now.getMonth(), 1);
      this.reportDateFrom = this.formatDateToYMD(d);
      this.reportDateTo = todayStr;
    } else if (preset === 'last_month') {
      const dStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const dEnd = new Date(now.getFullYear(), now.getMonth(), 0);
      this.reportDateFrom = this.formatDateToYMD(dStart);
      this.reportDateTo = this.formatDateToYMD(dEnd);
    } else if (preset === 'last_3_months') {
      const d = new Date(now);
      d.setMonth(d.getMonth() - 3);
      this.reportDateFrom = this.formatDateToYMD(d);
      this.reportDateTo = todayStr;
    } else if (preset === 'last_6_months') {
      const d = new Date(now);
      d.setMonth(d.getMonth() - 6);
      this.reportDateFrom = this.formatDateToYMD(d);
      this.reportDateTo = todayStr;
    } else if (preset === 'custom') {
      // User specifies dates manually in the input fields
      if (this.isRecruiterRole) {
        if (!this.reportDateFrom || this.reportDateFrom < this.minRecruiterDate) {
          this.reportDateFrom = this.minRecruiterDate;
        }
        if (!this.reportDateTo || this.reportDateTo > todayStr) {
          this.reportDateTo = todayStr;
        }
      } else {
        if (this.reportDateTo && this.reportDateTo > todayStr) {
          this.reportDateTo = todayStr;
        }
      }
    }
  }

  onDatePresetChange(preset: string): void {
    this.applyDatePreset(preset);
  }

  onCustomDateInput(): void {
    this.reportDatePreset = 'custom';
    const today = this.todayDateStr;
    let clampedNotice: string | null = null;

    // 1. Universal rule: No future dates allowed for any user
    if (this.reportDateFrom && this.reportDateFrom > today) {
      this.reportDateFrom = today;
      clampedNotice = 'Future dates cannot be selected. "From Date" has been set to today.';
    }
    if (this.reportDateTo && this.reportDateTo > today) {
      this.reportDateTo = today;
      clampedNotice = 'Future dates cannot be selected. "To Date" has been set to today.';
    }

    // 2. Recruiter rule: Must stay within the last 7 days
    if (this.isRecruiterRole) {
      const minDate = this.minRecruiterDate;
      if (this.reportDateFrom && this.reportDateFrom < minDate) {
        this.reportDateFrom = minDate;
        clampedNotice = `Recruiter access is restricted to the last 7 days (${minDate} to ${today}).`;
      }
      if (this.reportDateTo && this.reportDateTo < minDate) {
        this.reportDateTo = minDate;
        clampedNotice = `Recruiter access is restricted to the last 7 days (${minDate} to ${today}).`;
      }
    }

    // 3. Logical sequence: From Date cannot be after To Date
    if (this.reportDateFrom && this.reportDateTo && this.reportDateFrom > this.reportDateTo) {
      this.reportDateTo = this.reportDateFrom;
      clampedNotice = '"To Date" cannot precede "From Date".';
    }

    if (clampedNotice) {
      this.reportErrorMsg = clampedNotice;
    }
  }

  formatDateToYMD(d: Date): string {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  isFieldSelected(key: string): boolean {
    return this.selectedReportFields.includes(key);
  }

  toggleReportField(key: string): void {
    const idx = this.selectedReportFields.indexOf(key);
    if (idx > -1) {
      this.selectedReportFields.splice(idx, 1);
    } else {
      this.selectedReportFields.push(key);
    }
  }

  selectAllReportFields(): void {
    this.selectedReportFields = this.availableReportFields.map(f => f.key);
  }

  deselectAllReportFields(): void {
    this.selectedReportFields = [];
  }

  getFieldsByCategory(category: string): ExportableField[] {
    return this.availableReportFields.filter(f => f.category === category);
  }

  isCategoryFullySelected(category: string): boolean {
    const fields = this.getFieldsByCategory(category);
    if (fields.length === 0) return false;
    return fields.every(f => this.selectedReportFields.includes(f.key));
  }

  toggleCategoryFields(category: string): void {
    const fields = this.getFieldsByCategory(category);
    const allSelected = this.isCategoryFullySelected(category);
    if (allSelected) {
      const fieldKeys = new Set(fields.map(f => f.key));
      this.selectedReportFields = this.selectedReportFields.filter(k => !fieldKeys.has(k));
    } else {
      for (const f of fields) {
        if (!this.selectedReportFields.includes(f.key)) {
          this.selectedReportFields.push(f.key);
        }
      }
    }
  }

  generateAndDownloadReport(): void {
    if (this.selectedReportFields.length === 0) {
      this.alertMessage = 'Please select at least one column to include in the report.';
      this.showAlert = true;
      return;
    }

    const today = this.todayDateStr;

    // Universal rule: Future dates cannot be selected
    if ((this.reportDateFrom && this.reportDateFrom > today) || (this.reportDateTo && this.reportDateTo > today)) {
      this.reportErrorMsg = 'Future dates cannot be selected. Please select a valid date range.';
      return;
    }

    // Recruiter rule: Within last 7 days
    if (this.isRecruiterRole) {
      const minDate = this.minRecruiterDate;
      if ((this.reportDateFrom && this.reportDateFrom < minDate) || (this.reportDateTo && this.reportDateTo < minDate)) {
        this.reportErrorMsg = `Recruiters can only generate reports within the last 7 days (${minDate} to ${today}).`;
        return;
      }
    }

    if (this.reportDateFrom && this.reportDateTo && this.reportDateFrom > this.reportDateTo) {
      this.reportErrorMsg = '"From Date" cannot be after "To Date".';
      return;
    }

    this.isGeneratingReport = true;
    this.reportErrorMsg = null;
    this.reportSuccessMsg = null;

    const req: ReportGenerateRequest = {
      format: this.reportFormat,
      fields: this.selectedReportFields,
      date_from: !this.reportBatchFilter && this.reportDateFrom ? `${this.reportDateFrom}T00:00:00` : undefined,
      date_to: !this.reportBatchFilter && this.reportDateTo ? `${this.reportDateTo}T23:59:59` : undefined,
      batch_id: this.reportBatchFilter || undefined,
      source_filter: this.reportSourceFilter || undefined
    };

    this.bulkImportService
      .generateReport(req)
      .pipe(finalize(() => { this.isGeneratingReport = false; }))
      .subscribe({
        next: async (res: HttpResponse<Blob>) => {
          // 202: either sent for approval, or large enough to be prepared in the background
          if (res.status === 202) {
            try {
              let resJson: any = null;
              if (res.body) {
                const text = await res.body.text();
                resJson = JSON.parse(text);
              }
              if (resJson?.preparing) {
                this.approvalNotificationService.trackExport(resJson.request_id);
                this.reportSuccessMsg = resJson.message;
                return;
              }
              this.lastApprovalCandidateCount = resJson?.candidate_count || 0;
              this.lastApprovalThreshold = resJson?.threshold || 50;
              this.showApprovalPendingModal = true;
              this.loadMyApprovalRequests();
            } catch (e) {
              console.warn('Could not parse 202 response:', e);
              this.showApprovalPendingModal = true;
              this.loadMyApprovalRequests();
            }
            return;
          }

          const blob = res.body;
          if (!blob) {
            this.reportErrorMsg = 'Empty report file received from server.';
            return;
          }

          // Determine extension and filename
          const ext = this.reportFormat === 'csv' ? 'csv' : 'xlsx';
          let datePart = 'All_Time';
          if (this.reportDateFrom && this.reportDateTo) {
            datePart = `${this.reportDateFrom}_to_${this.reportDateTo}`;
          } else if (this.reportDateFrom) {
            datePart = `from_${this.reportDateFrom}`;
          } else if (this.reportDateTo) {
            datePart = `up_to_${this.reportDateTo}`;
          }
          const filename = `Candidate_Report_${datePart}.${ext}`;

          // Create temporary download link
          const url = window.URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = filename;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          window.URL.revokeObjectURL(url);

          this.reportSuccessMsg = `Report "${filename}" successfully generated and downloaded.`;
        },
        error: async (err) => {
          if (err.status === 202) {
            try {
              let errorJson: any = null;
              if (err.error instanceof Blob) {
                const text = await err.error.text();
                errorJson = JSON.parse(text);
              } else if (typeof err.error === 'object') {
                errorJson = err.error;
              }

              if (errorJson?.approval_required) {
                this.lastApprovalCandidateCount = errorJson.candidate_count || 0;
                this.lastApprovalThreshold = errorJson.threshold || 50;
                this.showApprovalPendingModal = true;
                this.loadMyApprovalRequests();
                return;
              }
            } catch (e) {
              console.warn('Could not parse 202 response:', e);
            }
          }
          console.error('Failed to generate report:', err);
          let reason = err.error?.error;
          if (err.error instanceof Blob) {  // the request asks for a file, so a refusal is one too
            try { reason = JSON.parse(await err.error.text()).error; } catch { /* not JSON */ }
          }
          this.reportErrorMsg = reason || 'Failed to generate report. Please verify date parameters and try again.';
        }
      });
  }

  // ==========================================
  // REPORT APPROVAL WORKFLOW
  // ==========================================
  loadPendingCount(): void {
    this.bulkImportService.getPendingApprovalCount().subscribe({
      next: (res) => {
        this.pendingApprovalCount = res.count || 0;
      },
      error: (err) => console.warn('Could not fetch pending approval count:', err)
    });
  }

  loadApprovalRequests(page: number = 1): void {
    this.isLoadingApprovals = true;
    this.approvalsFailed = false;
    this.approvalPage = page;
    this.bulkImportService.getApprovalRequests(this.approvalStatusFilter || undefined, this.approvalPage)
      .pipe(finalize(() => { this.isLoadingApprovals = false; }))
      .subscribe({
        next: (res) => {
          this.approvalRequests = res.results || [];
          this.approvalTotalCount = res.count || 0;
          this.approvalPage = Math.min(page, this.pagesOf(this.approvalTotalCount));
          this.watchPreparing(this.approvalRequests, () => this.loadApprovalRequests(this.approvalPage));
        },
        error: (err) => {
          this.approvalsFailed = true;
          console.error('Failed to load approval requests:', err);
        }
      });
  }

  onApprovalStatusFilterChange(): void {
    this.loadApprovalRequests(1);
  }

  approveApprovalRequest(reqItem: ReportApprovalRequest): void {
    if (this.isActingOnApproval) return;
    if (!confirm(`Approve the report of ${reqItem.candidate_count} candidates for ${reqItem.requested_by_name}?`)) return;
    this.isActingOnApproval = true;
    this.bulkImportService.approveReportRequest(reqItem.id)
      .pipe(finalize(() => { this.isActingOnApproval = false; }))
      .subscribe({
        next: (res: any) => {
          const count = res.candidate_count || reqItem.candidate_count;
          this.alertMessage = res.status === 'PREPARING'
            ? `Report request approved. The report of ${count} candidates is being prepared.`
            : `Report request approved successfully. Fresh report generated with ${count} candidates.`;
          this.showAlert = true;
          this.loadApprovalRequests(this.approvalPage);
          this.loadPendingCount();
        },
        error: (err: any) => {
          this.alertMessage = `Failed to approve request: ${err.error?.error || 'Server error'}`;
          this.showAlert = true;
        }
      });
  }

  rejectApprovalRequest(reqItem: ReportApprovalRequest): void {
    if (this.isActingOnApproval) return;
    if (!confirm(`Reject the report request from ${reqItem.requested_by_name}?`)) return;
    this.isActingOnApproval = true;
    this.bulkImportService.rejectReportRequest(reqItem.id)
      .pipe(finalize(() => { this.isActingOnApproval = false; }))
      .subscribe({
        next: () => {
          this.alertMessage = 'Report request has been rejected.';
          this.showAlert = true;
          this.loadApprovalRequests(this.approvalPage);
          this.loadPendingCount();
        },
        error: (err: any) => {
          this.alertMessage = `Failed to reject request: ${err.error?.error || 'Server error'}`;
          this.showAlert = true;
        }
      });
  }

  loadMyApprovalRequests(): void {
    this.isLoadingMyRequests = true;
    this.myRequestsFailed = false;
    this.bulkImportService.getMyApprovalRequests()
      .pipe(finalize(() => { this.isLoadingMyRequests = false; }))
      .subscribe({
        next: (res) => {
          this.myApprovalRequests = res || [];
          this.watchPreparing(this.myApprovalRequests, () => this.loadMyApprovalRequests());
        },
        error: (err) => {
          this.myRequestsFailed = true;
          console.warn('Could not load my approval requests:', err);
        }
      });
  }

  private preparingTimer: ReturnType<typeof setTimeout> | null = null;

  /** Looks again shortly while a listed report is still being built. */
  private watchPreparing(list: ReportApprovalRequest[], again: () => void): void {
    this.stopPreparingWatch();
    if (list.some(r => r.status === 'PREPARING')) {
      this.preparingTimer = setTimeout(again, 5000);
    }
  }

  private stopPreparingWatch(): void {
    if (this.preparingTimer) {
      clearTimeout(this.preparingTimer);
      this.preparingTimer = null;
    }
  }

  downloadApprovedReportFile(reqItem: ReportApprovalRequest): void {
    this.bulkImportService.downloadApprovedReport(reqItem.id)
      .subscribe({
        next: (blob: Blob) => {
          const ext = reqItem.report_params?.format === 'csv' ? 'csv' : 'xlsx';
          saveDownload(blob, `Candidate_Report_${reqItem.id.substring(0, 8)}.${ext}`);
        },
        error: (err) => {
          this.alertMessage = 'Failed to download approved report.';
          this.showAlert = true;
        }
      });
  }
}


