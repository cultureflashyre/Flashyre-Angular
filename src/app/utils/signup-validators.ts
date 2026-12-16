import { AbstractControl, ValidationErrors } from '@angular/forms';

/** Needs a dot-separated domain with a letters-only ending (a@b is rejected). */
const EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[A-Za-z]{2,}$/;

/** Reports the `email` error key so the existing templates keep working. */
export function strictEmailValidator(control: AbstractControl): ValidationErrors | null {
  const value = String(control.value ?? '').trim();
  return !value || EMAIL.test(value) ? null : { email: true };
}

/** Indian mobile numbers: 10 digits, the first one 6 to 9. */
export const INDIAN_MOBILE = /^[6-9]\d{9}$/;
export const MAX_NAME_LENGTH = 50;
