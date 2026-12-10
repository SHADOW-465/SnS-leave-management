const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const d = Number(iso.slice(8, 10));
  const m = Number(iso.slice(5, 7)) - 1;
  const y = iso.slice(0, 4);
  return `${d} ${MONTHS[m]} ${y}`;
}

export function formatRange(start: string, end: string): string {
  if (start === end) return formatDate(start);
  return `${formatDate(start)} – ${formatDate(end)}`;
}

export function daysLabel(halfDays: number): string {
  const n = halfDays / 2;
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

/** "1 day", "0.5 day", "2 days" — never "1 days". */
export function dayCount(halfDays: number): string {
  return `${daysLabel(halfDays)} ${halfDays === 2 || halfDays === 1 ? 'day' : 'days'}`;
}

export function initials(name: string): string {
  return name
    .split(' ')
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return formatDate(iso);
  const clean = iso.replace(' ', 'T');
  const [datePart, timePart] = clean.split('T');
  if (!datePart) return iso;
  const d = formatDate(datePart);
  if (!timePart) return d;
  const time = timePart.slice(0, 5);
  return `${d} at ${time}`;
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || isNaN(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return '';
  try {
    const d = new Date(iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z');
    const now = new Date();
    const diffMs = now.getTime() - d.getTime();
    if (isNaN(diffMs)) return formatDateTime(iso);
    const diffSec = Math.floor(diffMs / 1000);
    if (diffSec < 45) return 'Just now';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    const diffDay = Math.floor(diffHr / 24);
    if (diffDay < 7) return `${diffDay}d ago`;
    return formatDate(iso.slice(0, 10));
  } catch {
    return formatDateTime(iso);
  }
}

/** The catch-all department is not a real one: say "No department". */
export function departmentLabel(name: string | null | undefined): string {
  return !name || name.trim().toLowerCase() === 'general' ? 'No department' : name;
}

/** Saves a base64 file the server returned (e.g. the Excel sheet) to the Downloads folder. */
export function downloadBase64(base64: string, filename: string, mime: string): void {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
