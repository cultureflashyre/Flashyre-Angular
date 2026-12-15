import { Component, Input, OnChanges, SimpleChanges, OnInit, OnDestroy, Output, EventEmitter, ChangeDetectorRef } from '@angular/core';
import { JobsService } from '../../services/job.service';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '../../services/candidate.service';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { AlertMessageComponent } from '../alert-message/alert-message.component';
import { NgClass, DecimalPipe, DatePipe, TitleCasePipe } from '@angular/common';
import { MatchRingComponent } from '../match-ring/match-ring.component';
import { experienceText, jobLocations, jobSkills, salaryText } from 'src/app/utils/job-display';

@Component({
    selector: 'candidate-job-details',
    templateUrl: './candidate-job-details.component.html',
    styleUrls: ['./candidate-job-details.component.css'],
    standalone: true,
    imports: [
        AlertMessageComponent,
        NgClass,
        DecimalPipe,
        DatePipe,
        TitleCasePipe, // Ensure TitleCasePipe is imported for the template
        MatchRingComponent,
    ],
})
export class CandidateJobDetailsComponent implements OnInit, OnChanges, OnDestroy {
  @Input() rootClassName: string = 'candidate-default-root';
  @Input() job: any | null = null;
  @Input() activeTab: 'recommended' | 'saved' | 'applied' = 'recommended';
  @Input() allAssessments: any[] = [];
  @Output() applicationRevoked = new EventEmitter<number>();
  @Output() jobAppliedSuccess = new EventEmitter<any>(); // Emits the full job object
  @Output() jobSaved = new EventEmitter<any>();
  @Output() jobUnsaved = new EventEmitter<any>();
  @Output() jobDisliked = new EventEmitter<any>();
  @Output() jobUndisliked = new EventEmitter<any>();

  safeJobDescription = '';

  readonly salaryText = salaryText;
  readonly experienceText = experienceText;
  readonly jobSkills = jobSkills;
  readonly jobLocations = jobLocations;

  // job: any = {
  //   job_id: null,
  //   company_name: '',
  //   logo: '',
  //   title: '',
  //   location: '',
  //   job_type: '',
  //   created_at: '',
  //   description: '',
  //   requirements: '',
  //   salary: null,
  //   url: null,
  //   source: '',
  //   tag: '',
  //   contract_time: '',
  //   contract_type: '',
  //   external_id: '',
  //   last_updated: '',
  //   assessment: null,
  //   attempts_remaining: null,
  //   matching_score: 0 // Initialize for template safety
  // };
  loading: boolean = false;
  errorMessage: string | null = null;
  /** Match percentage, loaded once by the page for all jobs. */
  @Input() matchingScore: number | null = null;
  /** True when the selected job was just applied to from a card. */
  @Input() alreadyApplied = false;
  isProcessing: boolean = false;
  isApplied: boolean = false;
  successMessage: string | null = null;
  private destroy$ = new Subject<void>();

  private attemptsFromNavigation: number | null = null;

  isProcessingDislike: boolean = false;
  isProcessingSave: boolean = false;

  isDisliked: boolean = false;
  isSaved: boolean = false;
  private dislikedCacheName = 'disliked-jobs-cache-v1';

  showAlert = false;
  alertMessage = '';
  alertButtons: string[] = [];

  constructor(
    private jobService: JobsService,
    private router: Router,
    private route: ActivatedRoute,
    private authService: AuthService,
    private cdr: ChangeDetectorRef
  ) {}

  get dateLabel(): string {
    switch (this.activeTab) {
      case 'applied':
        return 'Applied';
      case 'saved':
        return 'Saved';
      default:
        return 'Posted';
    }
  }

  // --- MODIFICATION START ---
  /**
   * meaningful CSS class based on the application status.
   */
  getStatusClass(status: string): string {
    if (!status) return 'status-default';
    
    const s = status.toLowerCase();

    // 1. Initial State
    if (s === 'applied') {
      return 'status-applied';
    }
    
    // 2. Success States
    if (s === 'selected' || s === 'hired' || s === 'offer') {
      return 'status-success';
    }

    // 3. Failure States
    if (s === 'rejected' || s === 'declined') {
      return 'status-rejected';
    }

    // 4. Active Interview Process (Screening, Technical, HR, etc.)
    // Any status that isn't applied, success, or rejected falls here.
    return 'status-process';
  }
  // --- MODIFICATION END ---

  /**
   * Returns the correct date value from the job object based on the active tab.
   * Assumes job object has 'applied_at' for applied jobs and 'saved_at' for saved jobs.
   */
  get displayDate(): string | null { // The return type now allows null
    switch (this.activeTab) {
      case 'applied':
        // This data now comes directly from the backend API
        return this.job.applied_at;
      case 'saved':
        // Per requirements, do not show any date for saved jobs
        return 'Saved';
      default:
        // For the "recommended" tab, show the original posted date
        return this.job.created_at;
    }
  }

  openAlert(message: string, buttons: string[]) {
    this.alertMessage = message;
    this.alertButtons = buttons;
    this.showAlert = true;
  }

  onAlertButtonClicked(action: string) {
    this.showAlert = false;
    switch(action.toLowerCase()) {
      case 'dislike':
      case 'remove dislike':
        this.onDislikeConfirmed();
        break;
      
      // Add this new case to handle the revoke button click
      case 'revoke':
        this.confirmRevocation();
        break;

      case 'cancel':
      case 'close':
        // Do nothing
        break;
    }
  }

  private onDislikeConfirmed(): void {
    const userId = localStorage.getItem('user_id');
    const jobIdStr = this.job?.job_id?.toString();
    if (!userId || !jobIdStr || this.isProcessingDislike) return;

    this.isProcessingDislike = true; 

    const action = this.isDisliked
      ? this.authService.removeDislikedJob(userId, jobIdStr)
      : this.authService.dislikeJob(userId, jobIdStr);

    action.subscribe({
      next: () => {
        const wasDisliked = this.isDisliked; 
        this.isDisliked = !wasDisliked; 

        wasDisliked ? this.jobUndisliked.emit(this.job) : this.jobDisliked.emit(this.job);
        
        this.updateDislikedJobsCache(userId, jobIdStr, this.isDisliked ? 'add' : 'remove');
        this.jobService.notifyJobInteraction(jobIdStr, 'dislike', this.isDisliked);

        this.isProcessingDislike = false; 
        this.cdr.detectChanges();
      },
      error: (error) => {
        this.openAlert('Failed to update dislike status: ' + (error.error?.detail || error.message), ['Close']);
        this.isProcessingDislike = false; 
        this.cdr.detectChanges();
      },
    });
  }

  ngOnInit() {
    this.route.queryParams.pipe(takeUntil(this.destroy$)).subscribe(params => {
      this.attemptsFromNavigation = params['attempts'] !== undefined ? +params['attempts'] : null;
    });

    this.jobService.jobInteraction$.pipe(takeUntil(this.destroy$)).subscribe(interaction => {
      if (this.job && this.job.job_id && interaction.jobId === this.job.job_id.toString()) {
        if (interaction.type === 'dislike') {
          this.isDisliked = interaction.state;
        } else if (interaction.type === 'save') {
          this.isSaved = interaction.state;
        }
        this.cdr.detectChanges();
      }
    });
  }

  navigateToAssessment(assessmentId: number): void {
    // 1. Find the full assessment object from the list passed by the parent.
    const selectedAssessment = this.allAssessments.find(a => a.assessment_id === assessmentId);

    // 2. Check if the assessment was found.
    if (!selectedAssessment) {
      console.error("Assessment details not found for id:", assessmentId, "Please ensure the assessment list is loaded.");
      // Optionally, show an alert to the user.
      alert("Could not start the assessment. Please try again later.");
      return;
    }

    // 3. Serialize the full object into a JSON string.
    const assessmentDataString = JSON.stringify(selectedAssessment);

    // 4. Navigate to the correct page with the correct query parameter ('data').
    this.router.navigate(['/flashyre-assessment-rules-card'], { 
      queryParams: { data: assessmentDataString } 
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['job']) {
      const newJob = changes['job'].currentValue;
      if (newJob) {
        this.loading = true; // Briefly show loading
        this.errorMessage = null;
        this.successMessage = null;
        this.isApplied = this.alreadyApplied;

        // Directly use the passed job object

        let description = newJob.description || '';

        // FIX: Convert newlines (\n) and escaped newlines (\\n) to <br> tags.
        // This ensures the formatting is displayed correctly in the HTML view.
        description = description.replace(/\\n/g, '<br>').replace(/\n/g, '<br>');

        // Plain string: Angular sanitizes it when bound to [innerHTML].
        this.safeJobDescription = description;
        
        this.loading = false; // Turn off loading
      } else {
        this.resetJob();
      }
    }
  }

  // private fetchJobDetails(jobId: number): void {
  //   this.loading = true;
  //   this.errorMessage = null;
  //   this.successMessage = null;
  //   this.isApplied = false;

  //   this.jobService.getJobById(jobId).subscribe({
  //     next: (data) => {
  //       this.job = {
  //         ...this.job, // Retain default structure
  //         ...data,
  //         attempts_remaining: (data.attempts_remaining !== null && data.attempts_remaining !== undefined) 
  //           ? data.attempts_remaining 
  //           : this.attemptsFromNavigation,
  //         matching_score: 0 // Keep as 0, as public matchingScore holds the true value
  //       };
  //       this.loading = false;
        
  //       if (this.activeTab !== 'applied') {
  //         this.fetchInteractionStatus();
  //       } else {
  //         this.isDisliked = false;
  //         this.isSaved = false;
  //       }
  //       this.cdr.detectChanges();
  //     },
  //     error: (err) => {
  //       this.resetJob();
  //       this.errorMessage = `Job with ID ${jobId} not found. Please select another job.`;
  //       this.loading = false;
  //       this.cdr.detectChanges();
  //     }
  //   });
  // }

  onDislike(event: MouseEvent): void {
    event.stopPropagation();
    if (this.isProcessingDislike || this.isProcessingSave) {
        return;
    }
    if (this.isSaved) {
      this.openAlert('You cannot dislike a job that is saved. Please unsave it first.', ['Close']);
      return;
    }

    if (this.isDisliked) {
        this.openAlert('Are you sure you want to remove the dislike for this job?', ['Cancel', 'Remove Dislike']);
    } else {
        this.openAlert('Are you sure you want to dislike this job?', ['Cancel', 'Dislike']);
    }
  }


  onSave(event: MouseEvent): void {
    event.stopPropagation();
    if (this.isProcessingSave || this.isProcessingDislike) {
        return;
    }
    if (this.isDisliked) {
      alert('You cannot save a job that is disliked. Please remove the dislike first.');
      return;
    }
    const userId = localStorage.getItem('user_id');
    const jobIdStr = this.job?.job_id?.toString();
    if (!userId || !jobIdStr) return;

    this.isProcessingSave = true; 

    const action = this.isSaved
      ? this.authService.removeSavedJob(userId, jobIdStr)
      : this.authService.saveJob(userId, jobIdStr);

    action.subscribe({
      next: () => {
        const wasSaved = this.isSaved; 
        this.isSaved = !wasSaved; 

        wasSaved ? this.jobUnsaved.emit(this.job) : this.jobSaved.emit(this.job); 
        this.jobService.notifyJobInteraction(jobIdStr, 'save', this.isSaved);
        
        this.isProcessingSave = false; 
        this.cdr.detectChanges();
      },
      error: (error) => {
        console.error('Failed to update save status: ' + (error.error?.detail || error.message)); 
        this.isProcessingSave = false; 
        this.cdr.detectChanges();
      }
    });
  }

  private async getDislikedJobsFromCache(userId: string): Promise<string[] | null> {
    try {
      const cache = await caches.open(this.dislikedCacheName);
      const response = await cache.match(userId);
      return response ? await response.json() : null;
    } catch (error) {
      console.error('Error getting disliked jobs from cache:', error);
      return null;
    }
  }

  private async cacheDislikedJobs(userId: string, dislikedJobs: string[]): Promise<void> {
    try {
      const cache = await caches.open(this.dislikedCacheName);
      await cache.put(userId, new Response(JSON.stringify(dislikedJobs)));
    } catch (error) {
      console.error('Error caching disliked jobs:', error);
    }
  }

  private async updateDislikedJobsCache(userId: string, jobId: string, action: 'add' | 'remove'): Promise<void> {
    const cachedJobs = await this.getDislikedJobsFromCache(userId) || [];
    const index = cachedJobs.indexOf(jobId);

    if (action === 'add' && index === -1) {
      cachedJobs.push(jobId);
    } else if (action === 'remove' && index > -1) {
      cachedJobs.splice(index, 1);
    }
    await this.cacheDislikedJobs(userId, cachedJobs);
  }

  // private resetJob(): void {
  //    this.job = {
  //      job_id: null, company_name: '', logo: '', title: '', location: '',
  //      job_type: '', created_at: '', description: '', requirements: '', salary: null,
  //      url: null, source: '', tag: '', contract_time: '', contract_type: '',
  //      external_id: '', last_updated: '', assessment: null, attempts_remaining: null,
  //      matching_score: 0
  //    };
  //   this.matchingScore = null;
  //   this.progress = 0;
  //   this.errorMessage = null;
  //   this.isApplied = false;
  //   this.isDisliked = false;
  //   this.isSaved = false;
  //   this.loading = false;
  //   this.setProgressBarState();
  //   this.cdr.detectChanges();
  // }

  private resetJob(): void {
  this.job = null; // Clear the input job
  this.matchingScore = null;
  this.errorMessage = null;
  this.isApplied = false;
  this.isDisliked = false;
  this.isSaved = false;
  this.loading = false;
  this.cdr.detectChanges();
}

  applyForJob(): void {
    if (this.isApplied || !this.job?.job_id) return;
    this.isProcessing = true;
    this.authService.applyForJob(this.job.job_id,this.job.matching_score)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
       next: () => {
          this.isApplied = true;
          this.isProcessing = false;
          //is.openAlert('You have successfully applied for this job!', ['Close']);
          this.jobService.removeJobFromCache(this.job.job_id); 
          this.jobAppliedSuccess.emit(this.job); 
        },
        error: (error) => {
          this.isProcessing = false;
          this.openAlert(error.message || 'Failed to apply for this job', ['Close']);
        }
      });
  }

 revokeApplication(): void {
    if (!this.job?.job_id) {
      return;
    }
    // This now opens your custom alert instead of window.confirm
    this.openAlert('Are you sure you want to revoke this application?', ['Cancel', 'Revoke']);
  }

  private confirmRevocation(): void {
    if (!this.job?.job_id) return;

    this.isProcessing = true;
    this.authService.revokeApplication(this.job.job_id)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: () => {
          this.isProcessing = false;
          this.jobService.clearCache();
          this.applicationRevoked.emit(this.job.job_id);
          this.resetJob();
        },
        error: (err) => {
          this.isProcessing = false;
          // Replaced browser alert() with your custom component
          this.openAlert(err.error?.error || 'Failed to revoke application', ['Close']);
        }
      });
  }


  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }
}
