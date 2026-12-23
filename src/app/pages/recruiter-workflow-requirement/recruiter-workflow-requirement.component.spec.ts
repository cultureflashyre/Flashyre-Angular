import { of, Subject, throwError } from 'rxjs';
import { RecruiterWorkflowRequirement as Page } from './recruiter-workflow-requirement.component';

// The list rows are compact, so viewing or editing one has to fetch it first.
describe('RecruiterWorkflowRequirement: full details', () => {
  const row = { id: 7, job_role: 'Engineer', assigned_users: [] };
  const full = { ...row, job_description: 'Ledgers', location_details: [] };
  let page: any;
  let service: jasmine.SpyObj<any>;

  beforeEach(() => {
    service = jasmine.createSpyObj('AdbRequirementService', ['getRequirement']);
    page = Object.create(Page.prototype);
    page.adbService = service;
    page.showDetailsModal = false;
    spyOn(page, 'triggerAlert');
  });

  it('opens the details only with the fetched requirement', () => {
    const answer = new Subject<any>();
    service.getRequirement.and.returnValue(answer);
    page.openRequirementDetails(row);
    expect(page.showDetailsModal).toBeFalse();
    answer.next(full);
    expect(page.selectedReqDetails).toEqual(full);
    expect(page.showDetailsModal).toBeTrue();
  });

  it('opens nothing and says so when the fetch fails, so an edit cannot save an empty description', () => {
    service.getRequirement.and.returnValue(throwError(() => ({ status: 500 })));
    spyOn(page, 'openEditForm');
    page.isSuperUser = true;
    page.onEdit(row);
    page.openRequirementDetails(row);
    expect(page.openEditForm).not.toHaveBeenCalled();
    expect(page.showDetailsModal).toBeFalse();
    expect(page.triggerAlert).toHaveBeenCalledTimes(2);
  });

  it('keeps only the latest request', () => {
    const first = new Subject<any>();
    service.getRequirement.and.returnValues(first, of({ ...full, id: 8 }));
    page.openRequirementDetails(row);
    page.openRequirementDetails({ ...row, id: 8 });
    first.next(full);
    expect(page.selectedReqDetails.id).toBe(8);
  });

  it('does not fetch again for an open requirement that already has everything', () => {
    spyOn(page, 'openEditForm');
    page.isSuperUser = true;
    page.onEdit(full);
    expect(service.getRequirement).not.toHaveBeenCalled();
    expect(page.openEditForm).toHaveBeenCalledWith(full);
  });
});
