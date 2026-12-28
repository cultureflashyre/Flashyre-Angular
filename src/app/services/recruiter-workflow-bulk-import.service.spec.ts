import { TestBed, discardPeriodicTasks, fakeAsync, tick } from '@angular/core/testing';
import { Observable } from 'rxjs';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { RecruiterWorkflowBulkImportService } from './recruiter-workflow-bulk-import.service';
import { environment } from 'src/environments/environment';

describe('RecruiterWorkflowBulkImportService preview API', () => {
  let service: RecruiterWorkflowBulkImportService;
  let http: HttpTestingController;
  const base = environment.apiUrl + 'api/bulk-import/';

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(RecruiterWorkflowBulkImportService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  /** A new file is sent to storage before anything is asked about it. */
  function sendFile(file: File): void {
    http.expectOne(base + 'uploads/').flush({ upload_url: 'https://store/x', content_type: 'text/csv', upload: 't' });
    const put = http.expectOne('https://store/x');
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toBe(file);
    expect(put.request.headers.has('Authorization')).toBeFalse();
    put.flush('');
    http.expectOne(base + 'uploads/complete/').flush({ file_id: 'f1' });
  }

  it('createPreview posts file, mapping JSON and sourcer id as multipart', () => {
    const file = new File(['a'], 'sheet.xlsx');
    service.createPreview(file, { '0': 'first_name' }, '7').subscribe();
    sendFile(file);
    const req = http.expectOne(base + 'previews/');
    expect(req.request.method).toBe('POST');
    const body = req.request.body as FormData;
    expect(body.get('file_id')).toBe('f1');
    expect(body.get('mapping')).toBe('{"0":"first_name"}');
    expect(body.get('sourcer_id')).toBe('7');
    req.flush({ id: 'p1' });
  });

  it('createPreview omits sourcer_id when none is given', () => {
    const sheet = new File(['a'], 's.csv');
    service.createPreview(sheet, {}).subscribe();
    sendFile(sheet);
    const req = http.expectOne(base + 'previews/');
    expect((req.request.body as FormData).has('sourcer_id')).toBeFalse();
    req.flush({});
  });

  it('sends a file only once for the headers and the preview', () => {
    const file = new File(['a'], 's.csv');
    service.previewHeaders(file).subscribe();
    sendFile(file);
    http.expectOne(base + 'preview-headers/').flush({});
    service.createPreview(file, {}, undefined, { sheets: ['A', 'B'] }).subscribe();
    const req = http.expectOne(base + 'previews/');
    expect((req.request.body as FormData).get('sheets')).toBe('["A","B"]');
    req.flush({});
  });

  it('previewHeaders sends only the file by default', () => {
    const sheet = new File(['a'], 's.csv');
    service.previewHeaders(sheet).subscribe();
    sendFile(sheet);
    const req = http.expectOne(base + 'preview-headers/');
    const body = req.request.body as FormData;
    expect(body.has('sheet')).toBeFalse();
    expect(body.has('header_row')).toBeFalse();
    req.flush({});
  });

  it('previewHeaders sends the chosen sheet and header row', () => {
    const sheet = new File(['a'], 's.xlsx');
    service.previewHeaders(sheet, { sheet: 'Candidates', headerRow: 8 }).subscribe();
    sendFile(sheet);
    const req = http.expectOne(base + 'preview-headers/');
    const body = req.request.body as FormData;
    expect(body.get('sheet')).toBe('Candidates');
    expect(body.get('header_row')).toBe('8');
    req.flush({});
  });

  it('createPreview repeats the sheet and header row so it reads the same table', () => {
    const sheet = new File(['a'], 's.xlsx');
    service.createPreview(sheet, { '0': 'email' }, undefined, { sheet: 'Data', headerRow: 3 }).subscribe();
    sendFile(sheet);
    const req = http.expectOne(base + 'previews/');
    const body = req.request.body as FormData;
    expect(body.get('sheet')).toBe('Data');
    expect(body.get('header_row')).toBe('3');
    expect(body.has('sourcer_id')).toBeFalse();
    req.flush({});
  });

  it('getPreviewRows sends page and filter', () => {
    service.getPreviewRows('p1', 2, 'needs_info').subscribe();
    const req = http.expectOne(r => r.url === base + 'previews/p1/rows/');
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('page')).toBe('2');
    expect(req.request.params.get('filter')).toBe('needs_info');
    req.flush({ results: [], count: 0 });
  });

  it('updatePreviewRow patches edits and accepted fixes', () => {
    service.updatePreviewRow('p1', 12, { phone: '9876543210' }, { email: 'a@gmail.com' }).subscribe();
    const req = http.expectOne(base + 'previews/p1/rows/12/');
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ edits: { phone: '9876543210' }, accepted_fixes: { email: 'a@gmail.com' } });
    req.flush({});
  });

  it('updatePreviewRow sends only what was given (empty email withdraws a fix)', () => {
    service.updatePreviewRow('p1', 3, undefined, { email: '' }).subscribe();
    const req = http.expectOne(base + 'previews/p1/rows/3/');
    expect(req.request.body).toEqual({ accepted_fixes: { email: '' } });
    req.flush({});
  });

  it('acceptFixes posts the confidences', () => {
    service.acceptFixes('p1', ['auto', 'likely']).subscribe();
    const req = http.expectOne(base + 'previews/p1/accept-fixes/');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ confidence: ['auto', 'likely'] });
    req.flush({ updated: 2 });
  });

  it('executePreview posts to execute', () => {
    let jobId = '';
    service.executePreview('p1').subscribe(r => (jobId = r.job_id));
    const req = http.expectOne(base + 'previews/p1/execute/');
    expect(req.request.method).toBe('POST');
    req.flush({ success: true, job_id: 'j1', message: 'ok' });
    expect(jobId).toBe('j1');
  });

  it('downloadProblems fetches preview and job CSVs as blobs', () => {
    service.downloadProblems('p1').subscribe();
    const a = http.expectOne(base + 'previews/p1/problems.csv');
    expect(a.request.method).toBe('GET');
    expect(a.request.responseType).toBe('blob');
    a.flush(new Blob(['x']));

    service.downloadProblems('j9', 'job').subscribe();
    const b = http.expectOne(base + 'jobs/j9/problems.csv');
    expect(b.request.responseType).toBe('blob');
    b.flush(new Blob(['x']));
  });

  it('downloadTemplate fetches the xlsx as a blob', () => {
    service.downloadTemplate().subscribe();
    const req = http.expectOne(base + 'template.xlsx');
    expect(req.request.responseType).toBe('blob');
    req.flush(new Blob(['x']));
  });

  const polls = [
    { name: 'batch', start: () => service.pollBatchProgress('b1'), url: 'batch/b1/', first: 0,
      running: { status: 'PROCESSING' }, done: { status: 'COMPLETED' } },
    { name: 'resume batch', start: () => service.pollResumeBatchProgress('r1'), url: 'resume/batch/r1/', first: 0,
      running: { status: 'PROCESSING' }, done: { status: 'COMPLETED' } },
    { name: 'preview', start: () => service.pollPreview('p1'), url: 'previews/p1/', first: 2000,
      running: { status: 'reading' }, done: { status: 'ready' } },
  ];
  const isStatus = (url: string) => (r: { url: string }) => r.url.endsWith(url);
  const fail = { status: 500, statusText: 'Server Error' };

  for (const poll of polls) {
    it(`keeps waiting for a slow ${poll.name} status reply`, fakeAsync(() => {
      const seen: string[] = [];
      (poll.start() as Observable<{ status: string }>).subscribe(v => seen.push(v.status));
      tick(poll.first);
      const req = http.expectOne(isStatus(poll.url));
      tick(6000);
      http.expectNone(isStatus(poll.url));
      expect(req.cancelled).toBeFalse();
      req.flush(poll.done);
      tick(2000);
      expect(seen).toEqual([poll.done.status]);
      discardPeriodicTasks();
    }));

    it(`asks again after a failed ${poll.name} status reply, and gives up only after several`, fakeAsync(() => {
      let error: unknown = null;
      const seen: string[] = [];
      (poll.start() as Observable<{ status: string }>).subscribe({ next: v => seen.push(v.status), error: e => error = e });
      tick(poll.first);
      http.expectOne(isStatus(poll.url)).flush('', fail);
      tick(2000 + poll.first);
      http.expectOne(isStatus(poll.url)).flush(poll.running);
      for (let i = 0; i < 5; i++) {
        tick(i === 0 ? 2000 : 2000 + poll.first);
        http.expectOne(isStatus(poll.url)).flush('', fail);
        expect(error).toBeNull();
      }
      tick(2000 + poll.first);
      http.expectOne(isStatus(poll.url)).flush('', fail);
      expect(error).not.toBeNull();
      expect(seen).toEqual([poll.running.status]);
      discardPeriodicTasks();
    }));
  }

  it('asks for my approval requests once when two callers want them together', () => {
    const got: number[] = [];
    service.getMyApprovalRequests().subscribe(r => got.push(r.length));
    service.getMyApprovalRequests().subscribe(r => got.push(r.length));
    http.expectOne(base + 'report/approval-requests/my-requests/').flush([]);
    expect(got).toEqual([0, 0]);
    service.getMyApprovalRequests().subscribe();
    http.expectOne(base + 'report/approval-requests/my-requests/').flush([]);
  });

  it('does not answer with a list asked for before a new report was requested', () => {
    service.getMyApprovalRequests().subscribe();
    service.generateReport({} as any).subscribe();
    http.expectOne(base + 'report/generate/').flush(new Blob(), { status: 202, statusText: 'Accepted' });
    service.getMyApprovalRequests().subscribe();
    const lists = http.match(base + 'report/approval-requests/my-requests/');
    expect(lists.length).toBe(2);
    lists.forEach(l => l.flush([]));
  });
});

