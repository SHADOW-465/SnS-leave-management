import type { Db } from '@sns/database';

export function sanitiseUsername(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '');
  return cleaned.slice(0, 40);
}

export async function uniqueUsername(
  sqlite: Db,
  desired: string,
  exceptUserId?: string,
): Promise<string> {
  let base = sanitiseUsername(desired);
  if (base.length < 2) base = 'user';
  let candidate = base;
  let n = 2;
  for (;;) {
    const taken = exceptUserId
      ? await sqlite
          .prepare(`SELECT id FROM user_account WHERE LOWER(username) = LOWER(?) AND id != ?`)
          .get(candidate, exceptUserId)
      : await sqlite
          .prepare(`SELECT id FROM user_account WHERE LOWER(username) = LOWER(?)`)
          .get(candidate);
    if (!taken) return candidate;
    candidate = `${base.slice(0, 32)}${n}`;
    n += 1;
    if (n > 500) return `${base.slice(0, 24)}${Date.now().toString(36)}`;
  }
}

/**
 * When an employee ID changes, the sign-in name follows it only if it was derived from the old
 * ID (not hand-picked) and the person has not settled in yet (never signed in, or still on the
 * temporary password). Anyone else keeps their username: signing in with the new ID still works.
 */
export async function syncUsernameToCode(
  sqlite: Db,
  employeeId: string,
  oldCode: string,
  newCode: string,
): Promise<{ username: string; synced: boolean; note: string | null }> {
  const acct = (await sqlite
    .prepare(
      `SELECT id, username, last_login_at AS "lastLoginAt", must_change_password AS must
         FROM user_account WHERE employee_id = ?`,
    )
    .get(employeeId)) as
    | { id: string; username: string | null; lastLoginAt: string | null; must: number }
    | undefined;
  if (!acct?.username || oldCode === newCode) return { username: acct?.username ?? '', synced: false, note: null };
  const derived = sanitiseUsername(acct.username) === sanitiseUsername(oldCode);
  const settled = acct.lastLoginAt != null && Number(acct.must) !== 1;
  if (!derived || settled) {
    return {
      username: acct.username,
      synced: false,
      note: `Username stays ${acct.username}; they can also sign in with the new employee ID ${newCode}.`,
    };
  }
  const username = await uniqueUsername(sqlite, newCode, acct.id);
  await sqlite.prepare(`UPDATE user_account SET username = ? WHERE id = ?`).run(username, acct.id);
  return { username, synced: true, note: null };
}
