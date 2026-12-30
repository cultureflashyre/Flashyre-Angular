import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

export interface PipelineInfo {
    stage: string;
    job_role: string;
    client_name: string;
    recruiter_name: string;
    job_id: number | null;
    updated_at: string | null;
}

export interface ScoreBreakdown {
    skills_match: number;
    experience_meaning: number;
    years_of_experience: number;
    location_match: number;
    overall_fit: number;
}

export interface ScoredCandidate {
    candidate_id: number;
    first_name: string;
    last_name: string;
    name: string;
    skills: string;
    work_experience: string;
    total_experience: number;
    relevant_experience: number;
    current_location: string;
    preferred_location: string;
    score: number;
    breakdown: ScoreBreakdown;
    score_pending: boolean; // no vector yet: score and breakdown are null
    score_source: 'resume_analyzed' | 'profile_data';
    matched_skills: string[];
    partial_skills: string[];
    missing_skills: string[];
    latest_rating_score: number | null;
    notice_period: string;
    source: string;
    recruiter_name: string;
    kind?: RowKind;
    needs_info?: boolean;
    missing_fields?: string[];
    can_complete?: boolean; // the signed-in Recruiter may add the missing details
    lead_pipeline: PipelineInfo | null;
    active_applications: PipelineInfo[];
    placement_status: string | null;
    placement_job_title?: string | null;
    placement_client_name?: string | null;
    placed_by_name?: string | null;
}

// A candidate and someone in Needs info are numbered separately: a row is both
export type RowKind = 'candidate' | 'intake';

export interface JobMatchingResponse {
    requirement_id: number;
    requirement_title: string;
    client_name: string;
    needs_skills?: boolean;
    total_candidates: number; // all who match the search, not only this page
    total_capped?: boolean; // there are more: a search stops counting here
    page: number;
    page_size: number;
    has_more: boolean;
    needs_info_count: number;
    ai_unavailable?: boolean; // matching is on, but the scores compare skill names
    candidates: ScoredCandidate[];
}

export interface TopMatchesResponse {
    requirement_id: number;
    requirement_title: string;
    client_name: string;
    needs_skills?: boolean;
    available: boolean; // false: too many candidates to rank
    total_candidates: number;
    needs_info_count: number;
    pending_count: number; // no vector yet, so not ranked
    ai_unavailable?: boolean;
    candidates: ScoredCandidate[];
}

// What the lists leave out, read for one candidate at a time
export interface CandidateDetails {
    candidate_id: number;
    email: string;
    phone_number: string;
    current_ctc: string;
    expected_ctc_min: number | null;
    expected_ctc_max: number | null;
    has_resume: boolean;
    resume: string | null; // a link that expires: fetch again before opening
}

@Injectable({
    providedIn: 'root'
})
export class JobMatchingScoreService {
    private apiUrl = environment.apiUrl;

    constructor(private http: HttpClient) { }

    getMatchingScores(jobId: number, page: number = 1, search: string = '', needsInfo = false): Observable<JobMatchingResponse> {
        let url = `${this.apiUrl}api/job-matching-score/?requirement_id=${jobId}&page=${page}`;
        if (search) {
            url += `&search=${encodeURIComponent(search)}`;
        }
        return this.http.get<JobMatchingResponse>(needsInfo ? `${url}&needs_info=1` : url);
    }

    getTopMatches(jobId: number): Observable<TopMatchesResponse> {
        const url = `${this.apiUrl}api/job-matching-score/top/?requirement_id=${jobId}`;
        return this.http.get<TopMatchesResponse>(url);
    }

    getCandidateDetails(candidateId: number, kind: RowKind = 'candidate'): Observable<CandidateDetails> {
        const url = `${this.apiUrl}api/job-matching-score/candidates/${candidateId}/${kind === 'intake' ? '?kind=intake' : ''}`;
        return this.http.get<CandidateDetails>(url);
    }

    generateVector(candidateId: number, jobId: number, kind: RowKind = 'candidate'): Observable<{ success: boolean; candidate?: ScoredCandidate }> {
        const url = `${this.apiUrl}api/job-matching-score/candidates/${candidateId}/vector/?requirement_id=${jobId}${kind === 'intake' ? '&kind=intake' : ''}`;
        return this.http.post<{ success: boolean; candidate?: ScoredCandidate }>(url, {});
    }
}
