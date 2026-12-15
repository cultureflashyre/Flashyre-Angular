import { Injectable } from '@angular/core';
import { HttpErrorResponse, HttpEvent, HttpHandler, HttpInterceptor, HttpRequest } from '@angular/common/http';
import { Observable, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';

/**
 * Error body of the v2 backend (every non-2xx response has this shape):
 *   { "error": { "code": "EMAIL_TAKEN", "message": "...", "details": {...}, "request_id": "..." } }
 */
export interface ApiErrorBody {
  code: string;
  message: string;
  details: unknown;
  request_id: string | null;
}

/** An HttpErrorResponse whose body follows the v2 error envelope, with the fields lifted out. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details: unknown,
    public readonly requestId: string | null,
    public readonly original: HttpErrorResponse
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function isApiErrorBody(value: unknown): value is { error: ApiErrorBody } {
  const error = (value as { error?: Partial<ApiErrorBody> } | null)?.error;
  return typeof error?.code === 'string' && typeof error?.message === 'string';
}

/**
 * NOT REGISTERED. Nothing provides this class yet, so current behaviour is unchanged.
 * To turn it on, add it to the HTTP_INTERCEPTORS providers next to JwtInterceptor once the v2 API
 * is in use. Responses from the legacy API (no `error` envelope) pass through untouched.
 */
@Injectable()
export class ApiErrorInterceptor implements HttpInterceptor {
  intercept(req: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    return next.handle(req).pipe(
      catchError((error: unknown) => {
        if (error instanceof HttpErrorResponse && isApiErrorBody(error.error)) {
          const { error: body } = error.error as { error: ApiErrorBody };
          return throwError(
            () => new ApiError(error.status, body.code, body.message, body.details, body.request_id, error)
          );
        }
        return throwError(() => error);
      })
    );
  }
}
