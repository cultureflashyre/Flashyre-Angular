/// <reference types="google.maps" />
import { FormBuilder } from '@angular/forms';
import { Subject, of, throwError } from 'rxjs';
import { RecruiterWorkflowCandidate } from './recruiter-workflow-candidate.component';

/** The lists are searched, filtered and sorted by the server; the component is created without its constructor. */
describe('RecruiterWorkflowCandidate: server-side lists', () => {
  let c: any;
  let asked: any[];
  const page = (names: string[], count = names.length) =>
    of({ count, results: names.map((first_name, i) => ({ id: i + 1, first_name, kind: 'candidate' })) });
  const shown = () => c.displayCandidates.map((r: any) => r.first_name);

  beforeEach(() => {
    c = Object.create(RecruiterWorkflowCandidate.prototype);
    c.fb = new FormBuilder();
    c.initializeFilterForm();
    Object.assign(c, {
      activeTab: 'sourced', searchQuery: '', currentSort: 'newest', serverSort: 'newest',
      includeSuggested: true, formIdFilter: null, filterUnrated: false, filterOverallRating: '',
      activeCriteriaFilters: [], masterCandidates: [], registeredCandidates: [], displayCandidates: [],
      displayRegisteredCandidates: [], currentPage: 1, shownPage: 1, totalPages: 1,
      registeredPage: 1, registeredTotal: 0, hasRegisteredLoaded: false,
      intakePeople: [], intakeMissingFilter: '', intakeUnverifiedOnly: false, intakePage: 1,
    });
    c.toRow = (p: any) => p;
    c.updateSelectAllState = () => {};
    c.fetchStatistics = () => {};
    asked = [];
    c.candidateService = {
      getPeople: (opts: any) => { asked.push(opts); return page(['Priya', 'Amit']); },
      getKnownSkills: (terms: string[]) => of({ known: terms.filter(t => !['asha', 'sam'].includes(t)) }),
      getRegisteredCandidates: (opts: any) => { asked.push(opts); return of({ count: 31, results: [] }); },
    };
  });

  it('sends the filter panel and A to Z to the server and keeps the order it answers with', () => {
    c.filterForm.patchValue({ name: 'pri', email: 'a@', phone: '98', location: 'Pune', current_ctc: '8' });
    c.currentSort = 'a-z';
    c.loadCandidates(1);
    expect(asked[0]).toEqual(jasmine.objectContaining(
      { name: 'pri', email: 'a@', phone: '98', location: 'Pune', maxCtc: '8', sort: 'a-z' }));
    expect(shown()).toEqual(['Priya', 'Amit']);
  });

  it('a newer search cancels the older one', () => {
    const first = new Subject<any>();
    const second = new Subject<any>();
    const answers = [first, second];
    c.candidateService.getPeople = () => answers.shift();
    c.searchQuery = 'Sharma'; c.loadCandidates(1);
    c.searchQuery = 'Verma'; c.loadCandidates(1);
    second.next({ count: 1, results: [{ first_name: 'Verma' }] });
    first.next({ count: 1, results: [{ first_name: 'Sharma' }] });
    expect(shown()).toEqual(['Verma']);
    expect(c.isSourcedLoading).toBeFalse();
  });

  it('a failed first load is reported as a failure, not as an empty database', () => {
    c.candidateService.getPeople = () => throwError(() => new Error('down'));
    c.loadCandidates(1);
    expect(c.loadError).toBeTrue();
    expect(c.isSourcedLoading).toBeFalse();
  });

  it('a failed page change stays on the page that is shown, and Retry asks for the wanted one', () => {
    c.candidateService.getPeople = () => page(['Priya'], 61);
    c.loadCandidates(1);
    c.candidateService.getPeople = () => throwError(() => new Error('down'));
    c.loadCandidates(2);
    expect(c.currentPage).toBe(1);
    expect(shown()).toEqual(['Priya']);
    c.candidateService.getPeople = (o: any) => { asked.push(o); return page(['Zoya'], 61); };
    c.retryLoad();
    expect(asked[0].page).toBe(2);
    expect(c.loadError).toBeFalse();
    expect(c.currentPage).toBe(2);
  });

  it('Enter turns the searched text into a skill pill and clears the box', () => {
    c.searchQuery = 'python'; c.onSearchEnter();
    c.searchQuery = 'Django'; c.onSearchEnter();
    c.searchQuery = 'PYTHON'; c.onSearchEnter();
    expect(c.searchQuery).toBe('');
    expect(asked[asked.length - 1].skills).toEqual(['python', 'Django']);
    expect(c.getActiveFilterChips().map((x: any) => x.value)).toEqual(['python', 'Django']);
    c.removeFilterChip('skill:python');
    expect(asked[asked.length - 1].skills).toEqual(['Django']);
  });

  it('removing a server-side chip asks the server again', () => {
    c.filterForm.patchValue({ location: 'Pune' });
    c.loadCandidates(1);
    c.removeFilterChip('location');
    expect(asked.length).toBe(2);
    expect(asked[1].location).toBeFalsy();
  });

  it('loads Registered Users a page at a time with the search and filters', () => {
    c.activeTab = 'registered';
    c.searchQuery = 'asha';
    c.filterForm.patchValue({ location: 'Pune' });
    c.loadRegisteredUsers(2);
    expect(asked[0]).toEqual(jasmine.objectContaining({ page: 2, q: 'asha', location: 'Pune' }));
    expect(c.registeredTotal).toBe(31);
    expect(c.registeredPages).toBe(2);
  });

  it('the delayed search that follows Enter does not ask a second time', () => {
    c.searchQuery = 'python';
    c.onSearchEnter();
    c.searchSourced();
    expect(asked.length).toBe(1);
    c.searchQuery = 'asha';
    c.searchSourced();
    expect(asked.length).toBe(2);
  });

  it('Enter on a word that is not a skill keeps it as an ordinary search', () => {
    c.searchQuery = 'asha';
    c.onSearchEnter();
    expect(c.searchQuery).toBe('asha');
    expect(c.skillSearchTerms()).toEqual([]);
    expect(asked.length).toBe(0);   // the delayed search of the typed text does the asking
  });

  it('Enter on a skill and a name makes a pill of the skill only', () => {
    c.searchQuery = 'java, asha';
    c.onSearchEnter();
    expect(c.skillSearchTerms()).toEqual(['java']);
    expect(c.searchQuery).toBe('asha');
  });

  it('an answer that arrives after more typing changes nothing', () => {
    const answer = new Subject<any>();
    c.candidateService.getKnownSkills = () => answer;
    c.searchQuery = 'java';
    c.onSearchEnter();
    c.searchQuery = 'javas';
    answer.next({ known: ['java'] });
    expect(c.searchQuery).toBe('javas');
    expect(c.skillSearchTerms()).toEqual([]);
  });

  it('the Needs info tab sends the search, pills, filters and A to Z to the server', () => {
    c.activeTab = 'needs_info';
    c.searchQuery = 'java';
    c.onSearchEnter();
    c.filterForm.patchValue({ location: 'Pune' });
    c.currentSort = 'a-z';
    c.searchQuery = 'asha';
    c.loadIntake(1);
    expect(asked[asked.length - 1]).toEqual(jasmine.objectContaining(
      { status: 'incomplete', q: 'asha', skills: ['java'], location: 'Pune', sort: 'a-z' }));
  });

  it('a failed Needs info load is reported and Retry asks for the wanted page', () => {
    c.activeTab = 'needs_info';
    c.candidateService.getPeople = () => throwError(() => new Error('down'));
    c.loadIntake(2);
    expect(c.intakeError).toBeTrue();
    c.candidateService.getPeople = (o: any) => { asked.push(o); return page(['Half']); };
    c.retryIntake();
    expect(asked[0].page).toBe(2);
    expect(c.intakeError).toBeFalse();
  });

  it('rating filters apply to Needs info, and select all and delete follow what is shown', () => {
    c.activeTab = 'needs_info';
    c.intakePeople = [{ id: 1, latest_rating_score: 4 }, { id: 2, latest_rating_score: 1 }];
    c.filterOverallRating = '3';
    expect(c.displayIntakePeople.map((p: any) => p.id)).toEqual([1]);
    c.toggleSelectAllIntake({ target: { checked: true } });
    expect(c.intakePeople[1].selected).toBeFalsy();
  });

  it('notes the application form range in Edit only while the number is still the one it came with', () => {
    c.candidateForm = c.fb.group({ current_ctc: ['5'] });
    c.editingCandidateId = 7;
    c.editCtc = { id: 7, value: '5', range: '5 - 8 LPA' };
    expect(c.formCtcRange).toBe('5 - 8 LPA');
    c.candidateForm.patchValue({ current_ctc: 6 });
    expect(c.formCtcRange).toBe('');
    c.candidateForm.patchValue({ current_ctc: 5 });
    c.editingCandidateId = null; // a new candidate, not the one the range belongs to
    expect(c.formCtcRange).toBe('');
  });
});
