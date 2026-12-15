import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

export interface PrivacyAnswer {
  ok: boolean;
}

/** The public privacy links: each posts the token from the e-mailed address. No sign-in. */
@Injectable({ providedIn: 'root' })
export class PrivacyService {
  private readonly url = `${environment.apiUrl}api/privacy/public/`;

  constructor(private http: HttpClient) {}

  verify(token: string): Observable<PrivacyAnswer> {
    return this.http.post<PrivacyAnswer>(`${this.url}verify/`, { token });
  }

  acceptNotice(token: string): Observable<PrivacyAnswer> {
    return this.http.post<PrivacyAnswer>(`${this.url}notice/accept/`, { token });
  }

  declineNotice(token: string): Observable<PrivacyAnswer> {
    return this.http.post<PrivacyAnswer>(`${this.url}notice/decline/`, { token });
  }
}
