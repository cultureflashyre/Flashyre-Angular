import { exportFileName, saveDownload } from './save-download';

describe('saveDownload', () => {
  let clicked: { href: string; download: string }[];

  beforeEach(() => {
    clicked = [];
    spyOn(HTMLAnchorElement.prototype, 'click').and.callFake(function (this: HTMLAnchorElement) {
      clicked.push({ href: this.href, download: this.download });
    });
  });

  it('saves the file it was given', async () => {
    await saveDownload(new Blob(['a'], { type: 'text/csv' }), 'r.csv');
    expect(clicked[0].href.startsWith('blob:')).toBeTrue();
    expect(clicked[0].download).toBe('r.csv');
  });

  it('follows the link sent for a large file', async () => {
    const body = JSON.stringify({ url: 'https://store/big', file_name: 'big.csv' });
    await saveDownload(new Blob([body], { type: 'application/json' }), 'r.csv');
    expect(clicked).toEqual([{ href: 'https://store/big', download: 'big.csv' }]);
  });

  it('names an export by its type', () => {
    expect(exportFileName(new Blob([], { type: 'application/zip' }))).toBe('candidates_export.zip');
    expect(exportFileName(new Blob([], { type: 'text/csv' }))).toBe('Candidate_Report.csv');
  });
});
