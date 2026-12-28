/**
 * Saves what a download call answered with: the file itself, or for a large one the JSON
 * ``{url, file_name}`` of a short-lived link straight to storage.
 */
export async function saveDownload(blob: Blob, fallbackName: string): Promise<void> {
  const link = document.createElement('a');
  if (blob.type.startsWith('application/json')) {
    const found = JSON.parse(await blob.text());
    link.href = found.url;
    link.download = found.file_name || fallbackName;
  } else {
    link.href = window.URL.createObjectURL(blob);
    link.download = fallbackName;
  }
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  if (link.href.startsWith('blob:')) {
    window.URL.revokeObjectURL(link.href);
  }
}

/** The file name of a candidate export or report, by what was received. */
export function exportFileName(blob: Blob): string {
  if (blob.type.includes('zip')) return 'candidates_export.zip';
  return blob.type.includes('csv') ? 'Candidate_Report.csv' : 'Candidate_Report.xlsx';
}
