import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';

// Mirrors adb_recruiter_candidate_form/field_normalizers.py; keep the rules and test tables identical.

export const NAME_MAX_LENGTH = 30;

export function normalizePhone(value: string): string {
  let digits = (value ?? '').replace(/[^0-9]/g, ''); // ASCII digits only
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  return digits;
}

export function normalizeEmail(value: string): string {
  return (value ?? '').trim().toLowerCase();
}

export function normalizeName(value: string): string {
  // iOS/macOS smart punctuation and contact cards use a typographic apostrophe; the server stores the ASCII one
  return (value ?? '').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();
}

// Same set the server accepts: Unicode letters, combining marks, space, ' . -
const NAME_CHARS = /^[\p{L}\p{M} '.\-]+$/u;
const HAS_LETTER = /\p{L}/u;

export const nameValidator: ValidatorFn = (control: AbstractControl): ValidationErrors | null => {
  const value = normalizeName(control.value ?? '');
  if (!control.value) {
    return null; // `required` reports empty values
  }
  if (!NAME_CHARS.test(value) || !HAS_LETTER.test(value)) {
    return { pattern: true };
  }
  if (value.length > NAME_MAX_LENGTH) {
    return { maxlength: { requiredLength: NAME_MAX_LENGTH, actualLength: value.length } };
  }
  return null;
};
