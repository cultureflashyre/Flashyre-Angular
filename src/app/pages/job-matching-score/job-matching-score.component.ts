import { Component, OnInit, HostListener } from '@angular/core';
import { CommonModule } from '@angular/common';
import { DialogFocusDirective } from './dialog-focus.directive';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { Subscription } from 'rxjs';
import { CandidateDetails, JobMatchingScoreService, ScoredCandidate, TopMatchesResponse } from '../../services/job-matching-score.service';
import { AdbRequirementService } from '../../services/adb-requirement.service';
import { RecruiterSidebarComponent } from '../../components/recruiter-sidebar/recruiter-sidebar.component';
import { missingFieldLabel } from '../../components/person-badges/person-badges.component';
import { RecruiterWorkflowCandidateService } from '../../services/recruiter-workflow-candidate.service';

@Component({
  standalone: true,
  selector: 'app-job-matching-score',
  templateUrl: './job-matching-score.component.html',
  styleUrls: ['./job-matching-score.component.css'],
  imports: [CommonModule, FormsModule, RecruiterSidebarComponent, RouterModule, DialogFocusDirective]
})
export class JobMatchingScoreComponent implements OnInit {
  availableJobs: any[] = [];
  selectedJobId: number | null = null;
  selectedJobTitle: string = '';
  selectedClientName: string = '';

  allCandidatesScores: any[] = []; // Loaded so far, latest added first
  candidatesScores: any[] = []; // The same, in the chosen order
  totalCandidates = 0; // All who match, loaded or not
  totalCapped = false; // a search for a common word stops counting at totalCandidates
  hasMore = false;
  needsInfoCount = 0; // People in Needs info, who are not scored
  activeSearch = ''; // The search the loaded list answers
  isPaging = false;
  pageError = '';
  currentPage = 1; // All candidates and Needs info show one page at a time
  private listRequest?: Subscription;
  private topRequest?: Subscription;

  // Best 100
  view: 'top' | 'all' | 'needs' = 'all';
  topAvailable = true;
  pendingCount = 0;
  shownCount = 30; // rows of the best 100 on screen
  isServerBusy = false;
  private readonly rankingKeptMs = 30 * 60 * 1000;
  private searchedFromTop = false;
  private busyTimer?: ReturnType<typeof setTimeout>;
  private readonly busyTries = 60; // about 1 s apart: about a minute
  needsSkills = false; // The job lists no skill, so nothing is scored
  generatingIds = new Set<number>(); // Rows whose score is being made
  generateErrors: Record<number, string> = {};

  isLoading = false;
  isInitialLoading = true;
  errorMessage: string = '';
  jobsError = '';
  aiUnavailable = false; // scored by skill names because the AI did not answer

  readonly pageSize = 30;

  // Sorting
  sortOrder: 'latest' | 'desc' | 'asc' = 'latest';

  // Multi-pipeline Popover
  activePipelinePopoverCandidateId: number | null = null;

  // Search & Input Validation
  searchQuery = '';
  searchTimeout: any;
  searchValidationError = '';

  // Stats
  strongMatchCount = 0;
  moderateCount = 0;
  avgScore = 0;

  // Modal
  selectedCandidateDetails: any = null; // Used for Score Breakdown Modal
  
  // Profile Details Modal
  showProfileModal = false;
  selectedProfileDetails: any = null;
  profileDetails: CandidateDetails | null = null; // contact, pay and resume of the open profile
  detailsError = '';
  resumeError = '';
  private detailsRequest?: Subscription;

  // Rating History Modal
  showRatingHistoryModal = false;
  selectedCandidateForRating: any = null;
  ratingHistory: any[] = [];
  isLoadingRatings = false;
  ratingsError = '';
  private ratingsRequest?: Subscription;

  @HostListener('document:keydown.escape', ['$event'])
  handleEscapeKey(event?: KeyboardEvent) {
    if (this.activePipelinePopoverCandidateId) {
      this.closePipelinePopover();
    }
    if (this.selectedCandidateDetails) {
      this.closeDetailsModal();
    }
    if (this.showProfileModal) {
      this.closeProfileModal();
    }
    if (this.showRatingHistoryModal) {
      this.closeRatingHistoryModal();
    }
  }

  @HostListener('document:click')
  handleDocumentClick() {
    this.closePipelinePopover();
  }

  // --- Input & Form Validations ---

  validateEmail(email: string): boolean {
    if (!email) return false;
    const re = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    return re.test(email.trim());
  }

  validatePhone(phone: string): boolean {
    if (!phone) return false;
    const digits = phone.replace(/\D/g, '');
    return digits.length >= 7 && digits.length <= 15;
  }

  validateSearchInput(value: string): boolean {
    const trimmed = (value || '').trim();
    if (!trimmed) {
      this.searchValidationError = '';
      return true;
    }
    if (trimmed.includes('@')) {
      if (!this.validateEmail(trimmed)) {
        this.searchValidationError = 'Please enter a valid email address format.';
        return false;
      }
    } else if (/^[\d+\-\s()]+$/.test(trimmed) && trimmed.length > 3) {
      if (!this.validatePhone(trimmed)) {
        this.searchValidationError = 'Please enter a valid phone number (7-15 digits).';
        return false;
      }
    }
    this.searchValidationError = '';
    return true;
  }


  constructor(
    private jobScoreService: JobMatchingScoreService,
    private adbRequirementService: AdbRequirementService,
    private candidateService: RecruiterWorkflowCandidateService
  ) {}

  ngOnInit() {
    this.fetchJobs();
  }

  // An error reply is a string, or an object holding the message
  private errorText(err: any, fallback: string): string {
    const error = err?.error?.error;
    return err?.error?.detail || (typeof error === 'string' ? error : error?.message) || fallback;
  }

  fetchJobs() {
    this.jobsError = '';
    this.adbRequirementService.getActiveRequirementsList().subscribe({
      next: (res: any) => {
        // The endpoint returns a direct list now, not paginated
        this.availableJobs = Array.isArray(res) ? res : [];
        this.isInitialLoading = false;
        this.reopenLastJob();
      },
      error: (err) => {
        console.error('Error loading jobs:', err);
        this.jobsError = 'Could not load your job requirements.';
        this.isInitialLoading = false;
      }
    });
  }

  // Coming back to the page shows the job that was open (its ranking is still kept too)
  private reopenLastJob() {
    if (this.selectedJobId) return;
    try {
      const last = JSON.parse(sessionStorage.getItem('jobMatching.job') || 'null');
      if (last?.user !== localStorage.getItem('user_id')) return;
      if (!this.availableJobs.some(job => job.id === last.job)) return;
      this.selectedJobId = last.job;
      this.onJobSelect();
    } catch {
      // nothing usable kept: the Recruiter picks a job
    }
  }

  onJobSelect() {
    if (!this.selectedJobId) return;
    try {
      const last = { user: localStorage.getItem('user_id'), job: this.selectedJobId };
      sessionStorage.setItem('jobMatching.job', JSON.stringify(last));
    } catch {
      // storage full or blocked
    }
    
    const job = this.availableJobs.find(j => j.id === this.selectedJobId);
    if (job) {
      this.selectedJobTitle = job.job_role;
      this.selectedClientName = job.client_name;
    }

    clearTimeout(this.searchTimeout);
    this.searchQuery = '';
    this.activeSearch = '';
    this.searchedFromTop = false;
    this.loadTop();
  }

  // Page 1 for the chosen job. A search refreshes the list in place, so the box keeps its focus.
  loadScores(searching = false) {
    if (!this.selectedJobId) return;
    this.startLoad(!searching);
    if (this.view === 'top') {
      this.sortOrder = 'latest';
      this.view = 'all';
    }
    const search = this.searchQuery.trim();

    this.listRequest = this.jobScoreService.getMatchingScores(this.selectedJobId, 1, search, ...this.needsOnly()).subscribe({
      next: (res: any) => {
        const data = res.results || res;
        this.allCandidatesScores = this.cleanRows(Array.isArray(data) ? data : (data.candidates || []));
        this.totalCandidates = data.total_candidates ?? this.allCandidatesScores.length;
        this.totalCapped = !!data.total_capped;
        this.hasMore = !!data.has_more;
        this.needsInfoCount = data.needs_info_count || 0;
        this.needsSkills = !!data.needs_skills;
        this.aiUnavailable = !!data.ai_unavailable;
        this.activeSearch = search;
        this.currentPage = 1;
        this.computeStats();
        this.applyFilters();
        this.isLoading = false;
      },
      error: (err) => {
        console.error('Error loading scores:', err);
        this.errorMessage = this.errorText(err, 'Unable to compute matching scores. Please try again.');
        this.clearList();
      }
    });
  }

  private startLoad(showLoading: boolean) {
    this.listRequest?.unsubscribe(); // a late answer must not overwrite this one
    this.topRequest?.unsubscribe();
    clearTimeout(this.busyTimer);
    this.isServerBusy = false;
    this.isLoading = showLoading;
    this.isPaging = false;
    this.errorMessage = '';
    this.pageError = '';
    this.generateErrors = {};
    this.generatingIds.clear();
  }

  private clearList() {
    this.allCandidatesScores = [];
    this.candidatesScores = [];
    this.totalCandidates = 0;
    this.totalCapped = false;
    this.hasMore = false;
    this.needsInfoCount = 0;
    this.pendingCount = 0;
    this.aiUnavailable = false;
    this.isLoading = false;
  }

  // The best matches among all candidates. "fresh" ranks again instead of showing the last ranking.
  loadTop(fresh = false, tries = 1) {
    const jobId = this.selectedJobId;
    if (!jobId) return;
    this.startLoad(true);
    this.view = 'top';
    this.topAvailable = true;
    this.sortOrder = 'desc';
    this.searchedFromTop = false;
    this.activeSearch = '';
    clearTimeout(this.searchTimeout);
    this.searchQuery = '';

    const kept = this.keptRanking(jobId);
    if (kept && !fresh) {
      this.showRanking(kept);
      return;
    }
    this.topRequest = this.jobScoreService.getTopMatches(jobId).subscribe({
      next: (res) => {
        if (!res.available) {
          this.topAvailable = false;
          this.loadScores();
          return;
        }
        if (!res.ai_unavailable) this.keepRanking(jobId, res); // so that it is ranked again
        this.showRanking(res);
      },
      error: (err) => {
        if (err?.status === 429 && tries < this.busyTries) {
          this.isServerBusy = true;
          // at a slightly random moment, or all who were turned away come back together
          this.busyTimer = setTimeout(() => this.loadTop(true, tries + 1), 800 + Math.random() * 400);
          return;
        }
        console.error('Error ranking candidates:', err);
        this.errorMessage = err?.status === 429
          ? 'The server is busy. Please try again in a minute.'
          : this.errorText(err, 'Unable to compute matching scores. Please try again.');
        this.clearList();
      }
    });
  }

  // The last ranking of a job stays in this tab, so a reload does not rank again. It holds no
  // contact or pay details, belongs to one user and is dropped at sign-out with the session store.
  private rankingKey(jobId: number): string {
    return `jobMatching.best.${jobId}`;
  }

  private keptRanking(jobId: number): TopMatchesResponse | null {
    try {
      const kept = JSON.parse(sessionStorage.getItem(this.rankingKey(jobId)) || 'null');
      const mine = kept && kept.user === localStorage.getItem('user_id');
      return mine && Date.now() - kept.at < this.rankingKeptMs ? kept.res : null;
    } catch {
      return null;
    }
  }

  private keepRanking(jobId: number, res: TopMatchesResponse) {
    const kept = { user: localStorage.getItem('user_id'), at: Date.now(), res };
    try {
      sessionStorage.setItem(this.rankingKey(jobId), JSON.stringify(kept));
    } catch {
      // storage full or blocked: the next visit ranks again
    }
  }

  private showRanking(res: TopMatchesResponse) {
    this.allCandidatesScores = this.cleanRows([...(res.candidates || [])]);
    this.totalCandidates = res.total_candidates;
    this.totalCapped = false;
    this.needsInfoCount = res.needs_info_count || 0;
    this.pendingCount = res.pending_count || 0;
    this.needsSkills = !!res.needs_skills;
    this.aiUnavailable = !!res.ai_unavailable;
    this.hasMore = false;
    this.shownCount = this.pageSize;
    this.computeStats();
    this.applyFilters();
    this.isLoading = false;
  }

  showAll() {
    this.showLatest('all');
  }

  showNeedsInfo() {
    this.showLatest('needs');
  }

  private showLatest(view: 'all' | 'needs') {
    if (this.view === 'top') this.sortOrder = 'latest';
    this.view = view;
    this.searchQuery = '';
    this.searchedFromTop = false;
    this.loadScores();
  }

  get visibleCandidates(): any[] {
    return this.view === 'top' ? this.candidatesScores.slice(0, this.shownCount) : this.candidatesScores;
  }

  get totalLabel(): string {
    return this.totalCapped ? `${this.totalCandidates.toLocaleString('en-US')}+` : `${this.totalCandidates}`;
  }

  get canShowMore(): boolean {
    return this.view === 'top' && this.shownCount < this.candidatesScores.length;
  }

  // The next rows of the best 100, which are all here already
  loadMore() {
    this.shownCount += this.pageSize;
  }

  get hasPages(): boolean {
    return this.view !== 'top' && (this.currentPage > 1 || this.hasMore);
  }

  // Which rows are on screen: "1–30" of a page, or how many of the best 100
  get shownLabel(): string {
    const shown = this.visibleCandidates.length;
    if (this.view === 'top' || !shown) return `${shown}`;
    const before = (this.currentPage - 1) * this.pageSize;
    return `${before + 1}–${before + shown}`;
  }

  goToPage(page: number) {
    if (!this.selectedJobId || page < 1 || this.isPaging) return;
    this.isPaging = true;
    this.pageError = '';

    this.listRequest = this.jobScoreService.getMatchingScores(
      this.selectedJobId, page, this.activeSearch, ...this.needsOnly()).subscribe({
      next: (res) => {
        this.isPaging = false;
        this.hasMore = !!res.has_more;
        // nobody left there, say after a merge: keep what is on screen
        if (!res.candidates?.length && page > this.currentPage) return;
        this.allCandidatesScores = this.cleanRows(res.candidates || []);
        this.totalCandidates = res.total_candidates ?? this.totalCandidates;
        this.totalCapped = !!res.total_capped;
        this.currentPage = page;
        this.computeStats();
        this.applyFilters();
        document.querySelector('.results-bar')?.scrollIntoView({ block: 'start' });
      },
      error: (err) => {
        console.error('Error loading the page:', err);
        this.pageError = 'Could not load that page. Please try again.';
        this.isPaging = false;
      }
    });
  }

  private cleanRows(rows: any[]): any[] {
    rows.forEach((c: any) => {
      let locObj = c.preferred_location || c.current_location || '';
      try {
        if (typeof locObj === 'string' && locObj.includes('{"name":')) {
          const parsed = JSON.parse(locObj.replace(/'/g, '"'));
          if (Array.isArray(parsed)) {
            locObj = parsed.map((loc: any) => loc.name || '').filter(Boolean).join(', ');
          }
        }
      } catch (e) {}
      c.preferred_location = locObj || '';
    });
    return rows;
  }

  retryLoadScores() {
    if (this.view === 'top') this.loadTop(true);
    else this.loadScores();
  }

  generateScore(candidate: ScoredCandidate) {
    const id = this.rowKey(candidate);
    if (this.generatingIds.has(id)) return;
    this.generatingIds.add(id);
    delete this.generateErrors[id];

    const jobId = this.selectedJobId!;
    this.jobScoreService.generateVector(candidate.candidate_id, jobId, ...this.kindOf(candidate)).subscribe({
      next: (res) => {
        this.generatingIds.delete(id);
        sessionStorage.removeItem(this.rankingKey(jobId)); // the best 100 may have changed
        const row = res.candidate;
        if (!row || jobId !== this.selectedJobId) return; // the score is for the job asked about
        this.allCandidatesScores = this.allCandidatesScores.map(
          c => this.rowKey(c) === id ? this.cleanRows([row])[0] : c
        );
        this.computeStats();
        this.applyFilters();
      },
      error: (err) => {
        this.generateErrors[id] = this.errorText(err, 'Could not generate the score. Please try again.');
        this.generatingIds.delete(id);
      }
    });
  }

  computeStats() {
    this.strongMatchCount = 0;
    this.moderateCount = 0;
    let totalScore = 0;

    const scored = this.allCandidatesScores.filter(c => !c.score_pending && c.score !== null);
    scored.forEach(c => {
      const score = c.score || 0;
      if (score >= 80) this.strongMatchCount++;
      else if (score >= 50) this.moderateCount++;
      totalScore += score;
    });

    if (scored.length > 0) {
      this.avgScore = Math.round(totalScore / scored.length);
    } else {
      this.avgScore = 0;
    }
  }

  onSearchChange() {
    this.searchValidationError = ''; // judged when the box is left, not half typed
    // Debounce the search input for better performance
    if (this.searchTimeout) {
      clearTimeout(this.searchTimeout);
    }
    this.searchTimeout = setTimeout(() => {
      const search = this.searchQuery.trim();
      if (search === this.activeSearch) return;
      if (!search && this.searchedFromTop) {
        this.loadTop();
        return;
      }
      if (this.view === 'top') this.searchedFromTop = true; // a search looks through everyone
      this.loadScores(true);
    }, 300);
  }

  toggleScoreSort(): void {
    // the best 100 have no "latest" order
    const next = { latest: 'desc', desc: 'asc', asc: this.view === 'top' ? 'desc' : 'latest' } as const;
    this.sortOrder = next[this.sortOrder];
    this.applyFilters();
  }

  get sortLabel(): string {
    return { latest: 'Latest added', desc: 'Score: High to Low', asc: 'Score: Low to High' }[this.sortOrder];
  }

  // Orders what is loaded
  applyFilters() {
    this.candidatesScores = [...this.allCandidatesScores];
    if (this.sortOrder === 'latest') return;
    this.candidatesScores.sort((a, b) => {
      const unscored = (c: any) => Number(!!c.score_pending || c.score === null);
      if (unscored(a) || unscored(b)) return unscored(a) - unscored(b); // unscored stay last
      const scoreA = Number(a.score) || 0;
      const scoreB = Number(b.score) || 0;
      return this.sortOrder === 'desc' ? scoreB - scoreA : scoreA - scoreB;
    });
  }

  // --- Needs info ---

  // One number for each row: the two kinds of people are numbered separately
  rowKey(row: any): number {
    return row.needs_info ? -row.candidate_id : row.candidate_id;
  }

  // The service's last argument, given only for someone in Needs info
  private kindOf(row: any): ['intake'] | [] {
    return row.needs_info ? ['intake'] : [];
  }

  // The service's last argument, given only on the Needs info tab
  private needsOnly(): [true] | [] {
    return this.view === 'needs' ? [true] : [];
  }

  // Details are about to change on the candidate page, so the kept ranking is stale
  forgetRanking(): void {
    if (this.selectedJobId) sessionStorage.removeItem(this.rankingKey(this.selectedJobId));
  }

  missingText(row: any): string {
    return (row.missing_fields || []).map(missingFieldLabel).join(', ');
  }

  // --- UI Helpers ---

  getInitials(name: string): string {
    if (!name) return '?';
    const parts = name.trim().split(' ');
    if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
  }

  getAvatarColor(index: number): string {
    const colors = ['bg-1', 'bg-2', 'bg-3', 'bg-4', 'bg-5', 'bg-6', 'bg-7', 'bg-8'];
    return colors[index % colors.length];
  }

  getScoreBandClass(score: number): string {
    if (score >= 80) return 'score-high';
    if (score >= 50) return 'score-mid';
    return 'score-low';
  }

  getScoreBandText(score: number): string {
    if (score >= 80) return 'Strong';
    if (score >= 50) return 'Moderate';
    return 'Weak';
  }

  getRingDashArray(score: number): string {
    // 100 is the circumference of the circle with r=15.9155
    return `${score} 100`;
  }

  getTotalSkillCount(candidate: any): number {
    return (candidate.matched_skills?.length || 0) + 
           (candidate.partial_skills?.length || 0) + 
           (candidate.missing_skills?.length || 0);
  }

  // --- Modal Methods ---

  openDetailsModal(candidate: any) {
    this.selectedCandidateDetails = candidate;
    document.body.style.overflow = 'hidden';
  }

  closeDetailsModal() {
    this.selectedCandidateDetails = null;
    document.body.style.overflow = '';
  }

  // --- Profile Details Modal Methods ---

  openProfileModal(candidate: any) {
    this.selectedProfileDetails = candidate;
    this.showProfileModal = true;
    this.resumeError = '';
    document.body.style.overflow = 'hidden';
    this.loadDetails();
  }

  loadDetails() {
    this.detailsRequest?.unsubscribe(); // never one candidate's details under another's name
    this.profileDetails = null;
    this.detailsError = '';
    this.detailsRequest = this.jobScoreService.getCandidateDetails(
      this.selectedProfileDetails.candidate_id, ...this.kindOf(this.selectedProfileDetails)).subscribe({
      next: (details) => this.profileDetails = details,
      error: (err) => {
        console.error('Error loading candidate details:', err);
        this.detailsError = 'Could not load the contact and pay details.';
      }
    });
  }

  closeProfileModal() {
    this.detailsRequest?.unsubscribe();
    this.showProfileModal = false;
    this.selectedProfileDetails = null;
    this.profileDetails = null;
    document.body.style.overflow = '';
  }

  // The link expires within minutes, so a new one is fetched for every opening. The tab is opened
  // at the click, or the browser would block it, and is cut off from this page.
  openResume() {
    if (!this.selectedProfileDetails) return;
    this.resumeError = '';
    const tab = window.open('', '_blank');
    if (!tab) {
      this.resumeError = 'Allow pop-ups for this site to open the resume.';
      return;
    }
    tab.opener = null;
    const failed = () => {
      tab.close();
      this.resumeError = 'The resume cannot be opened right now. Please try again shortly.';
    };
    this.jobScoreService.getCandidateDetails(
      this.selectedProfileDetails.candidate_id, ...this.kindOf(this.selectedProfileDetails)).subscribe({
      next: (details) => {
        if (details.resume) tab.location.href = details.resume;
        else failed();
      },
      error: failed
    });
  }

  formatLocationList(locationsStr: string | any[] | null | undefined): string {
    if (!locationsStr) return 'N/A';
    if (Array.isArray(locationsStr)) {
        return locationsStr.map((loc: any) => loc.name || loc).join(', ');
    }
    
    // Check if it's JSON encoded array string
    if (typeof locationsStr === 'string' && locationsStr.trim().startsWith('[')) {
        try {
            const arr = JSON.parse(locationsStr);
            if (Array.isArray(arr)) {
                return arr.map((loc: any) => loc.name || loc).join(', ');
            }
        } catch (e) {
            return locationsStr;
        }
    }
    return locationsStr;
  }

  // --- Breakdown Text Helpers ---

  getSkillsText(score: number): string {
    if (score >= 90) return 'Exceptional semantic overlap with required core skills and technologies.';
    if (score >= 75) return 'Strong overlap with core skills, some minor gaps.';
    if (score >= 50) return 'Moderate skill match; missing several key technologies.';
    return 'Poor skill alignment with the job description.';
  }

  getExperienceMeaningText(score: number): string {
    if (score >= 90) return 'Past role responsibilities and context align perfectly.';
    if (score >= 70) return 'Past work context is highly relevant to this role.';
    if (score >= 50) return 'Past work has moderate contextual relevance.';
    return 'Past work context diverges significantly from requirements.';
  }

  getExperienceText(score: number): string {
    if (score >= 100) return 'Candidate fully meets the required years of experience.';
    if (score >= 80) return 'Candidate is very close to the required experience range.';
    if (score >= 60) return 'Candidate is somewhat outside the experience range (under or over qualified).';
    if (score >= 40) return 'Candidate falls significantly outside the requested experience range.';
    return 'Experience does not align with requirement constraints.';
  }

  // Locations are compared by city name; the new database holds no map position for a job.
  getLocationText(score: number): string {
    if (score >= 100) return "The candidate's preferred location matches the job location.";
    if (score > 0) return 'Part of the location matches.';
    return 'No matching location found.';
  }

  // --- Rating History Modal Methods ---

  openRatingHistoryModal(candidate: any) {
    if (!candidate || !candidate.candidate_id) return;
    this.selectedCandidateForRating = candidate;
    this.showRatingHistoryModal = true;
    document.body.style.overflow = 'hidden';
    this.loadRatings();
  }

  loadRatings() {
    this.ratingsRequest?.unsubscribe(); // never one candidate's history under another's name
    this.isLoadingRatings = true;
    this.ratingsError = '';
    this.ratingHistory = [];
    this.ratingsRequest = this.candidateService.getCandidateRatings(this.selectedCandidateForRating.candidate_id).subscribe({
      next: (ratings: any[]) => {
        this.ratingHistory = ratings || [];
        this.isLoadingRatings = false;
      },
      error: (err) => {
        console.error('Error fetching candidate rating history:', err);
        this.ratingsError = 'Could not load the rating history.';
        this.isLoadingRatings = false;
      }
    });
  }

  closeRatingHistoryModal() {
    this.ratingsRequest?.unsubscribe();
    this.showRatingHistoryModal = false;
    this.selectedCandidateForRating = null;
    this.ratingHistory = [];
    document.body.style.overflow = '';
  }

  // --- ATS Pipeline Helpers ---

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

  getScoreSourceTag(candidate: any): { label: string; cssClass: string } {
    const source = candidate.score_source || 'resume_analyzed';
    if (source === 'resume_analyzed') {
      return { label: '📄 Resume Analyzed', cssClass: 'tag-resume' };
    }
    return { label: '📊 Profile Data', cssClass: 'tag-profile' };
  }

  togglePipelinePopover(candidateId: number | undefined, event?: Event): void {
    if (event) {
      event.stopPropagation();
    }
    if (!candidateId) return;
    this.activePipelinePopoverCandidateId =
      this.activePipelinePopoverCandidateId === candidateId ? null : candidateId;
  }

  closePipelinePopover(): void {
    this.activePipelinePopoverCandidateId = null;
  }
}
