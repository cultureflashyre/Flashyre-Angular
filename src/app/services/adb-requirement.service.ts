import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

@Injectable({
  providedIn: 'root'
})
export class AdbRequirementService {
  private apiUrl = environment.apiUrl + 'api/job-requirements/';
  private usersUrl = environment.apiUrl + 'api/super-admin/list/';
  private parseJdUrl = environment.apiUrl + 'api/parse-job-description/';
  private locationApiUrl = 'https://nominatim.openstreetmap.org/search?format=json&q=';

  constructor(private http: HttpClient) { }

  createRequirement(data: FormData): Observable<any> {
    return this.http.post(this.apiUrl, data);
  }


  // UPDATE: Add timestamp cache-buster and ensure the URL matches Django correctly
  checkJDStatus(stagingId: number): Observable<any> {
    const timestamp = new Date().getTime();
    // We use environment.apiUrl directly here to ensure the path maps perfectly to 'api/jd-status/'
    return this.http.get(`${environment.apiUrl}api/jd-status/${stagingId}/?t=${timestamp}`);
  }

  // Add this method to fetch the list
  /** One page of 30, without descriptions and additional details. `status` is a tab (Active, On-hold, Closed, Deleted); empty means all. */
  getRequirements(page: number = 1, status: string = '', search: string = '',
                  filters: { [key: string]: string } = {}, sort: string = ''): Observable<any> {
    let params = new HttpParams().set('page', String(page)).set('view', 'compact');
    if (status) { params = params.set('status', status); }
    if (search.trim()) { params = params.set('search', search.trim()); }
    for (const [key, value] of Object.entries(filters)) {
      if ((value || '').trim()) { params = params.set(key, value.trim()); }
    }
    if (sort && sort !== 'none') { params = params.set('sort', sort); }
    return this.http.get(this.apiUrl, { params });
  }

  /** Active recruiters for the Assign To list, searched by first name, last name, e-mail or full name. */
  getRecruiters(search: string = ''): Observable<any[]> {
    let params = new HttpParams();
    if (search.trim()) { params = params.set('search', search.trim()); }
    return this.http.get<any[]>(`${this.apiUrl}recruiters/`, { params });
  }

  /** Skills for the Mandatory Skills dropdown: matches, "can be added", and "did you mean" suggestions. */
  searchSkills(q: string): Observable<{ results: { id: number; name: string; category: string | null }[]; can_add: boolean; did_you_mean: { id: number; name: string }[] }> {
    return this.http.get<any>(`${this.apiUrl}skills/`, { params: new HttpParams().set('q', q.trim()) });
  }

  /** Every requirement this account may see, newest first, for the dropdowns. Not paged. */
  getRequirementPicker(): Observable<any[]> {
    return this.http.get<any[]>(`${this.apiUrl}picker/`);
  }

  /** A short-lived link to the job description file. */
  getRequirementFile(id: number): Observable<{ url: string; name: string }> {
    return this.http.get<{ url: string; name: string }>(`${this.apiUrl}${id}/file/`);
  }

  restoreRequirement(id: number): Observable<any> {
    return this.http.post(`${this.apiUrl}${id}/restore/`, {});
  }
  
  getActiveRequirementsList(): Observable<any> {
    return this.http.get(`${this.apiUrl}active_list/`);
  }
  
  getStatistics(): Observable<any> {
    return this.http.get(`${this.apiUrl}statistics/`);
  }
  getRequirement(id: number | string): Observable<any> {
    return this.http.get(`${this.apiUrl}${id}/`);
  }
  updateRequirement(id: number, data: FormData): Observable<any> {
    return this.http.put(`${this.apiUrl}${id}/`, data);
  }
  deleteRequirement(id: number): Observable<any> {
    return this.http.delete(`${this.apiUrl}${id}/`);
  }

  getAllUsers(): Observable<any> {
    return this.http.get(this.usersUrl);
  }

  getClientsForDropdown(): Observable<any> {
    return this.http.get(`${this.apiUrl}client_list/`);
  }

  // 2. Search Location (External API)
  searchLocations(query: string): Observable<any> {
    return this.http.get(`${this.locationApiUrl}${query}`);
  }

  // Add this method
  parseJobDescription(file: File): Observable<any> {
    const formData = new FormData();
    formData.append('file', file);
    return this.http.post(this.parseJdUrl, formData);
  }
}
