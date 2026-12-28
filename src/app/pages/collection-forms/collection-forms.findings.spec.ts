import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { of, throwError } from 'rxjs';

import { CollectionFormsComponent } from './collection-forms.component';
import { CollectionFormService } from '../../services/collection-form.service';
import { AdbRequirementService } from '../../services/adb-requirement.service';

/** Collection forms test report, 28 December 2026: the recruiter must see what failed. */
describe('CollectionFormsComponent: report findings', () => {
  let fixture: ComponentFixture<CollectionFormsComponent>;
  let component: CollectionFormsComponent;
  let service: jasmine.SpyObj<CollectionFormService>;

  const form = { unique_id: 'u', title: 'Drive', require_resume: false, is_active: true, effective_active: true };
  const failure = (status: number, code: string, message: string) =>
    throwError(() => new HttpErrorResponse({ status, error: { error: { code, message } } }));
  const page = () => fixture.nativeElement as HTMLElement;

  beforeEach(() => {
    service = jasmine.createSpyObj('CollectionFormService', ['getForms', 'createForm', 'updateForm', 'deleteForm']);
    service.getForms.and.returnValue(of([form]));
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, CollectionFormsComponent],
      providers: [
        { provide: CollectionFormService, useValue: service },
        { provide: AdbRequirementService, useValue: { getRequirementPicker: () => of([]) } },
        provideRouter([]),
      ],
      schemas: [NO_ERRORS_SCHEMA],
    });
    fixture = TestBed.createComponent(CollectionFormsComponent);
    component = fixture.componentInstance;
  });

  it('does not show "No forms yet" when the list failed to load', () => {
    service.getForms.and.returnValue(failure(500, 'INTERNAL', 'Boom'));
    fixture.detectChanges();
    expect(page().textContent).not.toContain('No forms yet');
    expect(page().querySelector('[role="alert"]')!.textContent).toContain('could not load');
  });

  it('keeps the window open and says why a form was not created', () => {
    service.createForm.and.returnValue(failure(422, 'VALIDATION_ERROR', 'Choose a job from your own list.'));
    fixture.detectChanges();
    component.openCreateModal();
    component.createFormGroup.patchValue({ title: 'Dev [Remote] @ "Acme" & Co 🚀' });
    component.onSubmit();
    fixture.detectChanges();
    expect(service.createForm.calls.mostRecent().args[0].title).toBe('Dev [Remote] @ "Acme" & Co 🚀');
    expect(component.showCreateModal).toBeTrue();
    expect(page().querySelector('.modal [role="alert"]')!.textContent).toContain('Choose a job');
  });

  it('says why a used form cannot be deleted', () => {
    service.deleteForm.and.returnValue(failure(409, 'FORM_HAS_SUBMISSIONS', 'x'));
    fixture.detectChanges();
    component.openDeleteModal(form);
    component.confirmDelete();
    fixture.detectChanges();
    expect(component.showDeleteModal).toBeTrue();
    expect(page().querySelector('.modal [role="alert"]')!.textContent).toContain('Pause it instead');
  });

  it('puts the switch back and says so when pausing failed', () => {
    service.updateForm.and.returnValue(failure(500, 'INTERNAL', 'Boom'));
    fixture.detectChanges();
    const box = page().querySelector('.toggle-chk') as HTMLInputElement;
    expect(box.getAttribute('aria-label')).toContain('Drive');
    box.click();
    fixture.detectChanges();
    expect(box.checked).toBeTrue();
    expect(page().querySelector('[role="alert"]')!.textContent).toContain('Boom');
  });

  it('closes a window with Escape and gives it a dialog role', () => {
    fixture.detectChanges();
    component.openCreateModal();
    fixture.detectChanges();
    expect(page().querySelector('[role="dialog"]')).not.toBeNull();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(component.showCreateModal).toBeFalse();
  });

  it('has no logo box and limits submissions to 100,000', () => {
    fixture.detectChanges();
    component.openCreateModal();
    fixture.detectChanges();
    expect(page().querySelector('#logo-url-input')).toBeNull();
    const max = component.createFormGroup.get('max_submissions')!;
    max.setValue(100001);
    expect(max.valid).toBeFalse();
    max.setValue(100000);
    expect(max.valid).toBeTrue();
  });
});
