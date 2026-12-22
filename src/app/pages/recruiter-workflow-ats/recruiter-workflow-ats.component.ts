import { Component, OnInit, OnDestroy } from '@angular/core';
import { Title, Meta } from '@angular/platform-browser';
import { Subscription } from 'rxjs';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { CdkDragDrop, moveItemInArray, transferArrayItem, DragDropModule } from '@angular/cdk/drag-drop';
import { FormsModule } from '@angular/forms';

// Services
import { AtsWorkflowService } from '../../services/ats-workflow.service';
import { RecruiterWorkflowCandidateService } from '../../services/recruiter-workflow-candidate.service';
import { AdbRequirementService } from '../../services/adb-requirement.service';
import { AtsPipelineEventService, AtsPipelineEvent } from '../../services/ats-pipeline-event.service';

// Components
import { RecruiterSidebarComponent } from '../../components/recruiter-sidebar/recruiter-sidebar.component';
import { AlertMessageComponent } from '../../components/alert-message/alert-message.component';
import { PersonBadgesComponent } from '../../components/person-badges/person-badges.component';

// External Libraries for Excel
import * as XLSX from 'xlsx';
import * as FileSaver from 'file-saver';

@Component({
  selector: 'recruiter-workflow-ats',
  standalone: true,
  imports: [
    CommonModule,
    DragDropModule,
    FormsModule,
    RouterModule,
    RecruiterSidebarComponent,
    AlertMessageComponent,
    PersonBadgesComponent
  ],
  templateUrl: 'recruiter-workflow-ats.component.html',
  styleUrls: ['recruiter-workflow-ats.component.css']
})
export class RecruiterWorkflowAtsComponent implements OnInit, OnDestroy {

  private subscriptions = new Subscription();

  // --- DRAWER & FILTER STATE ---
  activeDrawerTab: 'overview' | 'resume' | 'feedback' | 'sourcing' = 'overview';
  pipelineSearchTerm: string = '';

  // --- JOB DATA ---
  jobId: number | null = null;
  jobTitle: string = 'Loading...';
  clientName: string = '';

  // --- JOB SWITCHING ---
  availableJobs: any[] = [];
  selectedJobId: number | null = null;

  // --- PIPELINE DATA ---
  stages = ['Sourced', 'Screening', 'Submission', 'Interview', 'Offer', 'Hired', 'Rejected'];
  pipelineData: { [key: string]: any[] } = {};

  // --- ADD CANDIDATE STATE ---
  showAddCandidate = false;
  allCandidates: any[] = [];
  filteredCandidates: any[] = [];
  cooldownMonths: number = 6;

  // --- CANDIDATE DETAILS MODAL STATE ---
  showCandidateDetails: boolean = false;
  selectedCandidate: any = null;

  // --- ALERT COMPONENT STATE ---
  showAlert: boolean = false;
  alertMessage: string = '';
  alertButtons: string[] = ['OK'];

  // --- CUSTOM INPUT MODALS STATE ---
  showInterviewModal: boolean = false;
  showRejectionModal: boolean = false;
  interviewDateInput: string = '';
  rejectionReasonInput: string = '';

  // --- DRAG & DROP STATE ---
  // Holds the event temporarily while waiting for user input in modal
  pendingDragEvent: CdkDragDrop<any[]> | null = null;
  pendingNewStage: string = '';

  // Merged: Added Backward Move Flag from Child Branch
  isBackwardMoveConfirmation: boolean = false;

  // --- PERMISSION LOGIC ---
  currentUserId: string | null = null;
  isSuperUser: boolean = false;
  isRecruiterUser: boolean = false;
  authorizedUserIds: string[] = [];


  constructor(
    private title: Title,
    private meta: Meta,
    private route: ActivatedRoute,
    private router: Router,
    private atsService: AtsWorkflowService,
    private candidateService: RecruiterWorkflowCandidateService,
    private reqService: AdbRequirementService,
    private atsPipelineEventService: AtsPipelineEventService
  ) {
    this.title.setTitle('Recruiter-Workflow-ATS - Flashyre');
  }

  ngOnInit() {
    // 1. Get Current User Info
    this.currentUserId = localStorage.getItem('user_id');
    this.isSuperUser = localStorage.getItem('isSuperUser') === 'true';
    this.isRecruiterUser = localStorage.getItem('userType') === 'recruiter';

    // 2. Load Jobs
    this.loadJobList();

    // 3. Subscribe to Route Changes
    this.route.paramMap.subscribe(params => {
      const idParam = params.get('id');
      if (idParam) {
        this.jobId = Number(idParam);
        this.selectedJobId = this.jobId;

        // Reset Pipeline Buckets
        this.stages.forEach(stage => this.pipelineData[stage] = []);

        // Permission & Data Loading
        if (this.availableJobs.length > 0) {
          this.loadJobPermissions(this.jobId);
        } else {
          this.loadJobList(this.jobId);
        }

        this.loadPipeline();
        this.loadAllCandidates();
        this.loadPlatformSettings();
      }
    });

    // Real-time multi-recruiter ATS pipeline sync
    const currentUserId = String(localStorage.getItem('user_id') || localStorage.getItem('userId') || '').trim();
    if (currentUserId) {
      this.atsPipelineEventService.startListening(currentUserId);
      this.subscriptions.add(
        this.atsPipelineEventService.pipelineEvents.subscribe(
          (event: AtsPipelineEvent) => {
            if (event.job_requirement_id && Number(event.job_requirement_id) === Number(this.jobId)) {
              console.log('[ATS Page] Real-time pipeline event received for current job, refreshing pipeline...', event);
              this.loadPipeline();
            }
          }
        )
      );
    }
  }

  ngOnDestroy(): void {
    this.atsPipelineEventService.stopListening();
    this.subscriptions.unsubscribe();
  }

  // --- DATA LOADING & PERMISSIONS ---

  loadJobList(targetId?: number) {
    this.reqService.getRequirementPicker().subscribe({
      next: (data: any) => {
        const jobs = Array.isArray(data) ? data : (data?.results || []);
        this.availableJobs = (this.isRecruiterUser && !this.isSuperUser)
          ? jobs.filter((job: any) => this.isUserAuthorizedForJob(job))
          : jobs;

        if (targetId) {
          const targetExists = this.availableJobs.some(job => Number(job.id) === Number(targetId));

          if (targetExists) {
            this.loadJobPermissions(targetId);
            // Re-assign selectedJobId to force Angular to update the select box
            // now that availableJobs has options.
            this.selectedJobId = targetId;
          } else if (this.availableJobs.length > 0) {
            const fallbackId = Number(this.availableJobs[0].id);
            this.alertMessage = "Access denied for this requirement. Redirected to an authorized requirement.";
            this.alertButtons = ['OK'];
            this.showAlert = true;
            this.router.navigate(['/recruiter-workflow-ats', fallbackId], { replaceUrl: true });
          } else {
            this.jobId = null;
            this.selectedJobId = null;
            this.jobTitle = 'No authorized requirements';
            this.clientName = '';
            this.authorizedUserIds = [];
          }
        } else if (this.availableJobs.length > 0 && !this.jobId) {
          // Optional auto-select logic if needed
        }
      },
      error: (err) => console.error('Failed to load jobs', err)
    });
  }

  // Merged: Logic from Child branch to handle assigned_users_details AND assigned_users
  loadJobPermissions(id: number) {
    const job = this.availableJobs.find(j => Number(j.id) === Number(id));
    if (job) {
      this.clientName = job.client_name;
      // Prefer job_role, fallback to role, fallback to description
      const roleDisplay = job.role || job.job_role || (job.job_description ? job.job_description.slice(0, 30) : 'Job');
      this.jobTitle = roleDisplay;

      this.authorizedUserIds = [];

      // Add Creator
      if (job.created_by) {
        const creatorId = typeof job.created_by === 'object' ? job.created_by.user_id : job.created_by;
        this.authorizedUserIds.push(String(creatorId));
      }

      // Add Assigned Users (Handle both object array and ID array)
      const assignedList = job.assigned_users_details || job.assigned_users || [];
      if (Array.isArray(assignedList)) {
        assignedList.forEach((u: any) => {
          if (u && typeof u === 'object') {
            const uid = u.user_id ? String(u.user_id) : (u.id ? String(u.id) : '');
            if (uid) this.authorizedUserIds.push(uid);
          } else {
            this.authorizedUserIds.push(String(u));
          }
        });
      }

      console.log('Permission Check - Authorized IDs for this Job:', this.authorizedUserIds);
    } else {
      this.authorizedUserIds = [];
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
    if (!this.currentUserId || !job) return false;

    const currentId = String(this.currentUserId).trim();
    const assignedList = Array.isArray(job.assigned_users_details)
      ? job.assigned_users_details
      : (Array.isArray(job.assigned_users) ? job.assigned_users : []);
    const assignedIds = assignedList.map((user: any) => this.getUserIdFromValue(user)).filter(Boolean);

    return assignedIds.includes(currentId);
  }

  // Merged: Kept Parent's stricter string normalization for safety
  canMoveCandidate(): boolean {
    if (this.isSuperUser) return true;

    if (this.currentUserId) {
      const currentIdStr = String(this.currentUserId).trim();
      return this.authorizedUserIds.includes(currentIdStr);
    }

    return false;
  }

  loadPipeline() {
    if (!this.jobId) return;
    this.atsService.getPipelineForJob(this.jobId).subscribe(apps => {
      this.stages.forEach(stage => this.pipelineData[stage] = []);
      apps.forEach(app => {
        this.useInboxPersonAsCandidate(app);
        if (this.pipelineData[app.stage]) {
          this.pipelineData[app.stage].push(app);
        }
      });
    });
  }

  /**
   * A person from the Needs info list can be in a pipeline (they need a resume). The board shows every card
   * from `candidate_details`, so for these people it is filled from `intake_details` and flagged `is_intake`.
   */
  private useInboxPersonAsCandidate(app: any): void {
    if (app.candidate_details || !app.intake_details) { return; }
    const p = app.intake_details;
    app.candidate_details = {
      ...p,
      first_name: p.first_name || '',
      last_name: p.last_name || '',
      resume: p.resume_path || null,
      total_experience: p.total_experience ?? 0,
      placement_status: null,
      is_intake: true,
    };
  }

  loadAllCandidates() {
    this.candidateService.getCandidates(1, false).subscribe(data => {
      // Since we pass paginate: false, data will be a flat array OR has .results if someone changes the backend unpredictably
      const candidates = Array.isArray(data) ? data : (data?.results || []);
      this.allCandidates = candidates;
      this.filteredCandidates = candidates;
    });
  }

  onJobSwitch() {
    if (!this.selectedJobId) return;

    const targetId = Number(this.selectedJobId);
    const targetExists = this.availableJobs.some(job => Number(job.id) === targetId);
    if (!targetExists) {
      this.alertMessage = "Access denied for this requirement.";
      this.alertButtons = ['OK'];
      this.showAlert = true;
      return;
    }

    this.router.navigate(['/recruiter-workflow-ats', targetId]);
  }

  getStageNameByData(data: any[]): string {
    return this.stages.find(stage => this.pipelineData[stage] === data) || '';
  }

  // --- DRAG AND DROP LOGIC (Merged Parent & Child) ---

  drop(event: CdkDragDrop<any[]>, newStage: string) {

    // 1. Check Permissions (Parent Logic: Strict check)
    if (!this.canMoveCandidate()) {
      this.alertMessage = "Access Denied: You are not assigned to this Job Requirement. Only assigned recruiters can perform this action.";
      this.alertButtons = ['OK'];
      this.showAlert = true;
      return;
    }

    // 2. Handle Drop
    if (event.previousContainer === event.container) {
      // Reordering within the same stage
      moveItemInArray(event.container.data, event.previousIndex, event.currentIndex);
    } else {
      // Moving to a new stage
      const prevStage = this.getStageNameByData(event.previousContainer.data);
      const prevIndex = this.stages.indexOf(prevStage);
      const newIndex = this.stages.indexOf(newStage);

      // 3. Merged: Backward Move Confirmation (Child Logic)
      if (newIndex < prevIndex) {
        this.pendingDragEvent = event;
        this.pendingNewStage = newStage;
        this.isBackwardMoveConfirmation = true;

        this.alertMessage = `You are moving this candidate back to '${newStage}'. Are you sure?`;
        this.alertButtons = ['Yes', 'No'];
        this.showAlert = true;
        return; // Stop here and wait for Alert Action
      }

      // 4. Merged: Skip Stage Prevention (Parent Logic)
      if (newStage !== 'Rejected' && newIndex > prevIndex + 1) {
        this.alertMessage = `Action Not Allowed: You cannot skip stages. Please move to '${this.stages[prevIndex + 1]}'.`;
        this.alertButtons = ['OK'];
        this.showAlert = true;
        return;
      }

      // 5. Process Transition (Child Logic Refactor)
      this.processStageTransition(event, newStage);
    }
  }

  // Merged: Helper method from Child to handle Input Modals vs Direct Drop
  processStageTransition(event: CdkDragDrop<any[]>, newStage: string) {

    // Check if we need the Interview Modal
    if (newStage === 'Interview') {
      this.pendingDragEvent = event;
      this.pendingNewStage = newStage;
      this.interviewDateInput = '';
      this.showInterviewModal = true;
      return;
    }

    // Check if we need the Rejection Modal
    if (newStage === 'Rejected') {
      this.pendingDragEvent = event;
      this.pendingNewStage = newStage;
      this.rejectionReasonInput = '';
      this.showRejectionModal = true;
      return;
    }

    // If no input needed, proceed immediately
    this.finalizeDrop(event, newStage);
  }

  // --- MODAL SUBMISSION HANDLERS ---

  submitInterview() {
    if (!this.interviewDateInput) {
      this.alertMessage = "Please select an interview date.";
      this.alertButtons = ['OK'];
      this.showAlert = true;
      return;
    }
    // If we have a pending drop event, execute it now with data
    if (this.pendingDragEvent) {
      this.finalizeDrop(this.pendingDragEvent, 'Interview', { interview_date: this.interviewDateInput });
      this.closeModals();
    }
  }

  submitRejection() {
    if (!this.rejectionReasonInput.trim()) {
      this.alertMessage = "Please enter a reason for rejection.";
      this.alertButtons = ['OK'];
      this.showAlert = true;
      return;
    }
    // If we have a pending drop event, execute it now with data
    if (this.pendingDragEvent) {
      this.finalizeDrop(this.pendingDragEvent, 'Rejected', { rejection_reason: this.rejectionReasonInput });
      this.closeModals();
    }
  }

  closeModals() {
    this.showInterviewModal = false;
    this.showRejectionModal = false;
    this.pendingDragEvent = null;
    this.pendingNewStage = '';
  }

  // --- FINALIZE DROP (VISUAL + API) ---

  finalizeDrop(event: CdkDragDrop<any[]>, newStage: string, metadata: any = {}) {
    const application = event.previousContainer.data[event.previousIndex];

    // Visually move the item in the UI arrays
    transferArrayItem(
      event.previousContainer.data,
      event.container.data,
      event.previousIndex,
      event.currentIndex,
    );

    // Call API to update status
    this.atsService.updateStage(application.id, newStage, metadata).subscribe({
      next: (res) => console.log('Stage updated successfully', res),
      error: (err) => {
        // The server explains rules such as "complete this person's profile before an offer or hire"
        const reason = err?.error?.error || err?.error?.detail;
        this.alertMessage = reason ? `${reason} The card was moved back.` : "Failed to update stage on server. Reverting changes.";
        this.alertButtons = ['OK'];
        this.showAlert = true;
        this.loadPipeline(); // Reload to revert UI state
      }
    });
  }

  // --- EXCEL DOWNLOAD LOGIC ---

  downloadStageReport(stage: string) {
    const candidatesInStage = this.pipelineData[stage];

    if (!candidatesInStage || candidatesInStage.length === 0) {
      this.alertMessage = `No candidates found in the '${stage}' stage to export.`;
      this.alertButtons = ['OK'];
      this.showAlert = true;
      return;
    }

    const exportData = candidatesInStage.map(app => {
      const c = app.candidate_details;
      // Merged: Check BOTH fields to resolve resume link
      const resumeLink = c.resume_url || c.resume || '';

      return {
        'Candidate Name': `${c.first_name} ${c.last_name}`,
        'Email': c.email,
        'Phone Number': c.phone_number,
        'Current Location': c.current_location,
        'Preferred Location': c.preferred_location,
        'Total Exp': `${c.total_experience_min} - ${c.total_experience_max} Years`,
        'Relevant Exp': `${c.relevant_experience_min} - ${c.relevant_experience_max} Years`,
        'Current CTC': c.current_ctc,
        'Expected CTC': `${c.expected_ctc_min} - ${c.expected_ctc_max} LPA`,
        'Notice Period': c.notice_period,
        'Skills': c.skills,
        'Gender': c.gender,
        'Stage Updated': app.updated_at ? new Date(app.updated_at).toLocaleDateString() : '',
        'Rejection Reason': app.rejection_reason || 'N/A',
        'Interview Date': app.interview_date || 'N/A',
        'CV Link': resumeLink
      };
    });

    const worksheet: XLSX.WorkSheet = XLSX.utils.json_to_sheet(exportData);

    // --- HYPERLINK BUTTON LOGIC ---
    const range = XLSX.utils.decode_range(worksheet['!ref']!);
    const headers = Object.keys(exportData[0]);
    const linkColIndex = headers.indexOf('CV Link');

    if (linkColIndex !== -1) {
      for (let R = 1; R <= range.e.r; ++R) {
        const cellAddress = XLSX.utils.encode_cell({ r: R, c: linkColIndex });
        const cell = worksheet[cellAddress];

        if (cell && cell.v && cell.v !== '') {
          cell.l = { Target: cell.v as string };
          cell.v = "OPEN RESUME";
        } else if (cell) {
          cell.v = "No Resume";
        }
      }
    }

    // Adjust column width for visibility
    if (!worksheet['!cols']) worksheet['!cols'] = [];
    worksheet['!cols'][linkColIndex] = { wch: 15 };

    const workbook: XLSX.WorkBook = {
      Sheets: { 'Candidates': worksheet },
      SheetNames: ['Candidates']
    };

    const excelBuffer: any = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
    this.saveAsExcelFile(excelBuffer, `${this.clientName}_${stage}_Report`);
  }

  private saveAsExcelFile(buffer: any, fileName: string): void {
    const EXCEL_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=UTF-8';
    const EXCEL_EXTENSION = '.xlsx';
    const data: Blob = new Blob([buffer], { type: EXCEL_TYPE });

    const dateStr = new Date().toISOString().slice(0, 10);
    FileSaver.saveAs(data, fileName + '_' + dateStr + EXCEL_EXTENSION);
  }

  loadPlatformSettings() {
    this.candidateService.getPlatformSettings().subscribe({
      next: (res) => {
        if (res && res.placement_cooldown_months) {
          this.cooldownMonths = res.placement_cooldown_months;
        }
      },
      error: () => {
        this.cooldownMonths = 6;
      }
    });
  }

  // --- ADD CANDIDATE (Multi-Field Search & Disambiguation) ---

  filterCandidates(event: any) {
    const term = (event.target.value || '').toLowerCase().trim();
    if (!term) {
      this.filteredCandidates = this.allCandidates;
      return;
    }

    this.filteredCandidates = this.allCandidates.filter(c => {
      const fullName = `${c.first_name || ''} ${c.last_name || ''}`.toLowerCase();
      const email = (c.email || '').toLowerCase();
      const phone = (c.phone_number || '').toLowerCase();
      const skills = (c.skills || '').toLowerCase();
      const location = (c.current_location || '').toLowerCase();
      const sourcer = (c.sourced_by_name || c.recruiter_name || '').toLowerCase();
      const source = (c.source || '').toLowerCase();

      return (
        fullName.includes(term) ||
        email.includes(term) ||
        phone.includes(term) ||
        skills.includes(term) ||
        location.includes(term) ||
        sourcer.includes(term) ||
        source.includes(term)
      );
    });
  }

  // Helper Methods for Disambiguation & Badges
  getInitials(cand: any): string {
    if (!cand) return '??';
    const first = (cand.first_name || '').trim();
    const last = (cand.last_name || '').trim();
    const f = first ? first[0].toUpperCase() : '';
    const l = last ? last[0].toUpperCase() : '';
    return (f + l) || 'C';
  }

  maskPhone(phone: string): string {
    if (!phone) return '';
    const clean = phone.replace(/[^0-9]/g, '');
    if (clean.length <= 4) return phone;
    return `••••••${clean.slice(-4)}`;
  }

  getSourceClass(source: string): string {
    if (!source) return 'source-default';
    const s = source.toLowerCase();
    if (s.includes('naukri')) return 'source-naukri';
    if (s.includes('linkedin')) return 'source-linkedin';
    if (s.includes('indeed')) return 'source-indeed';
    if (s.includes('referral')) return 'source-referral';
    if (s.includes('form') || s.includes('collection')) return 'source-form';
    return 'source-default';
  }

  getTopSkills(skills: any, limit: number = 3): string[] {
    if (!skills) return [];
    let list: string[] = [];
    if (Array.isArray(skills)) {
      list = skills;
    } else if (typeof skills === 'string') {
      list = skills.split(/[,;\n]+/).map(s => s.trim()).filter(Boolean);
    }
    return list.slice(0, limit);
  }

  getSkillOverflow(skills: any, limit: number = 3): number {
    if (!skills) return 0;
    let list: string[] = [];
    if (Array.isArray(skills)) {
      list = skills;
    } else if (typeof skills === 'string') {
      list = skills.split(/[,;\n]+/).map(s => s.trim()).filter(Boolean);
    }
    return Math.max(0, list.length - limit);
  }

  isRecentlyPlaced(candidate: any): boolean {
    if (!candidate || !candidate.placement_status || !candidate.placement_at) {
      return false;
    }
    const placedDate = new Date(candidate.placement_at).getTime();
    if (isNaN(placedDate)) return false;
    const cooldownMs = this.cooldownMonths * 30.44 * 24 * 60 * 60 * 1000;
    return (Date.now() - placedDate) < cooldownMs;
  }

  getSourcerDisplayName(candidate: any): string {
    if (!candidate) return 'N/A';
    return candidate.sourced_by_name || candidate.recruiter_name || 'N/A';
  }

  // New Method: Check permission before opening dropdown
  toggleAddCandidate() {
    if (!this.canMoveCandidate()) {
      this.alertMessage = "Access Denied: You are not assigned to this Job Requirement. Only assigned recruiters can perform this action.";
      this.alertButtons = ['OK'];
      this.showAlert = true;
      return;
    }
    this.showAddCandidate = !this.showAddCandidate;
  }

  onPlacedCandidateClick(candidate: any, event?: Event): void {
    if (event) {
      event.stopPropagation();
    }
    const clientName = candidate.placement_client_name || 'another client';
    this.alertMessage = `Cannot add candidate: Candidate was placed at ${clientName} and is in active cooldown (${this.cooldownMonths} months). Ongoing interview pipelines can continue, but enrolling into new pipelines is restricted.`;
    this.alertButtons = ['OK'];
    this.showAlert = true;
  }

  addCandidateToPipeline(candidate: any) {
    if (!this.jobId) return;

    // Double Check Permission (Safety)
    if (!this.canMoveCandidate()) {
      this.alertMessage = "Access Denied: You are not assigned to this Job Requirement. Only assigned recruiters can perform this action.";
      this.alertButtons = ['OK'];
      this.showAlert = true;
      return;
    }

    // Cooldown check for Placed/Hired candidates
    if (candidate.placement_status === 'Hired' && this.isRecentlyPlaced(candidate)) {
      this.onPlacedCandidateClick(candidate);
      return;
    }

    const payload = {
      job_requirement: this.jobId,
      candidate: candidate.id,
      stage: 'Sourced'
    };

    this.atsService.addCandidateToJob(payload).subscribe({
      next: (newApp) => {
        newApp.candidate_details = candidate;
        this.pipelineData['Sourced'].push(newApp);
        this.showAddCandidate = false;
        this.alertMessage = "Candidate added to Sourced successfully!";
        this.alertButtons = ['OK'];
        this.showAlert = true;
      },
      error: (err) => {
        if (err.error && err.error.candidate) {
          this.alertMessage = Array.isArray(err.error.candidate) ? err.error.candidate.join(' ') : err.error.candidate;
        } else if (err.error && err.error.non_field_errors) {
          this.alertMessage = "Candidate is already in this pipeline.";
        } else {
          this.alertMessage = err.error?.error || "Failed to add candidate.";
        }
        this.alertButtons = ['OK'];
        this.showAlert = true;
      }
    });
  }

  // --- CANDIDATE DETAILS DRAWER & FILTERING ---

  get totalPipelineCount(): number {
    let total = 0;
    for (const stage of this.stages) {
      total += (this.pipelineData[stage]?.length || 0);
    }
    return total;
  }

  isCardVisible(cand: any): boolean {
    if (!this.pipelineSearchTerm || !cand) return true;
    const term = this.pipelineSearchTerm.toLowerCase().trim();
    const name = `${cand.first_name || ''} ${cand.last_name || ''}`.toLowerCase();
    const skills = (cand.skills || '').toLowerCase();
    const phone = (cand.phone_number || '').toLowerCase();
    const loc = (cand.current_location || '').toLowerCase();
    const sourcer = (cand.sourced_by_name || cand.recruiter_name || '').toLowerCase();
    return name.includes(term) || skills.includes(term) || phone.includes(term) || loc.includes(term) || sourcer.includes(term);
  }

  getVisibleStageCount(stage: string): number {
    const list = this.pipelineData[stage] || [];
    if (!this.pipelineSearchTerm) return list.length;
    return list.filter(app => this.isCardVisible(app.candidate_details)).length;
  }

  viewCandidateDetails(candidate: any, initialTab: 'overview' | 'resume' | 'feedback' | 'sourcing' = 'overview') {
    this.selectedCandidate = candidate;
    this.activeDrawerTab = initialTab;
    this.showCandidateDetails = true;
  }

  closeCandidateDetails() {
    this.showCandidateDetails = false;
    this.selectedCandidate = null;
    this.activeDrawerTab = 'overview';
  }

  openResume(url: string) {
    if (url) {
      // If it's a GCS file or path, dynamically fetch a fresh signed URL first
      if (url.includes('storage.googleapis.com') || !/^https?:\/\//i.test(url) || url.includes('/media/')) {
        this.candidateService.getSignedUrl(url).subscribe({
          next: (res) => {
            window.open(res.signed_url, '_blank');
          },
          error: (err) => {
            // Fallback to original URL
            window.open(url, '_blank');
          }
        });
      } else {
        window.open(url, '_blank');
      }
    } else {
      this.alertMessage = "No resume available for this candidate.";
      this.alertButtons = ['OK'];
      this.showAlert = true;
    }
  }

  // --- ALERT CLOSE HANDLERS (Merged Child Logic) ---
  onAlertClose() {
    this.showAlert = false;
  }

  onAlertAction(btn: string) {
    this.showAlert = false;

    // Merged: Handle Backward Move Confirmation
    if (this.isBackwardMoveConfirmation) {
      if (btn === 'Yes' && this.pendingDragEvent) {
        // User said YES: Continue with the move
        this.processStageTransition(this.pendingDragEvent, this.pendingNewStage);
      } else {
        // User said NO: Cancel everything
        this.pendingDragEvent = null;
        this.pendingNewStage = '';
        // Note: The visual drag was already reverted by CDK drag-drop default behavior if not transferred
      }
      // Reset the flag
      this.isBackwardMoveConfirmation = false;
    }
  }
}
