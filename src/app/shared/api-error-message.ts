/**
 * Reads server errors in both shapes:
 *   new backend: { error: { code, message, details, request_id } }
 *   old backend: { error: 'text' } or { detail: 'text' }
 */
function errorBody(err: unknown): any {
  const body = (err as { error?: unknown } | null | undefined)?.error;
  return body && typeof body === 'object' ? body : null;
}

export function apiErrorMessage(err: unknown, fallback: string): string {
  const body = errorBody(err);
  const text = [body?.error?.message, body?.error, body?.detail]
    .find(value => typeof value === 'string' && value);
  return text || fallback;
}

export function apiErrorCode(err: unknown): string | null {
  const code = errorBody(err)?.error?.code;
  return typeof code === 'string' ? code : null;
}

/** The old addresses answer 400 for validation, the new ones 422. */
export function isValidationStatus(status: number): boolean {
  return status === 400 || status === 422;
}
