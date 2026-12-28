import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { of, throwError } from 'rxjs';

import { PublicApplyComponent } from './public-apply.component';
import { CollectionFormService } from '../../services/collection-form.service';

/** Collection forms test report, 28 December 2026, and the field rules Dev chose. */
describe('PublicApplyComponent: report findings', () => {
  let fixture: ComponentFixture<PublicApplyComponent>;
  let service: jasmine.SpyObj<CollectionFormService>;

  const details = (over: object = {}) => ({
    unique_id: 'u', title: 'Drive', company_name: 'Acme', logo_url: '', require_resume: false,
    is_active: true, state: 'open', created_by_phone: '+919000000001', form_token: 't',
    template_type: 'campus', ...over,
  });

  function open(response = of(details() as any)): PublicApplyComponent {
    service.getPublicFormDetails.and.returnValue(response);
    fixture = TestBed.createComponent(PublicApplyComponent);
    fixture.detectChanges();
    return fixture.componentInstance;
  }

  const page = () => fixture.nativeElement as HTMLElement;

  beforeEach(() => {
    service = jasmine.createSpyObj('CollectionFormService', ['getPublicFormDetails', 'submitPublicForm']);
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, PublicApplyComponent],
      providers: [
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'u' } } } },
        { provide: CollectionFormService, useValue: service },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    });
  });

  function valid(component: PublicApplyComponent, name: string, value: string): boolean {
    const control = component.applyForm.get(name)!;
    control.setValue(value);
    return control.valid;
  }

  it('applies the field rules', () => {
    const c = open();
    const nextYear = new Date().getFullYear() + 7;
    expect(valid(c, 'name', 'A'.repeat(50))).toBeTrue();
    expect(valid(c, 'name', 'A'.repeat(51))).toBeFalse();
    expect(valid(c, 'email', 'a@b')).toBeFalse();
    expect(valid(c, 'email', 'a@b.co')).toBeTrue();
    expect(valid(c, 'phone_number', '1234567890')).toBeFalse();
    expect(valid(c, 'phone_number', '6234567890')).toBeTrue();
    expect(valid(c, 'latest_university', "St. Xavier's College, IIT-Bombay & विश्वविद्यालय 2")).toBeTrue();
    expect(valid(c, 'latest_university', 'Anna University (Guindy)')).toBeFalse();
    expect(valid(c, 'latest_university', 'U'.repeat(256))).toBeFalse();
    expect(valid(c, 'year_of_graduation', '1969')).toBeFalse();
    expect(valid(c, 'year_of_graduation', '1970')).toBeTrue();
    expect(valid(c, 'year_of_graduation', String(nextYear))).toBeFalse();
  });

  it('takes a company name up to 150 characters, brackets and accents included', () => {
    const c = open(of(details({ template_type: 'experienced' }) as any));
    expect(valid(c, 'latest_company', 'L’Oréal India / Tata (TCS) C++')).toBeTrue();
    expect(valid(c, 'latest_company', 'C'.repeat(151))).toBeFalse();
    fixture.detectChanges();
    const options = Array.from(page().querySelectorAll('#current_ctc option'))
      .map(o => (o as HTMLOptionElement).value).filter(Boolean);
    expect(options).toEqual(['Fresher', '0 - 2 LPA', '2 - 5 LPA', '5 - 8 LPA', '8 - 12 LPA', '12+ LPA']);
  });

  it('shows only the reason for a form that takes no applications', () => {
    open(of(details({ state: 'full', created_by_phone: '', form_token: '' }) as any));
    expect(page().querySelector('form')).toBeNull();
    expect(page().textContent).toContain('This form has reached its maximum number of submissions.');
  });

  it('says so when the server cannot be reached', () => {
    open(throwError(() => new HttpErrorResponse({ status: 0 })));
    expect(page().textContent).toContain('Check your internet connection');
  });

  it('announces errors and ties them to their fields', () => {
    const c = open();
    c.onSubmit();
    fixture.detectChanges();
    const name = page().querySelector('#name')!;
    expect(name.getAttribute('aria-invalid')).toBe('true');
    expect(page().querySelector('#' + name.getAttribute('aria-describedby'))!.getAttribute('role')).toBe('alert');
    expect(page().querySelector('main')).not.toBeNull();
  });
});
