import type { Db } from '@sns/database';
import { sanitiseUsername } from './username.js';

/**
 * Some people have no company email yet, so the database holds an internal stand-in
 * (name@example.invalid, or placeholder-…). It is never shown or exported: it reads "not set".
 */
export function isInternalEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const [local = '', domain = ''] = email.trim().toLowerCase().split('@');
  return domain.endsWith('.invalid') || local.startsWith('placeholder');
}

export function visibleEmail(email: string | null | undefined): string | null {
  return email && !isInternalEmail(email) ? email : null;
}

/** A fresh unique stand-in address, for the people who have no email (the column is required). */
export async function uniqueInternalEmail(sqlite: Db, code: string): Promise<string> {
  const base = sanitiseUsername(code) || 'employee';
  for (let n = 1; ; n += 1) {
    const candidate = `${base}${n > 1 ? n : ''}@example.invalid`;
    const taken = await sqlite
      .prepare(
        `SELECT 1 AS x FROM employee WHERE LOWER(work_email) = ?
         UNION SELECT 1 FROM user_account WHERE LOWER(email) = ?`,
      )
      .get(candidate, candidate);
    if (!taken) return candidate;
  }
}
