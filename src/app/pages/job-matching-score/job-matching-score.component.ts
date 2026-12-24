import { Component, OnInit, HostListener } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { JobMatchingScoreService, NeedsInfoCandidate, ScoredCandidate } from '../../services/job-matching-score.service';
import { AdbRequirementService } from '../../services/adb-requirement.service';
import { RecruiterSidebarComponent } from '../../components/recruiter-sidebar/recruiter-sidebar.component';
import { RecruiterWorkflowCandidateService } from '../../services/recruiter-workflow-candidate.service';

@Component({
  standalone: true,
  selector: 'app-job-matching-score',
  templateUrl: './job-matching-score.component.html',
  styleUrls: ['./job-matching-score.component.css'],
  imports: [CommonModule, FormsModule, RecruiterSidebarComponent, RouterModule]
})
export class JobMatchingScoreComponent implements OnInit {
  availableJobs: any[] = [];
  selectedJobId: number | null = null;
  selectedJobTitle: string = '';
  selectedClientName: string = '';

  allCandidatesScores: any[] = []; // Full list from backend
  candidatesScores: any[] = []; // Filtered list
  paginatedCandidates: any[] = []; // Sliced list for display
  allNeedsInfoCandidates: NeedsInfoCandidate[] = []; // Full needs info list
  needsInfoCandidates: NeedsInfoCandidate[] = []; // Filtered needs info list
  skippedCandidates: any[] = []; // Candidates missing embeddings
  needsSkills = false; // The job lists no skill, so nothing is scored
  generatingIds = new Set<number>(); // Rows whose score is being made
  generateErrors: Record<number, string> = {};

  isLoading = false;
  isInitialLoading = true;
  errorMessage: string = '';

  // Pagination
  displayPage = 1;
  pageSize = 30;
  displayTotalPages = 1;

  // Sorting
  scoreSortOrder: 'desc' | 'asc' = 'desc';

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

  // Rating History Modal
  showRatingHistoryModal = false;
  selectedCandidateForRating: any = null;
  ratingHistory: any[] = [];
  isLoadingRatings = false;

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
    private candidateService: RecruiterWorkflowCandidateService,
    private router: Router
  ) {}

  ngOnInit() {
    this.fetchJobs();
  }

  fetchJobs() {
    this.adbRequirementService.getActiveRequirementsList().subscribe({
      next: (res: any) => {
        // The endpoint returns a direct list now, not paginated
        this.availableJobs = Array.isArray(res) ? res : [];
        this.isInitialLoading = false;
      },
      error: (err) => {
        console.error('Error loading jobs:', err);
        this.isInitialLoading = false;
      }
    });
  }

  onJobSelect() {
    if (!this.selectedJobId) return;
    
    const job = this.availableJobs.find(j => j.id === this.selectedJobId);
    if (job) {
      this.selectedJobTitle = job.job_role;
      this.selectedClientName = job.client_name;
    }

    this.searchQuery = '';
    this.generateErrors = {};
    this.loadScores();
  }

  // keepPage: refresh in place, without the loading screen or going back to page 1
  loadScores(keepPage = false) {
    if (!this.selectedJobId) return;
    this.isLoading = !keepPage;
    this.errorMessage = '';

    // We can pass the search query to the backend as planned, 
    // but since the backend returns all candidates and caches them, 
    // fetching the full list and filtering client-side provides a faster UX 
    // while allowing stats to remain global for the job.
    this.jobScoreService.getMatchingScores(this.selectedJobId).subscribe({
      next: (res: any) => {
        const data = res.results || res;
        this.allCandidatesScores = Array.isArray(data) ? data : (data.candidates || []);
        this.allNeedsInfoCandidates = data.needs_info_candidates || [];
        this.needsInfoCandidates = [...this.allNeedsInfoCandidates];
        this.skippedCandidates = data.skipped_candidates || [];
        this.needsSkills = !!data.needs_skills;
        
        // Clean up location strings
        this.allCandidatesScores.forEach((c: any) => {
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

        const page = this.displayPage;
        this.computeStats();
        this.applyFilters();
        if (keepPage) this.goToPage(page);
        this.generatingIds.clear();
        this.isLoading = false;
      },
      error: (err) => {
        console.error('Error loading scores:', err);
        this.errorMessage = err?.error?.detail || err?.error?.error || 'Unable to compute matching scores. Please try again.';
        this.allCandidatesScores = [];
        this.candidatesScores = [];
        this.paginatedCandidates = [];
        this.allNeedsInfoCandidates = [];
        this.needsInfoCandidates = [];
        this.generatingIds.clear();
        this.isLoading = false;
      }
    });
  }

  retryLoadScores() {
    this.loadScores();
  }

  generateScore(candidate: ScoredCandidate) {
    const id = candidate.candidate_id;
    if (this.generatingIds.has(id)) return;
    this.generatingIds.add(id);
    delete this.generateErrors[id];

    this.jobScoreService.generateVector(id).subscribe({
      next: () => this.loadScores(true),
      error: (err) => {
        const error = err?.error?.error;
        this.generateErrors[id] = (typeof error === 'string' ? error : error?.message)
          || 'Could not generate the score. Please try again.';
        this.generatingIds.delete(id);
      }
    });
  }

  computeStats() {
    this.strongMatchCount = 0;
    this.moderateCount = 0;
    let totalScore = 0;

    const scored = this.allCandidatesScores.filter(c => !c.score_pending);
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
    this.validateSearchInput(this.searchQuery);
    // Debounce the search input for better performance
    if (this.searchTimeout) {
      clearTimeout(this.searchTimeout);
    }
    this.searchTimeout = setTimeout(() => {
      this.applyFilters();
    }, 300);
  }

  toggleScoreSort(): void {
    this.scoreSortOrder = this.scoreSortOrder === 'desc' ? 'asc' : 'desc';
    this.applyFilters();
  }

  applyFilters() {
    const q = this.searchQuery.toLowerCase().trim();
    if (!q) {
      this.candidatesScores = [...this.allCandidatesScores];
      this.needsInfoCandidates = [...this.allNeedsInfoCandidates];
    } else {
      this.candidatesScores = this.allCandidatesScores.filter(c => {
        const name = (c.name || '').toLowerCase();
        const email = (c.email || '').toLowerCase();
        const phone = (c.phone_number || '').toLowerCase();
        return name.includes(q) || email.includes(q) || phone.includes(q);
      });
      this.needsInfoCandidates = this.allNeedsInfoCandidates.filter(c => {
        const name = (c.name || '').toLowerCase();
        const email = (c.email || '').toLowerCase();
        const phone = (c.phone_number || '').toLowerCase();
        return name.includes(q) || email.includes(q) || phone.includes(q);
      });
    }

    // Sort by match score (high to low vs low to high)
    this.candidatesScores.sort((a, b) => {
      if (a.score_pending || b.score_pending) {
        return Number(!!a.score_pending) - Number(!!b.score_pending); // unscored stay last
      }
      const scoreA = Number(a.score) || 0;
      const scoreB = Number(b.score) || 0;
      return this.scoreSortOrder === 'desc' ? scoreB - scoreA : scoreA - scoreB;
    });
    
    this.displayTotalPages = Math.ceil(this.candidatesScores.length / this.pageSize) || 1;
    this.goToPage(1);
  }

  goToPage(page: number) {
    if (page < 1 || page > this.displayTotalPages) return;
    this.displayPage = page;
    const startIndex = (page - 1) * this.pageSize;
    this.paginatedCandidates = this.candidatesScores.slice(startIndex, startIndex + this.pageSize);
  }

  getPageNumbers(): number[] {
    const pages = [];
    const maxVisible = 5;
    let start = Math.max(1, this.displayPage - Math.floor(maxVisible / 2));
    let end = start + maxVisible - 1;

    if (end > this.displayTotalPages) {
      end = this.displayTotalPages;
      start = Math.max(1, end - maxVisible + 1);
    }

    for (let i = start; i <= end; i++) {
      pages.push(i);
    }
    return pages;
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
    document.body.style.overflow = 'hidden';
  }

  closeProfileModal() {
    this.showProfileModal = false;
    this.selectedProfileDetails = null;
    document.body.style.overflow = '';
  }

  openResume(url: string | null) {
    if (url) {
      window.open(url, '_blank');
    }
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
    this.isLoadingRatings = true;
    this.ratingHistory = [];
    document.body.style.overflow = 'hidden';

    this.candidateService.getCandidateRatings(candidate.candidate_id).subscribe({
      next: (ratings: any[]) => {
        this.ratingHistory = ratings || [];
        this.isLoadingRatings = false;
      },
      error: (err) => {
        console.error('Error fetching candidate rating history:', err);
        this.isLoadingRatings = false;
      }
    });
  }

  closeRatingHistoryModal() {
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

  navigateToCandidate(candidate: any): void {
    const searchVal = candidate.email || candidate.name || '';
    this.router.navigate(['/recruiter-workflow-candidate'], {
      queryParams: { search: searchVal }
    });
  }

  getMissingFieldsText(fields: string[]): string {
    if (!fields || fields.length === 0) return '';
    return fields.map(f => {
      switch (f) {
        case 'skills': return 'Skills';
        case 'experience': return 'Experience';
        case 'location': return 'Location';
        case 'education': return 'Education';
        default: return f;
      }
    }).join(', ');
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
