// candidate-job-detail-view.component.ts

import { Component, OnInit, OnDestroy, ViewChild, ElementRef, Inject } from '@angular/core';
import { Title, Meta } from '@angular/platform-browser';
import { DOCUMENT } from '@angular/common';
import { JobsService } from '../../services/job.service';
import { ActivatedRoute, Router } from '@angular/router';
import { forkJoin, of, Subject } from 'rxjs';
import { catchError } from 'rxjs/operators';

import { RouterModule } from '@angular/router'
import { CommonModule } from '@angular/common'
import { FormsModule } from '@angular/forms'

import { AlertMessageComponent } from 'src/app/components/alert-message/alert-message.component';
import { NavbarForCandidateView } from 'src/app/components/navbar-for-candidate-view/navbar-for-candidate-view.component';
import { JobCardsComponent } from 'src/app/components/job-cards/job-cards.component';
import { CandidateJobDetailsComponent } from 'src/app/components/candidate-job-details/candidate-job-details.component';
import { AuthService } from 'src/app/services/candidate.service';
import { jobLocations } from 'src/app/utils/job-display';

interface FacetOption { key: string; label: string; count: number; }

// Years each experience level covers; a job matches a level when its experience range overlaps it.
const EXPERIENCE_LEVELS = [
  { key: 'entry', label: 'Entry Level', years: '0-1 yrs', min: 0, max: 1 },
  { key: 'mid', label: 'Mid Level', years: '2-4 yrs', min: 2, max: 4 },
  { key: 'senior', label: 'Senior Level', years: '5-8 yrs', min: 5, max: 8 },
  { key: 'lead', label: 'Lead / Principal', years: '9+ yrs', min: 9, max: Infinity },
];

const norm = (v: unknown): string => String(v ?? '').trim().toLowerCase();
const salaryOf = (v: unknown): number | null => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; };
const experienceOverlaps = (job: any, level: { min: number; max: number }): boolean => {
  const min = job.total_experience_min ?? 0;
  const max = job.total_experience_max ?? min;
  return min <= level.max && max >= level.min;
};

@Component({
  selector: 'candidate-job-detail-view',
  standalone: true,
  imports: [ RouterModule, FormsModule, CommonModule,
    AlertMessageComponent, NavbarForCandidateView, JobCardsComponent,
    CandidateJobDetailsComponent,
  ],
  templateUrl: './candidate-job-detail-view.component.html',
  styleUrls: ['./candidate-job-detail-view.component.css'],
})
export class CandidateJobDetailView implements OnInit, OnDestroy {
  selectedJobId: number | null = null;
  selectedJob: any | null = null;
  public activeTab: 'recommended' | 'saved' | 'disliked' | 'applied' = 'recommended';

  isLoading: boolean = true;
  errorMessage: string | null = null;

  // Master lists for each category (unfiltered data)
  private masterRecommendedJobs: any[] = [];
  private masterSavedJobs: any[] = [];
  private masterAppliedJobs: any[] = [];
  private masterDislikedJobs: any[] = [];

  // Filtered lists for each category
  private filteredRecommendedJobs: any[] = [];
  private filteredSavedJobs: any[] = [];
  private filteredAppliedJobs: any[] = [];
  private filteredDislikedJobs: any[] = [];

  // Every job that passes the filters, sorted. The job-cards component gets the current page of it.
  public jobsToDisplay: any[] = [];

  public allAssessments: any[] = [];

  private destroy$ = new Subject<void>();

  // Search and filter models
  searchJobTitle: string = '';
  selectedTypes = new Set<string>();
  selectedWorkModes = new Set<string>();
  selectedLocations = new Set<string>();
  selectedExperience = new Set<string>();
  datePosted: string = '';
  salaryMin = 0;
  salaryMax = 0;
  salaryCeil = 0;
  noMatchesFound: boolean = false;

  // Filter panel view state
  readonly experienceLevels = EXPERIENCE_LEVELS;
  readonly dateOptions = [
    { key: '24h', label: 'Last 24 hours' },
    { key: 'week', label: 'Past week' },
    { key: 'month', label: 'Past month' },
  ];
  openGroups = new Set<string>();
  showAllLocations = false;
  readonly visibleLocations = 5;
  typeOptions: FacetOption[] = [];
  workModeOptions: FacetOption[] = [];
  locationOptions: FacetOption[] = [];
  experienceCounts: Record<string, number> = {};

  // Sorting, paging and match scores
  sortBy: 'match' | 'newest' = 'match';
  readonly pageSize = 9;
  currentPage = 1;
  matchScores: Record<number, number> = {};
  // 'applying' while the request is in flight, 'applied' once it succeeded (the card stays in place until the next load).
  applyState: Record<number, 'applying' | 'applied'> = {};
  private userPickedJob = false;

  @ViewChild('detailsPanel') detailsPanel?: ElementRef<HTMLElement>;

  showAssessmentAlert = false;
  assessmentAlertMessage = '';
  assessmentAlertButtons: string[] = [];
  private pendingDislikeJob: any | null = null;
  private appliedAssessmentId: number | null = null;
  private urlJobNoticeShown = false;

  toastMessage: string | null = null;
  toastAction: { label: string; run: () => void } | null = null;
  private toastTimer: any;

  constructor(
    private title: Title,
    private meta: Meta,
    private route: ActivatedRoute,
    private jobService: JobsService,
    private router: Router,
    private authService: AuthService,
    @Inject(DOCUMENT) private document: Document
  ) {
    this.title.setTitle('Candidate-Job-Detail-View - Flashyre');
    this.meta.addTags([
      {
        property: 'og:title',
        content: 'Candidate-Job-Detail-View - Flashyre',
      },
    ]);
  }

  ngOnInit(): void {
    this.fetchAllJobs();
  }

  ngOnDestroy(): void {
    clearTimeout(this.toastTimer);
    this.destroy$.next();
    this.destroy$.complete();
  }

  // ---------- Filter panel ----------

  get salaryActive(): boolean {
    return this.salaryCeil > 0 && (this.salaryMin > 0 || this.salaryMax < this.salaryCeil);
  }

  get hasActiveFilters(): boolean {
    return !!(this.searchJobTitle || this.selectedTypes.size || this.selectedWorkModes.size ||
      this.selectedLocations.size || this.selectedExperience.size || this.datePosted || this.salaryActive);
  }

  toggleGroup(group: string): void {
    this.openGroups.has(group) ? this.openGroups.delete(group) : this.openGroups.add(group);
  }

  toggleOption(selected: Set<string>, key: string): void {
    selected.has(key) ? selected.delete(key) : selected.add(key);
    this.onFiltersChanged();
  }

  setDatePosted(key: string): void {
    this.datePosted = this.datePosted === key ? '' : key;
    this.onFiltersChanged();
  }

  onSalaryChange(changed: 'min' | 'max'): void {
    if (changed === 'min' && this.salaryMin > this.salaryMax) this.salaryMin = this.salaryMax;
    if (changed === 'max' && this.salaryMax < this.salaryMin) this.salaryMax = this.salaryMin;
    this.onFiltersChanged();
  }

  clearFilters(): void {
    this.searchJobTitle = '';
    this.selectedTypes.clear();
    this.selectedWorkModes.clear();
    this.selectedLocations.clear();
    this.selectedExperience.clear();
    this.datePosted = '';
    this.salaryMin = 0;
    this.salaryMax = this.salaryCeil;
    this.onFiltersChanged();
  }

  onFiltersChanged(): void {
    this.currentPage = 1;
    this.runFilterPipeline();
  }

  onSortChange(): void {
    this.currentPage = 1;
    this.selectedJobId = null; // select the first job of the new order
    this.updateJobsToDisplay();
  }

  private sourceList(): any[] {
    switch (this.activeTab) {
      case 'saved': return this.masterSavedJobs;
      case 'disliked': return this.masterDislikedJobs;
      case 'applied': return this.masterAppliedJobs;
      default: return this.masterRecommendedJobs;
    }
  }

  // Options and counts for the filter panel come from the jobs of the active tab.
  private buildFacets(jobs: any[]): void {
    const count = (values: (job: any) => string[]): FacetOption[] => {
      const map = new Map<string, FacetOption>();
      jobs.forEach(job => values(job).forEach(label => {
        const key = norm(label);
        if (!key) return;
        const entry = map.get(key) ?? { key, label, count: 0 };
        entry.count++;
        map.set(key, entry);
      }));
      return [...map.values()].sort((a, b) => b.count - a.count);
    };
    this.typeOptions = count(j => [j.job_type]);
    this.workModeOptions = count(j => [j.workplace_type]);
    this.locationOptions = count(j => jobLocations(j));
    this.experienceCounts = {};
    EXPERIENCE_LEVELS.forEach(level => {
      this.experienceCounts[level.key] = jobs.filter(j => experienceOverlaps(j, level)).length;
    });
  }

  private runFilterPipeline(): void {
    const sourceList = this.sourceList();
    this.buildFacets(sourceList);

    let tempJobs = [...sourceList];

    const keyword = this.searchJobTitle.toLowerCase().trim();
    if (keyword) {
      tempJobs = tempJobs.filter(job =>
        (job.title || '').toLowerCase().includes(keyword) ||
        (job.description || '').toLowerCase().includes(keyword) ||
        (job.company_name || '').toLowerCase().includes(keyword)
      );
    }

    if (this.selectedTypes.size) {
      tempJobs = tempJobs.filter(j => this.selectedTypes.has(norm(j.job_type)));
    }
    if (this.selectedWorkModes.size) {
      tempJobs = tempJobs.filter(j => this.selectedWorkModes.has(norm(j.workplace_type)));
    }
    if (this.selectedLocations.size) {
      tempJobs = tempJobs.filter(j => jobLocations(j).some(l => this.selectedLocations.has(norm(l))));
    }
    if (this.selectedExperience.size) {
      const levels = EXPERIENCE_LEVELS.filter(l => this.selectedExperience.has(l.key));
      tempJobs = tempJobs.filter(j => levels.some(l => experienceOverlaps(j, l)));
    }

    if (this.datePosted) {
      const cutoffDate = new Date();
      if (this.datePosted === '24h') cutoffDate.setDate(cutoffDate.getDate() - 1);
      else if (this.datePosted === 'week') cutoffDate.setDate(cutoffDate.getDate() - 7);
      else if (this.datePosted === 'month') cutoffDate.setMonth(cutoffDate.getMonth() - 1);
      tempJobs = tempJobs.filter(job => job.created_at && new Date(job.created_at) >= cutoffDate);
    }

    if (this.salaryActive) {
      tempJobs = tempJobs.filter(j => {
        const min = salaryOf(j.min_budget);
        const max = salaryOf(j.max_budget);
        if (min === null && max === null) return false;
        return (max ?? min!) >= this.salaryMin && (min ?? max!) <= this.salaryMax;
      });
    }

    switch (this.activeTab) {
      case 'recommended': this.filteredRecommendedJobs = tempJobs; break;
      case 'saved': this.filteredSavedJobs = tempJobs; break;
      case 'disliked': this.filteredDislikedJobs = tempJobs; break;
      case 'applied': this.filteredAppliedJobs = tempJobs; break;
    }

    this.noMatchesFound = tempJobs.length === 0 && this.hasActiveFilters;

    this.updateJobsToDisplay();
  }

  fetchAllJobs(): void {
    this.isLoading = true;
    this.errorMessage = null;

    const userId = localStorage.getItem('user_id');
    if (!userId) {
      this.errorMessage = "User not found. Please log in again.";
      this.isLoading = false;
      this.masterRecommendedJobs = this.filteredRecommendedJobs = [];
      this.masterSavedJobs = this.filteredSavedJobs = [];
      this.masterAppliedJobs = this.filteredAppliedJobs = [];
      this.updateJobsToDisplay();
      return;
    }

    forkJoin({
      recommended: this.jobService.fetchJobs(),
      // Only the job list is essential; the other calls fall back to empty so one failure does not blank the page.
      saved: this.jobService.fetchSavedJobs(userId).pipe(catchError(() => of([] as any[]))),
      applied: this.jobService.fetchAppliedJobDetails().pipe(catchError(() => of([] as any[]))),
      assessments: this.jobService.fetchAssessments().pipe(catchError(() => of([] as any[]))),
      disliked: this.authService.getDislikedJobs(userId).pipe(catchError(() => of({ disliked_jobs: [] as any[] })))
    }).subscribe({
      next: (results) => {
        this.allAssessments = results.assessments;

        const cleanList = (list: any[]) => {
          list.forEach(job => {
            if (job.description) {
              job.description = this.sanitizeJobDescription(job.description);
            }
          });
        };

        cleanList(results.recommended);
        cleanList(results.saved);
        cleanList(results.applied);

        // Create Sets for efficient filtering.
        const dislikedJobIds = new Set((results.disliked.disliked_jobs || []).map((d: any) => d?.job_id ?? d));
        const savedJobIds = new Set(results.saved.map(j => j.job_id));
        const appliedJobIds = new Set(results.applied.map(j => j.job_id));

        // 1. Filter Recommended Jobs: Must not be disliked, saved, or applied.
        const filteredRecommended = results.recommended.filter(job =>
          !dislikedJobIds.has(job.job_id) &&
          !savedJobIds.has(job.job_id) &&
          !appliedJobIds.has(job.job_id)
        );

        // 2. Filter Saved Jobs: Must not be disliked.
        const filteredSaved = results.saved.filter(job => !dislikedJobIds.has(job.job_id));

        // 3. Filter Applied Jobs: Must not be disliked.
        const filteredApplied = results.applied.filter(job => !dislikedJobIds.has(job.job_id));

        this.loadDislikedJobs(
          [...dislikedJobIds] as number[],
          new Map([...results.recommended, ...results.saved, ...results.applied].map(j => [j.job_id, j] as [number, any]))
        );

        // Sort the filtered lists
        filteredRecommended.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
        filteredSaved.sort((a, b) => new Date(b.saved_at).getTime() - new Date(a.saved_at).getTime());
        filteredApplied.sort((a, b) => new Date(b.applied_at).getTime() - new Date(a.applied_at).getTime());

        // Populate master lists with the correctly filtered and sorted data.
        this.masterRecommendedJobs = this.filteredRecommendedJobs = filteredRecommended;
        this.masterSavedJobs = this.filteredSavedJobs = filteredSaved;
        this.masterAppliedJobs = this.filteredAppliedJobs = filteredApplied;

        // The salary slider spans the highest salary found in the loaded jobs.
        const salaries = [...filteredRecommended, ...filteredSaved, ...filteredApplied]
          .map(j => salaryOf(j.max_budget) ?? salaryOf(j.min_budget) ?? 0);
        this.salaryCeil = Math.ceil(Math.max(0, ...salaries));
        this.salaryMin = 0;
        this.salaryMax = this.salaryCeil;

        this.runFilterPipeline();
        this.isLoading = false;
        this.fetchMatchScores([...filteredRecommended, ...filteredApplied].map(j => j.job_id));
      },
      error: (err) => {
        console.error('Failed to fetch all jobs:', err);
        this.errorMessage = 'Failed to load job data. Please try again later.';
        this.isLoading = false;
        // Reset all lists on error
        this.masterRecommendedJobs = this.filteredRecommendedJobs = [];
        this.masterSavedJobs = this.filteredSavedJobs = [];
        this.masterAppliedJobs = this.filteredAppliedJobs = [];
        this.updateJobsToDisplay();
      }
    });
  }

  // The match-score endpoint accepts at most 100 job ids per request.
  private fetchMatchScores(jobIds: number[]): void {
    const chunks: number[][] = [];
    for (let i = 0; i < jobIds.length; i += 100) chunks.push(jobIds.slice(i, i + 100));
    if (!chunks.length) return;
    forkJoin(chunks.map(ids => this.authService.getMatchScores(ids))).subscribe({
      next: results => {
        results.forEach(scores => Object.assign(this.matchScores, scores));
        // The best match is now first. Select it unless the user already picked a job or the URL names one.
        if (!this.userPickedJob && !this.route.snapshot.queryParams['jobId']) this.selectedJobId = null;
        this.updateJobsToDisplay();
      },
      error: err => console.error('Failed to fetch match scores:', err),
    });
  }

  // The server only lists disliked job ids, so the jobs are taken from the lists already loaded, or fetched one by one.
  private loadDislikedJobs(ids: number[], known: Map<number, any>): void {
    const missing = ids.filter(id => !known.has(id));
    const fetched$ = missing.length
      ? forkJoin(missing.map(id => this.jobService.getJobById(id).pipe(catchError(() => of(null)))))
      : of([] as any[]);
    fetched$.subscribe(fetched => {
      const loaded = fetched
        .map((job, i) => job && { ...job, job_id: job.job_id ?? missing[i], description: this.sanitizeJobDescription(job.description) })
        .filter(Boolean);
      this.masterDislikedJobs = [...ids.map(id => known.get(id)).filter(Boolean), ...loaded];
      if (this.activeTab === 'disliked') this.runFilterPipeline();
    });
  }

  private setInitialJobSelection(): void {
    // Keep the current selection while the job is still in the list.
    const current = this.jobsToDisplay.find(job => job.job_id === this.selectedJobId);
    if (current) {
      this.selectedJob = current;
      return;
    }

    const jobIdFromUrl = this.route.snapshot.queryParams['jobId'];
    const urlJob = jobIdFromUrl
      ? this.jobsToDisplay.find(job => job.job_id === parseInt(jobIdFromUrl, 10))
      : null;
    if (jobIdFromUrl && !urlJob && !this.urlJobNoticeShown) {
      this.urlJobNoticeShown = true;
      this.showToast('The job in the link was not found in this list.');
    }
    const job = urlJob ?? this.jobsToDisplay[0] ?? null;

    this.selectedJobId = job?.job_id ?? null;
    this.selectedJob = job;
    if (job) {
      this.currentPage = Math.floor(this.jobsToDisplay.indexOf(job) / this.pageSize) + 1;
    }
  }

  // Updates the displayed jobs based on the active tab's filtered list
  private updateJobsToDisplay(): void {
    switch (this.activeTab) {
      case 'recommended':
        this.jobsToDisplay = [...this.filteredRecommendedJobs];
        break;
      case 'saved':
        this.jobsToDisplay = [...this.filteredSavedJobs];
        break;
      case 'disliked':
        this.jobsToDisplay = [...this.filteredDislikedJobs];
        break;
      case 'applied':
        this.jobsToDisplay = [...this.filteredAppliedJobs];
        break;
    }
    if (this.sortBy === 'match') {
      this.jobsToDisplay.sort((a, b) => (this.matchScores[b.job_id] ?? 0) - (this.matchScores[a.job_id] ?? 0));
    }
    this.currentPage = Math.min(this.currentPage, this.totalPages);
    this.setInitialJobSelection();
  }

  // ---------- Paging ----------

  get pagedJobs(): any[] {
    const start = (this.currentPage - 1) * this.pageSize;
    return this.jobsToDisplay.slice(start, start + this.pageSize);
  }

  get totalPages(): number {
    return Math.max(1, Math.ceil(this.jobsToDisplay.length / this.pageSize));
  }

  get pageNumbers(): number[] {
    return Array.from({ length: this.totalPages }, (_, i) => i + 1);
  }

  goToPage(page: number): void {
    if (page < 1 || page > this.totalPages) return;
    this.currentPage = page;
    // Show the first job of the new page in the panel so a card is always highlighted.
    this.selectedJob = this.pagedJobs[0] ?? null;
    this.selectedJobId = this.selectedJob?.job_id ?? null;
    this.document.getElementById('results-head')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // Runs filter pipeline on tab change
  private selectTab(tab: 'recommended' | 'saved' | 'disliked' | 'applied'): void {
    if (this.activeTab !== tab) {
      this.activeTab = tab;
      this.currentPage = 1;
      this.runFilterPipeline(); // This will filter the new source and update jobsToDisplay
    }
  }

  selectRecommendedTab(): void { this.selectTab('recommended'); }
  selectSavedTab(): void { this.selectTab('saved'); }
  selectDislikedTab(): void { this.selectTab('disliked'); }
  selectAppliedTab(): void { this.selectTab('applied'); }

  /**
   * MODIFIED: This method now also checks if the successfully applied job
   * has an assessment and triggers the prompt if necessary.
   */
  onJobApplied(appliedJob: any): void {
    // Add an application date to the job object for immediate sorting
    appliedJob.applied_at = new Date().toISOString();

    // The existing logic to move the job between lists remains the same
    // The card stays where it is, marked Applied, so the user sees what happened; the next load drops it from the other lists.
    this.applyState[appliedJob.job_id] = 'applied';
    this.masterAppliedJobs.unshift(appliedJob);
    this.masterAppliedJobs.sort((a, b) => new Date(b.applied_at).getTime() - new Date(a.applied_at).getTime());

    // Remember the assessment now: runFilterPipeline() may select a different job.
    this.appliedAssessmentId = appliedJob.assessment ?? null;
    this.runFilterPipeline();
    this.showToast(`Application sent to ${appliedJob.company_name}`, { label: 'View in Applied', run: () => this.selectAppliedTab() });

    if (appliedJob.assessment != null && (appliedJob.attempts_remaining || 0) > 0) {
      this.assessmentAlertMessage = 'You have successfully applied! Take the assessment now to complete your application.';
      this.assessmentAlertButtons = ['Later', 'Assessment Now'];
      this.showAssessmentAlert = true;
    }
  }

  /** Apply from the job card. Mirrors the apply button in the details panel. */
  applyToJob(job: any): void {
    if (this.applyState[job.job_id]) return;
    this.applyState[job.job_id] = 'applying';
    this.authService.applyForJob(job.job_id, job.matching_score).subscribe({
      next: () => {
        this.jobService.removeJobFromCache(job.job_id);
        this.onJobApplied(job);
      },
      error: error => {
        delete this.applyState[job.job_id];
        this.showAlert(error.message || 'Failed to apply for this job');
      },
    });
  }

  saveJob(job: any): void {
    const userId = localStorage.getItem('user_id');
    if (!userId) return;
    this.authService.saveJob(userId, String(job.job_id)).subscribe({
      next: () => {
        this.jobService.notifyJobInteraction(String(job.job_id), 'save', true);
        this.onJobSaved(job);
        this.showToast('Job saved to your list');
      },
      error: error => this.showAlert('Failed to save this job: ' + (error.error?.detail || error.message)),
    });
  }

  confirmDislike(job: any): void {
    this.pendingDislikeJob = job;
    this.assessmentAlertMessage = 'Are you sure you want to dislike this job?';
    this.assessmentAlertButtons = ['Cancel', 'Dislike'];
    this.showAssessmentAlert = true;
  }

  private dislikeJob(job: any): void {
    const userId = localStorage.getItem('user_id');
    if (!userId) return;
    this.authService.dislikeJob(userId, String(job.job_id)).subscribe({
      next: () => {
        this.jobService.notifyJobInteraction(String(job.job_id), 'dislike', true);
        this.onJobDisliked(job);
        this.showToast("We'll show fewer jobs like this");
      },
      error: error => this.showAlert('Failed to update dislike status: ' + (error.error?.detail || error.message)),
    });
  }

  private showAlert(message: string): void {
    this.assessmentAlertMessage = message;
    this.assessmentAlertButtons = ['Close'];
    this.showAssessmentAlert = true;
  }

  private showToast(message: string, action: { label: string; run: () => void } | null = null): void {
    this.toastMessage = message;
    this.toastAction = action;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toastMessage = null, action ? 6000 : 2800);
  }

  runToastAction(): void {
    this.toastAction?.run();
    this.toastMessage = null;
  }

  unsaveJob(job: any): void {
    const userId = localStorage.getItem('user_id');
    if (!userId) return;
    this.authService.removeSavedJob(userId, String(job.job_id)).subscribe({
      next: () => {
        this.onJobUnsaved(job);
        this.showToast('Removed from saved');
      },
      error: error => this.showAlert('Failed to remove this job: ' + (error.error?.detail || error.message)),
    });
  }

  undislikeJob(job: any): void {
    const userId = localStorage.getItem('user_id');
    if (!userId) return;
    this.authService.removeDislikedJob(userId, String(job.job_id)).subscribe({
      next: () => {
        this.onJobUndisliked(job);
        this.showToast('Moved back to recommended');
      },
      error: error => this.showAlert('Failed to undo: ' + (error.error?.detail || error.message)),
    });
  }

  /**
   * Navigates to the assessment rules page with the full assessment object.
   * It looks up the assessment details from the `allAssessments` list.
   * @param assessmentId The ID of the assessment to navigate to.
   */
  navigateToAssessment(assessmentId: number): void {
    // 1. Find the full assessment object from the master list stored in this component.
    const selectedAssessment = this.allAssessments.find(a => a.assessment_id === assessmentId);

    // 2. Check if the assessment was found.
    if (!selectedAssessment) {
      console.error("Assessment details not found for id:", assessmentId);
      // Optionally, show an alert to the user.
      alert("Could not start the assessment. Details not found. Please try again later.");
      return;
    }

    // 3. Serialize the full object into a JSON string.
    const assessmentDataString = JSON.stringify(selectedAssessment);

    // 4. Navigate to the rules page with the serialized data as a query parameter.
    this.router.navigate(['/flashyre-assessment-rules-card'], {
      queryParams: { data: assessmentDataString }
    });
  }

  /**
   * Handles the user's choice from the alert (assessment prompt, dislike confirmation or error).
   * @param button The text of the button clicked.
   */
  handleAssessmentAlertAction(button: string): void {
    this.showAssessmentAlert = false; // Always hide the alert
    const action = button.toLowerCase();

    if (action === 'assessment now') {
      if (this.appliedAssessmentId) {
        this.navigateToAssessment(this.appliedAssessmentId);
      } else {
        console.error("Could not navigate to assessment: assessment ID is missing from the applied job.");
      }
    } else if (action === 'dislike' && this.pendingDislikeJob) {
      this.dislikeJob(this.pendingDislikeJob);
    }
    this.pendingDislikeJob = null;
  }

  onJobSaved(savedJob: any): void {
    // Add a saved date to the job object for immediate sorting
    savedJob.saved_at = new Date().toISOString();

    this.masterRecommendedJobs = this.masterRecommendedJobs.filter(j => j.job_id !== savedJob.job_id);
    if (!this.masterSavedJobs.some(j => j.job_id === savedJob.job_id)) {
      // Add to saved list and re-sort
      this.masterSavedJobs.unshift(savedJob);
      this.masterSavedJobs.sort((a, b) => new Date(b.saved_at).getTime() - new Date(a.saved_at).getTime());
    }
    this.runFilterPipeline();
  }

  onJobUnsaved(unsavedJob: any): void {
    this.masterSavedJobs = this.masterSavedJobs.filter(j => j.job_id !== unsavedJob.job_id);
    if (!this.masterRecommendedJobs.some(j => j.job_id === unsavedJob.job_id)) {
      // Add back to recommended list and re-sort
      this.masterRecommendedJobs.unshift(unsavedJob);
      this.masterRecommendedJobs.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    }
    this.runFilterPipeline();
  }

  onJobDisliked(dislikedJob: any): void {
    this.masterRecommendedJobs = this.masterRecommendedJobs.filter(j => j.job_id !== dislikedJob.job_id);
    this.masterSavedJobs = this.masterSavedJobs.filter(j => j.job_id !== dislikedJob.job_id);
    this.masterDislikedJobs = [dislikedJob, ...this.masterDislikedJobs.filter(j => j.job_id !== dislikedJob.job_id)];
    this.runFilterPipeline();
  }

  onJobUndisliked(undislikedJob: any): void {
    this.masterDislikedJobs = this.masterDislikedJobs.filter(j => j.job_id !== undislikedJob.job_id);
    if (!this.masterRecommendedJobs.some(j => j.job_id === undislikedJob.job_id)) {
      this.masterRecommendedJobs.unshift(undislikedJob);
    }
    this.runFilterPipeline();
  }

  onApplicationRevoked(revokedJobId: number): void {
    delete this.applyState[revokedJobId];
    const revokedJob = this.masterAppliedJobs.find(job => job.job_id === revokedJobId);
    if (revokedJob) {
      this.masterAppliedJobs = this.masterAppliedJobs.filter(job => job.job_id !== revokedJobId);
      this.showToast('Application revoked successfully');
      if (!this.masterRecommendedJobs.some(job => job.job_id === revokedJobId)) {
          this.masterRecommendedJobs.unshift(revokedJob);
      }
    }
    this.runFilterPipeline();
  }

  // Getters for counts now use the filtered lists to reflect the UI
  // Tab counts come from the full lists, so they stay right whichever tab is open.
  get recommendedJobCount(): number { return this.masterRecommendedJobs.length; }
  get savedJobCount(): number { return this.masterSavedJobs.length; }
  get dislikedJobCount(): number { return this.masterDislikedJobs.length; }
  get appliedJobCount(): number { return this.masterAppliedJobs.length; }

  onJobSelected(job: any): void {
    this.userPickedJob = true;
    this.selectedJobId = job?.job_id ?? null;
    this.selectedJob = job;
    // On narrow screens the details panel sits below the list, so bring it into view.
    // The selected card expands (0.5s) and pushes the panel down, so scroll once that has finished.
    if (window.innerWidth <= 980) {
      setTimeout(() => this.detailsPanel?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'start' }), 550);
    }
  }

  private sanitizeJobDescription(content: string): string {
    if (!content) return '';

    // STEP 1: Pre-clean known "junk" characters (Private Use Area unicode)
    // Replaces the "No Glyph" boxes with a standard bullet point.
    let cleaned = content.replace(/[-]/g, '• ');

    // Remove invisible control characters
    cleaned = cleaned.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');

    // STEP 2: Check for Plain Text
    if (!/<[a-z][\s\S]*>/i.test(cleaned)) {
      return cleaned.replace(/\n/g, '<br>');
    }

    // STEP 3: Clean HTML
    // DOMParser builds an inert document, so nothing in the markup (e.g. <img onerror>) runs while it is cleaned.
    const tempDiv = new DOMParser().parseFromString(cleaned, 'text/html').body;

    const allowedTags = ['B', 'STRONG', 'I', 'EM', 'U', 'UL', 'OL', 'LI', 'P', 'BR', 'DIV', 'SPAN'];

    const cleanNode = (element: HTMLElement) => {
      const children = Array.from(element.childNodes);
      children.forEach((node) => {
        if (node.nodeType === 1) {
          cleanNode(node as HTMLElement);
        }
      });

      if (element !== tempDiv) {
        const tagName = element.tagName;
        if (!allowedTags.includes(tagName)) {
          // Unwrap forbidden tags
          const parent = element.parentNode;
          while (element.firstChild) {
            parent?.insertBefore(element.firstChild, element);
          }
          parent?.removeChild(element);
        } else {
          // Remove attributes (like style="font-family: Symbol") which causes issues
          while (element.attributes.length > 0) {
            element.removeAttribute(element.attributes[0].name);
          }
        }
      }
    };

    cleanNode(tempDiv);
    return tempDiv.innerHTML;
  }
}
