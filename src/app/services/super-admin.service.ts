import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

/** Everyone (two sheets), or only the people on the Needs info tab. */
export type ExportScope = 'all' | 'needs_info';

export interface CandidateExport {
  scope?: ExportScope | 'report';  // 'report': a large report of the bulk upload screen
  rows_done?: number | null;
  id: string;
  status: 'PREPARING' | 'READY' | 'FAILED' | 'EXPIRED';
  candidate_count: number;
  created_at: string;
  ready_at: string | null;
  expires_at: string;
}

@Injectable({ providedIn: 'root' })
export class SuperAdminService {
  private apiUrl = environment.apiUrl + 'api/super-admin/';

  constructor(private http: HttpClient) {}

  getAnalytics(filters: any): Observable<any> {
    let params = new HttpParams();
    if (filters.start_date) params = params.set('start_date', filters.start_date);
    if (filters.end_date) params = params.set('end_date', filters.end_date);
    if (filters.recruiter_id) params = params.set('recruiter_id', filters.recruiter_id);
    if (filters.client_name) params = params.set('client_name', filters.client_name);
    if (filters.job_id) params = params.set('job_id', filters.job_id);

    // New Filter
    if (filters.source) params = params.set('source', filters.source);

    return this.http.get(this.apiUrl + 'analytics/', { params });
  }

  getRecruiterInsights(filters: any): Observable<any> {
    let params = new HttpParams();
    if (filters.start_date) params = params.set('start_date', filters.start_date);
    if (filters.end_date) params = params.set('end_date', filters.end_date);
    if (filters.client_name) params = params.set('client_name', filters.client_name);
    return this.http.get(this.apiUrl + 'recruiter-insights/', { params });
  }

  getRecruiterDetail(filters: any): Observable<any> {
    let params = new HttpParams().set('ids', filters.ids);
    if (filters.start_date) params = params.set('start_date', filters.start_date);
    if (filters.end_date) params = params.set('end_date', filters.end_date);
    if (filters.client_name) params = params.set('client_name', filters.client_name);
    return this.http.get(this.apiUrl + 'recruiter-insights/detail/', { params });
  }

   // --- NEW METHOD FOR THE TABLE DATA ---
  getPerformanceReport(filters: any): Observable<any[]> {
    let params = this.buildParams(filters);
    return this.http.get<any[]>(this.apiUrl + 'analytics/performance-report/', { params });
  }

  // Helper to avoid code duplication
  private buildParams(filters: any): HttpParams {
    let params = new HttpParams();
    if (filters.start_date) params = params.set('start_date', filters.start_date);
    if (filters.end_date) params = params.set('end_date', filters.end_date);
    if (filters.recruiter_id) params = params.set('recruiter_id', filters.recruiter_id);
    if (filters.job_id) params = params.set('job_id', filters.job_id);
    // Note: client_name filter was removed as it's not a direct filter in the new logic
    return params;
  }

  /** The full candidate export is built in the background: start it, watch it, then download it. */
  startCandidateExport(scope: ExportScope): Observable<CandidateExport> {
    return this.http.post<CandidateExport>(this.apiUrl + 'export-candidates/', { scope });
  }

  getCandidateExports(): Observable<CandidateExport[]> {
    return this.http.get<CandidateExport[]>(this.apiUrl + 'export-candidates/');
  }

  downloadCandidateExport(id: string): Observable<Blob> {
    return this.http.get(`${this.apiUrl}export-candidates/${id}/download/`, { responseType: 'blob' });
  }

  exportRequirements(): Observable<Blob> {
    return this.http.get(this.apiUrl + 'export-requirements/', { responseType: 'blob' });
  }

  exportClients(): Observable<Blob> {
    return this.http.get(this.apiUrl + 'export-clients/', { responseType: 'blob' });
  }

  // --- PLATFORM SETTINGS (Placement Cooldown, etc.) ---
  getPlatformSettings(): Observable<{ placement_cooldown_months: number; updated_at?: string }> {
    return this.http.get<{ placement_cooldown_months: number; updated_at?: string }>(this.apiUrl + 'platform-settings/');
  }

  updatePlatformSettings(cooldownMonths: number): Observable<{ placement_cooldown_months: number; updated_at?: string }> {
    return this.http.patch<{ placement_cooldown_months: number; updated_at?: string }>(
      this.apiUrl + 'platform-settings/',
      { placement_cooldown_months: cooldownMonths }
    );
  }
}
