// Display helpers shared by the job list cards and the job detail panel.

const toNumber = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Salary is stored in LPA (INR), e.g. "₹6 - 12 LPA". Returns null when the job has no salary. */
export function salaryText(job: any): string | null {
  const min = toNumber(job?.min_budget);
  const max = toNumber(job?.max_budget);
  if (min && max && min !== max) return `₹${min} - ${max} LPA`;
  const one = max ?? min;
  return one ? `₹${one} LPA` : null;
}

export function experienceText(job: any): string | null {
  const min = job?.total_experience_min;
  const max = job?.total_experience_max;
  if (min == null && max == null) return null;
  if (max == null || max === min) return `${min} yrs`;
  return `${min ?? 0}-${max} yrs`;
}

/** Job locations as a list; the API may send a comma-joined string, or a list of strings or {name} objects. */
export function jobLocations(job: any): string[] {
  const loc = job?.location;
  const list = Array.isArray(loc) ? loc : loc ? [loc] : [];
  return list
    .flatMap((l: any) => String(typeof l === 'object' ? l?.name ?? '' : l).split(','))
    .map(l => l.trim())
    .filter(Boolean);
}

/** Skill names; the API may send a list, or {primary, secondary} lists of strings or {skill} objects. */
export function jobSkills(job: any): string[] {
  const raw = job?.skills;
  if (!raw) return [];
  const items: any[] = Array.isArray(raw) ? raw : [...(raw.primary || []), ...(raw.secondary || [])];
  return items.map(s => (typeof s === 'string' ? s : s?.skill || s?.name)).filter(Boolean);
}

export function postedText(dateStr: string | null | undefined): string | null {
  if (!dateStr) return null;
  const days = Math.floor((Date.now() - new Date(dateStr).getTime()) / 86400000);
  if (isNaN(days)) return null;
  if (days <= 0) return 'Today';
  if (days === 1) return '1 day ago';
  if (days < 7) return `${days} days ago`;
  const weeks = Math.floor(days / 7);
  return weeks < 5 ? `${weeks} week${weeks > 1 ? 's' : ''} ago` : `${Math.floor(days / 30)} month${days >= 60 ? 's' : ''} ago`;
}
