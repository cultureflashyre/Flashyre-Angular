import { apiErrorCode, apiErrorMessage, isValidationStatus } from './api-error-message';

describe('apiErrorMessage', () => {
  const v2 = {
    status: 422,
    error: { error: { code: 'VALIDATION_ERROR', message: 'Check the form.', details: {}, request_id: 'req_1' } }
  };

  it('reads the new backend error body', () => {
    expect(apiErrorMessage(v2, 'x')).toBe('Check the form.');
    expect(apiErrorCode(v2)).toBe('VALIDATION_ERROR');
  });

  it('reads the old backend error body', () => {
    expect(apiErrorMessage({ error: { error: 'Old text' } }, 'x')).toBe('Old text');
    expect(apiErrorMessage({ error: { detail: 'Not found.' } }, 'x')).toBe('Not found.');
    expect(apiErrorCode({ error: { error: 'Old text' } })).toBeNull();
  });

  it('falls back instead of showing an object', () => {
    expect(apiErrorMessage({ status: 0, error: new ProgressEvent('error') }, 'x')).toBe('x');
    expect(apiErrorMessage({ error: { error: { code: 'X' } } }, 'x')).toBe('x');
    expect(apiErrorMessage(null, 'x')).toBe('x');
    expect(apiErrorMessage({ error: '<html>502</html>' }, 'x')).toBe('x');
  });

  it('treats 400 and 422 as validation errors', () => {
    expect([400, 422, 401].map(isValidationStatus)).toEqual([true, true, false]);
  });
});
