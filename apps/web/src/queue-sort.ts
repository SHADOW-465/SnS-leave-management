/** Whole days since a request was sent. SQLite gives "YYYY-MM-DD HH:MM:SS" in UTC. */
export function daysWaiting(iso: string | null | undefined, now: Date = new Date()): number | null {
  if (!iso) return null;
  const d = new Date(iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`);
  const ms = now.getTime() - d.getTime();
  if (Number.isNaN(ms)) return null;
  return Math.max(0, Math.floor(ms / 86_400_000));
}

export function waitingLabel(days: number | null): string {
  if (days === null) return '';
  if (days === 0) return 'Sent today';
  if (days === 1) return 'Waiting 1 day';
  return `Waiting ${days} days`;
}

export type QueueSort = 'oldest' | 'newest' | 'start';

type Sortable = { submitted_at?: string | null; created_at?: string | null; start_date: string };

const sentAt = (r: Sortable) => r.submitted_at || r.created_at || '';

/** Sorts a copy; ties keep the server's order. */
export function sortRequests<T extends Sortable>(rows: T[], mode: QueueSort): T[] {
  const copy = [...rows];
  if (mode === 'oldest') copy.sort((a, b) => sentAt(a).localeCompare(sentAt(b)));
  else if (mode === 'newest') copy.sort((a, b) => sentAt(b).localeCompare(sentAt(a)));
  else copy.sort((a, b) => a.start_date.localeCompare(b.start_date));
  return copy;
}
