import { FormControl } from '@angular/forms';
import { INDIAN_MOBILE, MAX_NAME_LENGTH, strictEmailValidator } from './signup-validators';

describe('signup validators', () => {
  it('rejects an email without a real domain', () => {
    for (const bad of ['a@b', 'a@b.', '@b.com', 'a b@c.com', 'a@b.c1']) {
      expect(strictEmailValidator(new FormControl(bad))).toEqual({ email: true });
    }
  });

  it('accepts ordinary addresses', () => {
    for (const good of ['a@b.co', 'first.last@mail.example.com', 'x+tag@sub.domain.in']) {
      expect(strictEmailValidator(new FormControl(good))).toBeNull();
    }
  });

  it('leaves an empty value to the required validator', () => {
    expect(strictEmailValidator(new FormControl(''))).toBeNull();
  });

  it('accepts Indian mobiles only', () => {
    expect(INDIAN_MOBILE.test('9876543210')).toBeTrue();
    expect(INDIAN_MOBILE.test('6000000000')).toBeTrue();
    expect(INDIAN_MOBILE.test('5876543210')).toBeFalse();
    expect(INDIAN_MOBILE.test('987654321')).toBeFalse();
  });

  it('allows names up to 50 characters', () => {
    expect(MAX_NAME_LENGTH).toBe(50);
  });
});
