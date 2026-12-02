import { FormControl } from '@angular/forms';
import { normalizeEmail, normalizeName, normalizePhone, nameValidator } from './field-normalizers';

// Keep these tables identical to FieldNormalizerTests in the Django app.
describe('field-normalizers', () => {
  it('normalizePhone table', () => {
    const cases: Record<string, string> = {
      '9876543210': '9876543210',
      '09962005795': '9962005795',
      '+91 9945621578': '9945621578',
      '+919945621578': '9945621578',
      '+91 99456-21578': '9945621578',
      '(+91) 9945621578': '9945621578',
      '0091 9945621578': '9945621578',
      '99456 21578': '9945621578',
      '98765-43210': '9876543210',
    };
    for (const [raw, expected] of Object.entries(cases)) {
      expect(normalizePhone(raw)).withContext(raw).toBe(expected);
    }
  });

  it('normalizePhone leaves bad numbers invalid', () => {
    for (const raw of ['987654321', '19876543210', '449945621578']) {
      expect(normalizePhone(raw).length).withContext(raw).not.toBe(10);
    }
  });

  it('normalizePhone strips non-ASCII digits', () => {
    expect(normalizePhone('९९४५६२१५७८')).toBe('');
  });

  it('normalizeEmail', () => {
    expect(normalizeEmail('  Test@Example.COM ')).toBe('test@example.com');
    expect(normalizeEmail('A+job@X.com')).toBe('a+job@x.com');
    expect(normalizeEmail(' A@b.com ')).toBe('a@b.com');
    expect(normalizeEmail(' A@b.com ')).toBe('a@b.com');
  });

  it('normalizeName', () => {
    expect(normalizeName('  Anne   Marie ')).toBe('Anne Marie');
    expect(normalizeName('O’Brien')).toBe("O'Brien");
    expect(nameValidator({ value: 'O’Brien' } as any)).toBeNull();
  });

  describe('nameValidator', () => {
    const check = (v: string) => nameValidator(new FormControl(v));

    it('accepts letters, marks, space, apostrophe, dot, hyphen', () => {
      for (const ok of ['Anne Marie', 'José', "O'Brien", 'Gupta-Rao', 'J. R. Tolkien', 'राजेश', 'அருண்', 'Zoë']) {
        expect(check(ok)).withContext(ok).toBeNull();
      }
    });

    it('rejects digits, symbols and whitespace-only', () => {
      for (const bad of ['Admin123', 'Bob@x', 'A_B', '   ', '. - \'']) {
        expect(check(bad)).withContext(bad).not.toBeNull();
      }
    });

    it('treats empty as valid (required handles it)', () => {
      expect(check('')).toBeNull();
    });

    it('enforces max 30 chars', () => {
      expect(check('a'.repeat(30))).toBeNull();
      expect(check('a'.repeat(31))).not.toBeNull();
    });
  });
});
