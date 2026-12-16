// candidate-home.component.ts

import { Component, OnInit, OnDestroy } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { forkJoin, of, Subject } from 'rxjs';
import { catchError, takeUntil } from 'rxjs/operators';

import { AlertMessageComponent } from 'src/app/components/alert-message/alert-message.component';
import { NavbarForCandidateView } from 'src/app/components/navbar-for-candidate-view/navbar-for-candidate-view.component';
import { JobCardsComponent } from 'src/app/components/job-cards/job-cards.component';
import { JobsService } from 'src/app/services/job.service';
import { AuthService } from 'src/app/services/candidate.service';
import { ProfileService } from 'src/app/services/candidate-profile.service';

type Tab = 'recommended' | 'saved' | 'disliked';

@Component({
  selector: 'candidate-home',
  standalone: true,
  imports: [AlertMessageComponent, NavbarForCandidateView, JobCardsComponent],
  templateUrl: './candidate-home.component.html',
  styleUrls: ['./candidate-home.component.css'],
})
export class CandidateHome implements OnInit, OnDestroy {
  firstName = '';
  greeting = 'Hello';

  // The resume check has to finish before the banner shows, or it would flash for candidates who have a resume.
  resumeChecked = false;
  hasResume = true;

  isLoading = true;
  errorMessage: string | null = null;

  mode: 'jobs' | 'internships' = 'jobs';
  activeTab: Tab = 'recommended';
  readonly tabs: { key: Tab; label: string }[] = [
    { key: 'recommended', label: 'Recommended' },
    { key: 'saved', label: 'Saved' },
    { key: 'disliked', label: 'Not interested' },
  ];
  readonly pageSize = 6;
  currentPage = 1;

  private recommendedJobs: any[] = [];
  private savedJobs: any[] = [];
  private dislikedJobs: any[] = [];
  private appliedJobs: any[] = [];
  private allAssessments: any[] = [];

  matchScores: Record<number, number> = {};
  // 'applying' while the request is in flight, 'applied' once it succeeded.
  applyState: Record<number, 'applying' | 'applied'> = {};
  // job-cards selects the first job unless one is already selected. Home never keeps a selection: a click opens the job page.
  readonly noSelection = -1;

  showAlert = false;
  alertMessage = '';
  alertButtons: string[] = [];
  private alertKind: 'resume' | 'assessment' | 'info' = 'info';
  private appliedAssessmentId: number | null = null;

  toastMessage: string | null = null;
  private toastTimer: any;

  private destroy$ = new Subject<void>();

  constructor(
    private title: Title,
    private router: Router,
    private jobService: JobsService,
    private authService: AuthService,
    private profileService: ProfileService,
  ) {
    this.title.setTitle('Home - Flashyre');
  }

  ngOnInit(): void {
    const stored = JSON.parse(localStorage.getItem('userProfile') || '{}');
    this.firstName = stored.first_name || '';
    const hour = new Date().getHours();
    this.greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

    // The profile in localStorage can be older than the last resume upload, so the server is asked.
    this.profileService.getUserDetails().pipe(takeUntil(this.destroy$)).subscribe({
      next: p => this.setResume(!!p?.resume_url, p?.first_name),
      error: () => this.setResume(!!stored.resume_url),
    });
    this.loadJobs();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    clearTimeout(this.toastTimer);
  }

  private setResume(has: boolean, firstName?: string): void {
    this.hasResume = has;
    this.resumeChecked = true;
    if (firstName) this.firstName = firstName;
  }

  // ---------------------------------------------------------------- data

  private loadJobs(): void {
    const userId = localStorage.getItem('user_id');
    if (!userId) {
      this.errorMessage = 'User not found. Please log in again.';
      this.isLoading = false;
      return;
    }
    forkJoin({
      jobs: this.jobService.fetchJobs(),
      // Only the job list is essential; the rest fall back to empty so one failure does not blank the page.
      saved: this.jobService.fetchSavedJobs(userId).pipe(catchError(() => of([] as any[]))),
      applied: this.jobService.fetchAppliedJobDetails().pipe(catchError(() => of([] as any[]))),
      assessments: this.jobService.fetchAssessments().pipe(catchError(() => of([] as any[]))),
      disliked: this.authService.getDislikedJobs(userId).pipe(catchError(() => of({ disliked_jobs: [] as any[] }))),
    }).pipe(takeUntil(this.destroy$)).subscribe({
      next: r => {
        this.allAssessments = r.assessments;
        const dislikedIds = new Set<number>((r.disliked.disliked_jobs || []).map((d: any) => d?.job_id ?? d));
        const savedIds = new Set(r.saved.map(j => j.job_id));
        const appliedIds = new Set(r.applied.map(j => j.job_id));

        this.appliedJobs = r.applied;
        this.savedJobs = r.saved.filter(j => !dislikedIds.has(j.job_id));
        this.recommendedJobs = r.jobs.filter(j => !dislikedIds.has(j.job_id) && !savedIds.has(j.job_id) && !appliedIds.has(j.job_id));
        this.recommendedJobs.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
        this.loadDislikedJobs([...dislikedIds], new Map([...r.jobs, ...r.saved, ...r.applied].map(j => [j.job_id, j] as [number, any])));
        this.isLoading = false;
        this.fetchMatchScores([...this.recommendedJobs, ...this.savedJobs].map(j => j.job_id));
      },
      error: () => {
        this.errorMessage = 'Failed to load jobs. Please try again later.';
        this.isLoading = false;
      },
    });
  }

  // The server only lists disliked job ids, so the jobs come from the lists already loaded, or are fetched one by one.
  private loadDislikedJobs(ids: number[], known: Map<number, any>): void {
    const missing = ids.filter(id => !known.has(id));
    const fetched$ = missing.length
      ? forkJoin(missing.map(id => this.jobService.getJobById(id).pipe(catchError(() => of(null)))))
      : of([] as any[]);
    fetched$.pipe(takeUntil(this.destroy$)).subscribe(fetched => {
      const loaded = fetched.map((job, i) => job && { ...job, job_id: job.job_id ?? missing[i] }).filter(Boolean);
      this.dislikedJobs = [...ids.map(id => known.get(id)).filter(Boolean), ...loaded];
    });
  }

  // The match-score endpoint accepts at most 100 job ids per request. Without a resume it has nothing to score.
  private fetchMatchScores(jobIds: number[]): void {
    const chunks: number[][] = [];
    for (let i = 0; i < jobIds.length; i += 100) chunks.push(jobIds.slice(i, i + 100));
    if (!chunks.length) return;
    forkJoin(chunks.map(ids => this.authService.getMatchScores(ids))).pipe(takeUntil(this.destroy$)).subscribe({
      next: results => {
        results.forEach(scores => Object.assign(this.matchScores, scores));
        this.recommendedJobs.sort((a, b) => (this.matchScores[b.job_id] ?? 0) - (this.matchScores[a.job_id] ?? 0));
      },
      error: err => console.error('Failed to fetch match scores:', err),
    });
  }

  // ---------------------------------------------------------------- view state

  get activeApplications(): number {
    return this.appliedJobs.filter(j => j.application_status !== 'Rejected').length;
  }

  // Assessments the candidate is offered and has not started yet.
  get pendingAssessments(): number {
    return this.allAssessments.filter(a => a.attempts_remaining === a.attempts_allowed).length;
  }

  get savedCount(): number { return this.savedJobs.length; }

  // Without a resume there is nothing to score, so the cards show no match ring.
  private readonly noScores: Record<number, number> = {};
  get shownScores(): Record<number, number> { return this.hasResume ? this.matchScores : this.noScores; }

  countOf(tab: Tab): number {
    return tab === 'recommended' ? this.recommendedJobs.length : tab === 'saved' ? this.savedJobs.length : this.dislikedJobs.length;
  }

  private get tabJobs(): any[] {
    return this.activeTab === 'recommended' ? this.recommendedJobs : this.activeTab === 'saved' ? this.savedJobs : this.dislikedJobs;
  }

  get internships(): any[] {
    return this.recommendedJobs.filter(j => j.job_type === 'Internship');
  }

  get totalPages(): number { return Math.max(1, Math.ceil(this.tabJobs.length / this.pageSize)); }

  get pageNumbers(): number[] { return Array.from({ length: this.totalPages }, (_, i) => i + 1); }

  get pagedJobs(): any[] {
    const page = Math.min(this.currentPage, this.totalPages);
    return this.tabJobs.slice((page - 1) * this.pageSize, page * this.pageSize);
  }

  setMode(mode: 'jobs' | 'internships'): void { this.mode = mode; }

  selectTab(tab: Tab): void {
    this.activeTab = tab;
    this.currentPage = 1;
  }

  goToPage(page: number): void {
    this.currentPage = Math.min(Math.max(1, page), this.totalPages);
  }

  // ---------------------------------------------------------------- card helpers

  openJob(job: any): void {
    this.router.navigate(['/candidate-job-detail-view'], { queryParams: { jobId: job.job_id } });
  }

  private hasAssessment(job: any): boolean {
    return job.assessment != null && (job.attempts_remaining || 0) > 0;
  }

  // ---------------------------------------------------------------- actions

  applyToJob(job: any): void {
    if (this.applyState[job.job_id]) return;
    if (!this.hasResume) {
      this.prompt('resume', 'Upload your resume to apply for jobs. Without it, job matching scores will not work properly.', ['Later', 'Upload Resume']);
      return;
    }
    this.applyState[job.job_id] = 'applying';
    this.authService.applyForJob(job.job_id, this.matchScores[job.job_id]).pipe(takeUntil(this.destroy$)).subscribe({
      next: () => {
        this.applyState[job.job_id] = 'applied';
        this.jobService.removeJobFromCache(job.job_id);
        this.appliedJobs = [{ ...job, application_status: 'Applied' }, ...this.appliedJobs];
        this.showToast(`Application sent to ${job.company_name}`);
        if (this.hasAssessment(job)) {
          this.appliedAssessmentId = job.assessment;
          this.prompt('assessment', 'You have successfully applied! Take the assessment now to complete your application.', ['Later', 'Assessment Now']);
        }
      },
      error: error => {
        delete this.applyState[job.job_id];
        // The server refuses an application without a resume, even when this page thought there was one.
        if (/resume/i.test(error.message)) {
          this.hasResume = false;
          this.prompt('resume', error.message, ['Later', 'Upload Resume']);
        } else {
          this.prompt('info', error.message || 'Failed to apply for this job', ['Close']);
        }
      },
    });
  }

  toggleSave(job: any): void {
    const userId = localStorage.getItem('user_id');
    if (!userId) return;
    const saved = this.savedJobs.some(j => j.job_id === job.job_id);
    const request$ = saved
      ? this.authService.removeSavedJob(userId, String(job.job_id))
      : this.authService.saveJob(userId, String(job.job_id));
    request$.pipe(takeUntil(this.destroy$)).subscribe({
      next: () => {
        this.jobService.notifyJobInteraction(String(job.job_id), 'save', !saved);
        this.moveJob(job, saved ? 'recommended' : 'saved');
        this.showToast(saved ? 'Removed from saved' : 'Job saved to your list');
      },
      error: error => this.prompt('info', 'Failed to update this job: ' + (error.error?.detail || error.message), ['Close']),
    });
  }

  toggleDislike(job: any): void {
    const userId = localStorage.getItem('user_id');
    if (!userId) return;
    const disliked = this.dislikedJobs.some(j => j.job_id === job.job_id);
    const request$ = disliked
      ? this.authService.removeDislikedJob(userId, String(job.job_id))
      : this.authService.dislikeJob(userId, String(job.job_id));
    request$.pipe(takeUntil(this.destroy$)).subscribe({
      next: () => {
        this.jobService.notifyJobInteraction(String(job.job_id), 'dislike', !disliked);
        this.moveJob(job, disliked ? 'recommended' : 'disliked');
        this.showToast(disliked ? 'Moved back to recommended' : "We'll show fewer jobs like this");
      },
      error: error => this.prompt('info', 'Failed to update this job: ' + (error.error?.detail || error.message), ['Close']),
    });
  }

  private moveJob(job: any, to: Tab): void {
    const without = (list: any[]) => list.filter(j => j.job_id !== job.job_id);
    this.recommendedJobs = without(this.recommendedJobs);
    this.savedJobs = without(this.savedJobs);
    this.dislikedJobs = without(this.dislikedJobs);
    if (to === 'recommended') this.recommendedJobs = [job, ...this.recommendedJobs];
    else if (to === 'saved') this.savedJobs = [job, ...this.savedJobs];
    else this.dislikedJobs = [job, ...this.dislikedJobs];
    this.currentPage = Math.min(this.currentPage, this.totalPages);
  }

  // ---------------------------------------------------------------- alerts

  goToResumeUpload(): void {
    this.router.navigate(['/profile-overview-page']);
  }

  navigateToAssessment(assessmentId: number): void {
    const assessment = this.allAssessments.find(a => a.assessment_id === assessmentId);
    if (!assessment) {
      this.prompt('info', 'Could not start the assessment. Please try again later.', ['Close']);
      return;
    }
    this.router.navigate(['/flashyre-assessment-rules-card'], { queryParams: { data: JSON.stringify(assessment) } });
  }

  handleAlertAction(button: string): void {
    this.showAlert = false;
    const action = button.toLowerCase();
    if (this.alertKind === 'resume' && action === 'upload resume') this.goToResumeUpload();
    if (this.alertKind === 'assessment' && action === 'assessment now' && this.appliedAssessmentId) {
      this.navigateToAssessment(this.appliedAssessmentId);
    }
  }

  private prompt(kind: 'resume' | 'assessment' | 'info', message: string, buttons: string[]): void {
    this.alertKind = kind;
    this.alertMessage = message;
    this.alertButtons = buttons;
    this.showAlert = true;
  }

  private showToast(message: string): void {
    this.toastMessage = message;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => (this.toastMessage = null), 2800);
  }
}
