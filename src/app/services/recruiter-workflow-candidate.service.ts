import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

export interface ActiveApplicationSummary {
  id: number;
  job_id: number;
  job_role: string;
  client_name: string;
  stage: 'Sourced' | 'Screening' | 'Submission' | 'Interview' | 'Offer' | 'Hired' | 'Rejected' | string;
  recruiter_name: string;
  recruiter_id: string | null;
  updated_at: string | null;
}

/** Resume reading state shown on a person (server: latest form submission, else whether the resume was parsed). */
export type ResumeStatus = 'none' | 'processing' | 'done' | 'failed' | 'unreadable';

/** Where an imported person came from (set for people created by a sheet import). */
export interface ImportSource {
  file_name: string | null;
  row_number: number | null;
  batch_id: number | string | null;
  imported_at: string | null;
}

export interface Candidate {
  id?: number;
  first_name: string;
  last_name: string;
  phone_number: string;
  email: string;
  gender: string;
  work_experience: string;
  skills: string;
  skills_list?: string[];
  skills_detail?: SkillDetail[];
  total_experience: number;
  relevant_experience: number;
  current_ctc: string;
  current_ctc_range?: string | null; // the choice made on an application form
  expected_ctc_min: number;
  expected_ctc_max: number;
  notice_period: string;
  preferred_location: string;
  current_location: string;
  created_at?: string;
  selected?: boolean;
  resume?: string;
  resume_url?: string;
  resume_filename?: string;
  user?: number;
  recruiter_name?: string;
  sourced_by?: string | number | null;
  sourced_by_id?: string | null;
  sourced_by_name?: string;
  placement_status?: 'Offered' | 'Hired' | null;
  placement_at?: string | null;
  placement_job_title?: string | null;
  placement_client_name?: string | null;
  placed_by?: string | number | null;
  placed_by_id?: string | null;
  placed_by_name?: string | null;
  active_applications?: ActiveApplicationSummary[];
  lead_pipeline?: ActiveApplicationSummary | null;
  source?: string;
  latest_rating_score?: number | null;
  latest_rating_breakdown?: { [key: string]: number } | null;
  source_form?: number | string | null;
  source_form_title?: string;
  /** Set by the server on the combined list: 'candidate' or 'intake' (the two kinds can share an id). */
  kind?: 'candidate' | 'intake';
  // Completeness (set by the server): which of the seven mandatory fields are still missing,
  // and whether AI-parsed values still need a recruiter to verify them.
  missing_fields?: string[];
  legacy_incomplete?: boolean;
  verification_status?: 'verified' | 'ai_unverified';
  ai_filled_fields?: string[];
  resume_status?: ResumeStatus;
  resume_status_detail?: string | null;
  latest_education_level?: string | null;
  latest_university?: string | null;
  latest_specialization?: string | null;
  year_of_graduation?: number | null;
  current_job_title?: string | null;
  latest_company?: string | null;
  import_source?: ImportSource | null;
  extra_columns?: { [key: string]: string };
  import_metadata?: {
    client?: string;
    sub_client?: string;
    spoc?: string;
    recruiter?: string;
    status?: string;
    sheet_name?: string;
    row_number?: number;
    l1_date?: string;
    l1_feedback?: string;
    l2_date?: string;
    l2_feedback?: string;
    comments?: string;
    batch_id?: string;
    [key: string]: any;
  } | null;
}

/** One skill on a person: confirmed or stated (shown as normal chips) or suggested (waiting for a recruiter). */
export interface SkillDetail {
  name: string;
  status: 'confirmed' | 'stated' | 'suggested';
  source?: string | null;
  section?: string | null;
  evidence?: string | null;
  active?: boolean;
}

// --- VERIFY THIS INTERFACE ---
export interface RegisteredUser {
  user_id: string;
  first_name: string;
  last_name: string;
  email: string;
  phone_number: string;
  created_at: string;
  sourced_by_recruiter: string; // <-- Ensure this line exists
  sourced_role: string;          // <-- Ensure this line exists for the optional field
  selected?: boolean;
}

// Add this interface above RegisteredUser
export interface SourcedData {
  id?: number;
  work_experience?: number;
  skills?: string;
  current_location?: string;
  preferred_location?: any;
  current_ctc?: string;
  current_ctc_range?: string | null; // the choice made on an application form
  total_experience?: number;
  relevant_experience?: number;
  source?: string;
  resume?: string;
  resume_url?: string;
  resume_filename?: string;
  latest_rating_score?: number | null;
  latest_rating_breakdown?: { [key: string]: number } | null;
}

// Update RegisteredUser
export interface RegisteredUser {
  user_id: string;
  first_name: string;
  last_name: string;
  email: string;
  phone_number: string;
  created_at: string;
  sourced_by_recruiter: string;
  sourced_data?: SourcedData | null; // <--- NEW FIELD
  selected?: boolean;
}

export interface PollStatusResponse {
  status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  data?: any;
  error?: string;
}

export interface RatingCriteria {
  id?: number;
  category: string;
  criterion_key: string;
  criterion_label: string;
  label_preset: 'standard' | 'communication' | 'proficiency';
  display_order: number;
  is_active?: boolean;
}

export interface RatingScore {
  criterion_key: string;
  criterion_label: string;
  score: number;
  score_label: string;
}

/** A person who is still missing one or more of the seven mandatory fields (the "Needs info" inbox). */
export interface IntakePerson {
  id: number;
  uuid: string;
  kind: 'intake';
  status: 'open' | 'promoted';
  promoted_candidate: number | null;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone_number: string | null;
  gender?: string | null;
  skills: string | null;
  work_experience?: string | null;
  total_experience?: number;
  relevant_experience?: number;
  current_ctc?: string | null;
  current_ctc_range?: string | null; // the choice made on an application form
  notice_period?: string | null;
  preferred_location?: any;
  current_location?: string | null;
  current_job_title?: string | null;
  latest_company?: string | null;
  latest_education_level?: string | null;
  latest_university?: string | null;
  latest_specialization?: string | null;
  year_of_graduation?: number | null;
  missing_fields: string[];
  verification_status: 'verified' | 'ai_unverified';
  ai_filled_fields: string[];
  resume_status?: ResumeStatus;
  resume_status_detail?: string | null;
  verified_at?: string | null;
  source: string;
  source_form?: number | null;
  sourced_by: string | null;
  sourced_by_name: string | null;
  resume_filename?: string | null;
  resume_path?: string | null;
  import_source?: ImportSource | null;
  extra_columns?: { [key: string]: string };
  skills_list: string[];
  skills_detail?: SkillDetail[];
  preferred_locations: { name: string; lat: number | null; lng: number | null }[];
  education: { level: string | null; institution: string | null; specialization: string | null; year: number | null; is_highest: boolean }[];
  submissions: { form: string; form_id: string; status: string; submitted_at: string }[];
  created_at: string;
  updated_at: string;
  // front-end only
  selected?: boolean;
  latest_rating_score?: number | null;
}

export interface IntakeSummary {
  open: number;
  unverified: number;
  missing_by_field: { [field: string]: number };
  legacy_incomplete_candidates: number;
  unverified_candidates: number;
}

export interface IntakeUpdateResult {
  kind: 'candidate' | 'intake';
  id: number;
  uuid?: string;
  missing_fields: string[];
  promoted?: boolean;
  changed?: string[];
  outcome?: string;
  existing?: boolean;
  detail?: string;
}

export interface CandidateNote {
  id: number;
  kind: 'candidate' | 'intake';
  candidate: number | null;
  intake: number | null;
  author: string | null;
  author_name: string | null;
  body: string;
  /** 'import' for notes created from a sheet's Remarks column. */
  source?: string | null;
  created_at: string;
}

export interface CandidateRating {
  id?: number;
  candidate: number | null;
  intake?: number | null;
  job_requirement?: number;
  rated_by?: number;
  rated_by_name: string;
  rating_category: string;
  overall_score: number;
  notes?: string;
  scores: RatingScore[];
  job_title: string;
  created_at: string;
}

export interface PeopleQuery {
  page?: number;
  pageSize?: number;
  status?: 'all' | 'incomplete' | 'complete';
  sort?: 'newest' | 'oldest' | 'a-z' | 'z-a';
  missing?: string;
  /** Name, e-mail, phone or skill. */
  q?: string;
  /** The wider search of the ATS "Add Candidate" box: also skill, location and sourcer. */
  find?: string;
  formId?: string | null;
  unverified?: boolean;
  skills?: string[];
  includeSuggested?: boolean;
  name?: string;
  email?: string;
  phone?: string;
  location?: string;
  maxCtc?: string;
  /** The "Attach resume" picker: name, e-mail or phone only, fifty at most, no total. */
  pick?: boolean;
}

@Injectable({
  providedIn: 'root'
})
export class RecruiterWorkflowCandidateService {
  private apiUrl = environment.apiUrl;
  private parseUrl = environment.apiUrl + 'api/parse-resume/';
  private endpoint = 'api/candidates/';
  private atsUrl = environment.apiUrl + 'api/ats/bulk-add/';
  private registeredUsersUrl = environment.apiUrl + 'api/auth/registered-candidates/';
  private deleteUserUrl = environment.apiUrl + 'api/auth/delete-user/';

  constructor(private http: HttpClient) { }

  // NEW: Check Resume Status with Cache Buster and Correct URL
  checkResumeStatus(stagingId: number): Observable<PollStatusResponse> {
    // Add a timestamp to bypass aggressive browser caching on GET requests
    const timestamp = new Date().getTime();

    // Add the missing 'api/' prefix to match your Django urls.py mapping
    return this.http.get<PollStatusResponse>(`${this.apiUrl}api/resume-status/${stagingId}/?t=${timestamp}`);
  }

  parseResume(file: File): Observable<any> {
    const formData = new FormData();
    formData.append('file', file);
    return this.http.post(this.parseUrl, formData);
  }

  createCandidate(formData: FormData): Observable<Candidate> {
    return this.http.post<Candidate>(`${this.apiUrl}${this.endpoint}`, formData);
  }

  updateCandidate(id: number, formData: FormData): Observable<Candidate> {
    return this.http.put<Candidate>(`${this.apiUrl}${this.endpoint}${id}/`, formData);
  }

  getCandidate(id: number): Observable<Candidate> {
    return this.http.get<Candidate>(`${this.apiUrl}${this.endpoint}${id}/`);
  }

  /**
   * Partial update of the writable fields (the complete-profile sidebar). The candidate endpoint only reads
   * multipart bodies, so this always takes FormData; a resume is attached with `staging_id` from the parse step.
   */
  patchCandidate(id: number, formData: FormData): Observable<Candidate> {
    return this.http.patch<Candidate>(`${this.apiUrl}${this.endpoint}${id}/`, formData);
  }

  deleteCandidate(id: number): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}${this.endpoint}${id}/`);
  }

  addCandidatesToJob(jobId: number, candidateIds: number[], intakeIds: number[] = []): Observable<any> {
    const userId = localStorage.getItem('user_id');
    const body: any = { job_id: jobId, candidate_ids: candidateIds, user_id: userId };
    if (intakeIds.length > 0) {
      body.intake_ids = intakeIds;   // people still in Needs info (a resume is required)
    }
    return this.http.post(this.atsUrl, body);
  }

  /** Registered accounts, 30 to a page, searched, filtered and sorted by the server. */
  getRegisteredCandidates(opts: PeopleQuery = {}): Observable<{ count: number; results: RegisteredUser[] }> {
    const params = [`page=${opts.page || 1}`, ...this.filterParams(opts)];
    return this.http.get<{ count: number; results: RegisteredUser[] }>(`${this.registeredUsersUrl}?${params.join('&')}`);
  }

  /** The search box, the filter panel and the sort order, as query parameters. */
  private filterParams(opts: PeopleQuery): string[] {
    const named: [string, string | undefined][] = [
      ['q', opts.q], ['find', opts.find], ['name', opts.name], ['email', opts.email], ['phone', opts.phone],
      ['location', opts.location], ['max_ctc', opts.maxCtc],
    ];
    const params = named.filter(([, value]) => !!value).map(([key, value]) => `${key}=${encodeURIComponent(value!)}`);
    if (opts.sort) { params.push(`sort=${opts.sort}`); }
    return params;
  }

  deleteRegisteredUser(userId: string): Observable<void> {
    return this.http.delete<void>(`${this.deleteUserUrl}${userId}/`);
  }

  getRatingCriteria(category?: string): Observable<RatingCriteria[]> {
    const url = category
      ? `${this.apiUrl}api/rating-criteria/?category=${category}`
      : `${this.apiUrl}api/rating-criteria/`;
    return this.http.get<RatingCriteria[]>(url);
  }

  submitRating(payload: {
    candidate_id?: number;
    intake_id?: number;
    job_requirement_id?: number | null;
    rating_category: string;
    notes?: string;
    scores: { criterion_key: string; score: number }[];
  }): Observable<CandidateRating> {
    return this.http.post<CandidateRating>(`${this.apiUrl}api/candidate-ratings/`, payload);
  }

  getCandidateRatings(candidateId: number): Observable<CandidateRating[]> {
    return this.http.get<CandidateRating[]>(`${this.apiUrl}api/candidate-ratings/?candidate_id=${candidateId}`);
  }

  deleteRating(ratingId: number): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}api/candidate-ratings/${ratingId}/`);
  }

  // ---- Candidates and Needs info people in one list ----
  /** Which of these are skills: only those become a pill in the search box. */
  getKnownSkills(terms: string[]): Observable<{ known: string[] }> {
    return this.http.get<{ known: string[] }>(
      `${this.apiUrl}api/candidate-intake/skills/known/?skills=${encodeURIComponent(terms.join(','))}`);
  }

  getPeople(opts: PeopleQuery = {}): Observable<any> {
    const params: string[] = [`page=${opts.page || 1}`, `status=${opts.status || 'all'}`,
      ...this.filterParams({ ...opts, sort: opts.sort || 'newest' })];
    if (opts.pageSize) { params.push(`page_size=${opts.pageSize}`); }
    if (opts.pick) { params.push('pick=1'); }
    if (opts.missing) { params.push(`missing=${encodeURIComponent(opts.missing)}`); }
    if (opts.formId) { params.push(`form_id=${encodeURIComponent(opts.formId)}`); }
    if (opts.unverified) { params.push('unverified=1'); }
    if (opts.skills && opts.skills.length) {
      params.push(`skills=${encodeURIComponent(opts.skills.join(','))}`);
      params.push(`include_suggested=${opts.includeSuggested === false ? 'false' : 'true'}`);
    }
    return this.http.get<any>(`${this.apiUrl}api/candidate-intake/people/?${params.join('&')}`);
  }

  // ---- "Needs info" inbox (people missing mandatory fields) ----
  getIntakeList(opts: { page?: number; status?: string; missing?: string; q?: string; formId?: string | null; unverified?: boolean } = {}): Observable<any> {
    const params: string[] = [`page=${opts.page || 1}`];
    if (opts.status) { params.push(`status=${encodeURIComponent(opts.status)}`); }
    if (opts.missing) { params.push(`missing=${encodeURIComponent(opts.missing)}`); }
    if (opts.q) { params.push(`q=${encodeURIComponent(opts.q)}`); }
    if (opts.formId) { params.push(`form_id=${encodeURIComponent(opts.formId)}`); }
    if (opts.unverified) { params.push('unverified=1'); }
    return this.http.get<any>(`${this.apiUrl}api/candidate-intake/?${params.join('&')}`);
  }

  getIntakeSummary(): Observable<IntakeSummary> {
    return this.http.get<IntakeSummary>(`${this.apiUrl}api/candidate-intake/summary/`);
  }

  getIntake(id: number): Observable<IntakePerson> {
    return this.http.get<IntakePerson>(`${this.apiUrl}api/candidate-intake/${id}/`);
  }

  createIntakeDraft(data: any): Observable<IntakeUpdateResult> {
    return this.http.post<IntakeUpdateResult>(`${this.apiUrl}api/candidate-intake/`, data);
  }

  /**
   * Saves a Needs info person. With a resume file the request is multipart (the file as `resume`; lists and
   * objects such as preferred_location or ai_filled_fields are sent as JSON text), otherwise plain JSON.
   */
  updateIntake(id: number, data: any, resume?: File | null): Observable<IntakeUpdateResult> {
    const url = `${this.apiUrl}api/candidate-intake/${id}/`;
    if (!resume) {
      return this.http.patch<IntakeUpdateResult>(url, data);
    }
    const body = new FormData();
    Object.keys(data || {}).forEach(key => {
      const value = data[key];
      if (value === undefined || value === null) { return; }
      body.append(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
    });
    body.append('resume', resume, resume.name);
    return this.http.patch<IntakeUpdateResult>(url, body);
  }

  deleteIntake(id: number): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}api/candidate-intake/${id}/`);
  }

  verifyIntake(id: number): Observable<IntakePerson> {
    return this.http.post<IntakePerson>(`${this.apiUrl}api/candidate-intake/${id}/verify/`, {});
  }

  /** Confirm suggested skills (all of them when no names are given). The answer is the person, as the list gives it. */
  confirmSkills(kind: 'candidate' | 'intake', id: number, names?: string[]): Observable<any> {
    return this.http.post<any>(this.skillsUrl(kind, id, 'confirm'), names ? { names } : {});
  }

  removeSkills(kind: 'candidate' | 'intake', id: number, names: string[]): Observable<any> {
    return this.http.post<any>(this.skillsUrl(kind, id, 'remove'), { names });
  }

  /** "Add as skill" on a person whose resume only mentions it: saved as a confirmed skill. */
  addSkills(kind: 'candidate' | 'intake', id: number, names: string[]): Observable<any> {
    return this.http.post<any>(this.skillsUrl(kind, id, 'add'), { names });
  }

  private skillsUrl(kind: 'candidate' | 'intake', id: number, action: string): string {
    return kind === 'candidate'
      ? `${this.apiUrl}api/candidates/${id}/skills/${action}/`
      : `${this.apiUrl}api/candidate-intake/${id}/skills/${action}/`;
  }

  verifyCandidate(id: number): Observable<Candidate> {
    return this.http.post<Candidate>(`${this.apiUrl}api/candidates/${id}/verify/`, {});
  }

  /** Queue the stored resume for reading again; the answer is the person with resume_status 'processing'. */
  reparseIntakeResume(id: number): Observable<IntakePerson> {
    return this.http.post<IntakePerson>(`${this.apiUrl}api/candidate-intake/${id}/reparse-resume/`, {});
  }

  reparseCandidateResume(id: number): Observable<Candidate> {
    return this.http.post<Candidate>(`${this.apiUrl}api/candidates/${id}/reparse-resume/`, {});
  }

  addIntakeToJob(jobId: number, intakeIds: number[]): Observable<any> {
    return this.http.post(this.atsUrl, { job_id: jobId, intake_ids: intakeIds });
  }

  getIntakeRatings(intakeId: number): Observable<CandidateRating[]> {
    return this.http.get<CandidateRating[]>(`${this.apiUrl}api/candidate-ratings/?intake_id=${intakeId}`);
  }

  // ---- Notes (candidates and inbox people) ----
  getNotes(kind: 'candidate' | 'intake', id: number): Observable<CandidateNote[]> {
    return this.http.get<CandidateNote[]>(`${this.apiUrl}api/candidate-notes/?${kind}_id=${id}`);
  }

  addNote(kind: 'candidate' | 'intake', id: number, body: string): Observable<CandidateNote> {
    return this.http.post<CandidateNote>(`${this.apiUrl}api/candidate-notes/`, { [`${kind}_id`]: id, body });
  }

  deleteNote(noteId: number): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}api/candidate-notes/${noteId}/`);
  }

  getStatistics(): Observable<any> {
    return this.http.get<any>(`${this.apiUrl}api/candidates/statistics/`);
  }

  getSignedUrl(filePath: string): Observable<{ signed_url: string, expires_in: number }> {
    return this.http.get<{ signed_url: string, expires_in: number }>(
      `${this.apiUrl}api/files/signed-url/?file_path=${encodeURIComponent(filePath)}`
    );
  }

  getPlatformSettings(): Observable<any> {
    return this.http.get<any>(`${this.apiUrl}api/super-admin/platform-settings/`);
  }
}
