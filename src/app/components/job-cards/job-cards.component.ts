// src/app/components/job-cards/job-cards.component.ts

import { Component, OnInit, Output, EventEmitter, Input, OnChanges, SimpleChanges } from '@angular/core';
import { NgClass } from '@angular/common';
import { MatchRingComponent } from '../match-ring/match-ring.component';
import { AuthService } from 'src/app/services/candidate.service';
import { experienceText, jobLocations, jobSkills, postedText, salaryText } from 'src/app/utils/job-display';

interface SkillBreakdown { matched: string[]; missing: string[]; }

@Component({
    selector: 'job-cards',
    templateUrl: './job-cards.component.html',
    styleUrls: ['./job-cards.component.css'],
    standalone: true,
    imports: [NgClass, MatchRingComponent],
})
export class JobCardsComponent implements OnInit, OnChanges {
  // --- INPUTS ---

  /**
   * The array of job objects to be displayed, provided by the parent component.
   */
  @Input() jobsToDisplay: any[] = [];

  /**
   * The ID of the currently selected job, used to apply a visual highlight.
   */
  @Input() selectedJobId: number | null = null;

  /**
   * Flag to show a loading indicator, controlled by the parent.
   */
  @Input() isLoading: boolean = true;

  /**
   * An error message to display, controlled by the parent.
   */
  @Input() errorMessage: string | null = null;

  /**
   * Flag indicating if filters resulted in no matches, controlled by the parent.
   */
  @Input() noMatchesFound: boolean = false;

  /** Match percentage per job id, loaded by the parent. */
  @Input() matchScores: Record<number, number> = {};

  /** Save, dislike and apply only make sense on the recommended tab. */
  @Input() activeTab: 'recommended' | 'saved' | 'disliked' | 'applied' = 'recommended';

  /** Apply progress per job id, set by the parent. */
  @Input() applyState: Record<number, 'applying' | 'applied'> = {};

  @Input() rootClassName: string = '';

  // --- OUTPUTS ---

  /**
   * Emits the full job object when a user clicks on a job card.
   */
  @Output() jobSelected = new EventEmitter<any>();
  @Output() applyRequested = new EventEmitter<any>();
  @Output() saveRequested = new EventEmitter<any>();
  @Output() dislikeRequested = new EventEmitter<any>();
  @Output() unsaveRequested = new EventEmitter<any>();
  @Output() undislikeRequested = new EventEmitter<any>();

  readonly salaryText = salaryText;
  readonly experienceText = experienceText;
  readonly jobSkills = jobSkills;
  readonly jobLocations = jobLocations;
  readonly postedText = postedText;

  // "Why this matches you": skill breakdown is loaded the first time a card's panel is opened.
  whyOpen = new Set<number>();
  breakdowns = new Map<number, SkillBreakdown | 'error'>();
  private plainDescriptions = new Map<number, string>();

  constructor(private authService: AuthService) {}

  ngOnInit(): void {
    // On initial load, check if a default selection should be made.
    this.selectInitialJob();
  }

  ngOnChanges(changes: SimpleChanges): void {
    // When the list of jobs is updated by the parent...
    if (changes['jobsToDisplay'] && !changes['jobsToDisplay'].firstChange) {
      // ...check if the currently highlighted job still exists in the new list.
      const currentSelectionIsValid = this.jobsToDisplay.some(
        (job) => job.job_id === this.selectedJobId
      );

      // If the selected job is no longer in the list (e.g., due to filtering),
      // select the new first job as a sensible default.
      if (!currentSelectionIsValid) {
        this.selectInitialJob();
      }
    }
  }

  /**
   * Selects the first job in the list if no job is already selected.
   * This ensures the details view is never empty when jobs are available.
   */
  private selectInitialJob(): void {
    if (!this.isLoading && !this.errorMessage && this.jobsToDisplay.length > 0) {
      // If no job is currently selected, emit the first one to the parent.
      if (!this.selectedJobId) {
        this.jobSelected.emit(this.jobsToDisplay[0]);
      }
    }
  }

  /**
   * Handles the click event on a job card.
   * Emits the selected job object to the parent component, which will then
   * update the application state.
   * @param job The full job object that was clicked.
   */
  public selectJob(job: any): void {
    if (job && job.job_id) {
      this.jobSelected.emit(job);
    }
  }

  /** Runs a button action without also selecting the card. */
  act(event: Event, output: EventEmitter<any>, job: any): void {
    event.stopPropagation();
    output.emit(job);
  }

  plainDescription(job: any): string {
    if (!this.plainDescriptions.has(job.job_id)) {
      const spaced = (job.description || '').replace(/<br\s*\/?>|<\/(p|li|div)>/gi, ' ');
      const text = new DOMParser().parseFromString(spaced, 'text/html').body.textContent || '';
      this.plainDescriptions.set(job.job_id, text.trim());
    }
    return this.plainDescriptions.get(job.job_id)!;
  }

  toggleWhy(event: Event, job: any): void {
    event.stopPropagation();
    if (this.whyOpen.delete(job.job_id)) return;
    this.whyOpen.add(job.job_id);
    if (this.breakdowns.has(job.job_id)) return;
    this.authService.getMatchBreakdown(String(job.job_id)).subscribe({
      next: b => this.breakdowns.set(job.job_id, { matched: b.matched_skills || [], missing: b.missing_skills || [] }),
      error: () => this.breakdowns.set(job.job_id, 'error'),
    });
  }

  breakdownOf(job: any): SkillBreakdown | 'error' | undefined {
    return this.breakdowns.get(job.job_id);
  }
}
