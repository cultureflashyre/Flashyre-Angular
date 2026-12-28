import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';

// Mirrors adb_recruiter_candidate_form/field_normalizers.py; keep the rules and test tables identical.

export const NAME_MAX_LENGTH = 50;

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

export const UNIVERSITY_MAX_LENGTH = 255;
export const COMPANY_MAX_LENGTH = 150;
export const FIRST_GRADUATION_YEAR = 1970;
export const lastGraduationYear = (): number => new Date().getFullYear() + 6;

// Letters in any language, digits and the punctuation of real names; the server applies the same sets
export const UNIVERSITY_CHARS = /^[\p{L}\p{M}\p{N} .,'\-&]+$/u;
export const COMPANY_CHARS = /^[\p{L}\p{M}\p{N} .,'\-&\/+()]+$/u;

export const textValidator = (chars: RegExp, maxLength: number): ValidatorFn => control => {
  const value = normalizeName(control.value ?? '');
  if (!control.value) {
    return null;
  }
  if (!chars.test(value)) {
    return { pattern: true };
  }
  return value.length > maxLength ? { maxlength: { requiredLength: maxLength, actualLength: value.length } } : null;
};

export const graduationYearValidator: ValidatorFn = control => {
  const value = String(control.value ?? '').trim();
  if (!value) {
    return null;
  }
  const year = Number(value);
  return /^\d{4}$/.test(value) && year >= FIRST_GRADUATION_YEAR && year <= lastGraduationYear() ? null : { year: true };
};
