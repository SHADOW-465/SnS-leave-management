import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { openDatabase, type Db } from '@sns/database';
import { verifyPassword } from '@sns/auth';
import { loadConfig } from '@sns/config';
import { buildApp } from './app.js';
import type { FastifyInstance } from 'fastify';

const opened: { sqlite: Db; dir: string }[] = [];
const ADMIN = { email: 'admin@example.invalid', password: 'ChangeMe_admin_1' };
const HR = { email: 'anitha@sns.test', password: 'ChangeMe_demo_1' };
const STAFF = { email: 'vijay@sns.test', password: 'ChangeMe_demo_1' };
const TEMP = 'Simonandsons123';

async function boot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leaveos-logins-'));
  const sqlite = await openDatabase(path.join(dir, 'app.db'));
  opened.push({ sqlite, dir });
  const app = await buildApp(loadConfig({ LEAVEOS_DATA_DIR: dir, LEAVEOS_ENV: 'test' }), sqlite);
  await app.ready();
  await app.inject({
    method: 'POST',
    url: '/api/v1/setup',
    payload: {
      companyName: 'Test Co',
      timezone: 'UTC',
      leaveYearStartMonth: 1,
      leaveYearStartDay: 1,
      adminName: 'Ada Example',
      adminEmail: ADMIN.email,
      adminPassword: ADMIN.password,
      loadSampleData: true,
    },
  });
  return { app, sqlite };
}

async function signIn(app: FastifyInstance, who: { email: string; password: string }) {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: who });
  const raw = res.headers['set-cookie'];
  const header = (Array.isArray(raw) ? raw : [String(raw ?? '')]).map((c) => c.split(';')[0]).join('; ');
  return { cookie: header, 'x-csrf-token': /leaveos\.csrf=([^;]*)/.exec(header)?.[1] ?? '' };
}

/** Removes the sign-ins of the named sample people so they can be given one in bulk. */
async function stripLogins(sqlite: Db, emails: string[]) {
  const ids: string[] = [];
  for (const email of emails) {
    const u = (await sqlite
      .prepare(`SELECT id, employee_id AS e FROM user_account WHERE email = ?`)
      .get(email)) as { id: string; e: string };
    for (const t of ['session', 'user_role', 'password_history']) {
      await sqlite.prepare(`DELETE FROM ${t} WHERE user_account_id = ?`).run(u.id);
    }
    await sqlite.prepare(`DELETE FROM user_account WHERE id = ?`).run(u.id);
    ids.push(u.e);
  }
  return ids;
}

const count = async (sqlite: Db, table: string) =>
  Number(((await sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()) as { n: number }).n);

afterEach(async () => {
  vi.restoreAllMocks();
  for (const item of opened.splice(0)) {
    try {
      await item.sqlite.close();
    } catch {
      /* already closed */
    }
    fs.rmSync(item.dir, { recursive: true, force: true });
  }
});

describe('bulk create logins', () => {
  it('creates only for selected active people without a login, with the right flags and role', async () => {
    const { app, sqlite } = await boot();
    const [a, b, c] = await stripLogins(sqlite, ['john@sns.test', 'david@sns.test', 'ramesh@sns.test']);
    await sqlite.prepare(`UPDATE employee SET status = 'exited' WHERE id = ?`).run(c);
    const vijay = (await sqlite
      .prepare(`SELECT employee_id AS e FROM user_account WHERE email = ?`)
      .get(STAFF.email)) as { e: string };
    const admin = await signIn(app, ADMIN);
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/logins/bulk',
      headers: admin,
      payload: { employeeIds: [a, b, c, vijay.e, 'does-not-exist'], temporaryPassword: TEMP },
    });
    expect(res.statusCode).toBe(200);
    const data = res.json().data;
    expect(data.created.map((x: { employeeId: string }) => x.employeeId).sort()).toEqual([a, b].sort());
    const reasons = Object.fromEntries(
      data.skipped.map((s: { employeeId: string; reason: string }) => [s.employeeId, s.reason]),
    );
    expect(reasons[c!]).toMatch(/left the company/);
    expect(reasons[vijay.e]).toMatch(/Already has a login/);
    expect(reasons['does-not-exist']).toMatch(/not found/);

    const rows = (await sqlite
      .prepare(
        `SELECT id, username, password_hash AS hash, must_change_password AS must FROM user_account WHERE employee_id IN (?, ?)`,
      )
      .all(a, b)) as { id: string; username: string; hash: string; must: number }[];
    expect(rows).toHaveLength(2);
    for (const r of rows) {
      expect(r.must).toBe(1);
      expect(await verifyPassword(r.hash, TEMP)).toBe(true);
      expect(r.hash).not.toContain(TEMP);
      const roles = (await sqlite
        .prepare(`SELECT r.code FROM user_role ur JOIN role r ON r.id = ur.role_id WHERE ur.user_account_id = ?`)
        .all(r.id)) as { code: string }[];
      expect(roles.map((x) => x.code)).toEqual(['employee']);
    }
    expect(rows[0]!.hash).not.toBe(rows[1]!.hash); // individual salts
    expect(rows.map((r) => r.username).sort()).toEqual(['sns-1002', 'sns-1003']);
    // the skipped, exited person got nothing
    expect(await sqlite.prepare(`SELECT 1 AS x FROM user_account WHERE employee_id = ?`).get(c)).toBeUndefined();
    await app.close();
  });

  it('returns a workbook with the password only for the new accounts, and stores no plaintext anywhere', async () => {
    const { app, sqlite } = await boot();
    const [a] = await stripLogins(sqlite, ['john@sns.test']);
    const admin = await signIn(app, ADMIN);
    const logged: string[] = [];
    const grab = (chunk: unknown) => {
      logged.push(String(chunk));
      return true;
    };
    vi.spyOn(process.stdout, 'write').mockImplementation(grab as never);
    vi.spyOn(process.stderr, 'write').mockImplementation(grab as never);
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/logins/bulk',
      headers: admin,
      payload: { employeeIds: [a], temporaryPassword: TEMP },
    });
    vi.restoreAllMocks();
    expect(res.statusCode).toBe(200);
    // never echoed as JSON field and never logged
    expect(Object.keys(res.json().data).sort()).toEqual(['created', 'filename', 'skipped', 'workbookBase64']);
    expect(logged.join('')).not.toContain(TEMP);

    const wb = XLSX.read(Buffer.from(res.json().data.workbookBase64, 'base64'), { type: 'buffer' });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets.Logins!, { header: 1 }) as string[][];
    expect(rows[0]).toEqual([
      'Employee Code',
      'Name',
      'Department',
      'Reporting Officer',
      'Login ID',
      'Temporary Password',
      'Account Status',
    ]);
    expect(rows[1]![4]).toBe('sns-1003');
    expect(rows[1]![5]).toBe(TEMP);
    const flat = rows.flat().join('|');
    expect(flat).toContain('https://sns-leave-os.vercel.app');
    expect(flat).toContain('Please change your password after first sign-in');

    // no TEXT column of any table holds the plaintext
    const tables = (await sqlite
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`)
      .all()) as { name: string }[];
    for (const { name } of tables) {
      const all = (await sqlite.prepare(`SELECT * FROM "${name}"`).all()) as Record<string, unknown>[];
      expect(JSON.stringify(all), `table ${name}`).not.toContain(TEMP);
    }
    await app.close();
  });

  it('applies the password policy and says why', async () => {
    const { app, sqlite } = await boot();
    const [a] = await stripLogins(sqlite, ['john@sns.test']);
    const admin = await signIn(app, ADMIN);
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/logins/bulk',
      headers: admin,
      payload: { employeeIds: [a], temporaryPassword: 'short' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.body).toContain('at least 12 characters');
    expect(await sqlite.prepare(`SELECT 1 AS x FROM user_account WHERE employee_id = ?`).get(a)).toBeUndefined();
    await app.close();
  });

  it('rolls back everything when one insert fails', async () => {
    const { app, sqlite } = await boot();
    const ids = await stripLogins(sqlite, ['john@sns.test', 'david@sns.test', 'ramesh@sns.test']);
    const admin = await signIn(app, ADMIN);
    const third = (await sqlite.prepare(`SELECT employee_code AS c FROM employee WHERE id = ?`).get(ids[2])) as { c: string };
    await sqlite.exec(
      `CREATE TRIGGER boom BEFORE INSERT ON user_role
       WHEN (SELECT username FROM user_account WHERE id = NEW.user_account_id) = '${third.c.toLowerCase()}'
       BEGIN SELECT RAISE(ABORT, 'boom'); END`,
    );
    const before = {
      users: await count(sqlite, 'user_account'),
      roles: await count(sqlite, 'user_role'),
      audit: await count(sqlite, 'audit_event'),
    };
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/logins/bulk',
      headers: admin,
      payload: { employeeIds: ids, temporaryPassword: TEMP },
    });
    expect(res.statusCode).toBeGreaterThanOrEqual(500);
    expect({
      users: await count(sqlite, 'user_account'),
      roles: await count(sqlite, 'user_role'),
      audit: await count(sqlite, 'audit_event'),
    }).toEqual(before);
    await app.close();
  });

  it('is refused for staff on every route, and open to HR', async () => {
    const { app } = await boot();
    const staff = await signIn(app, STAFF);
    const calls: [string, string, unknown?][] = [
      ['GET', '/api/v1/admin/logins'],
      ['GET', '/api/v1/admin/logins/export.xlsx'],
      ['POST', '/api/v1/admin/logins/bulk', { employeeIds: ['abc'], temporaryPassword: TEMP }],
      ['POST', '/api/v1/admin/logins/abc/reset', { temporaryPassword: TEMP }],
      ['GET', '/api/v1/admin/employee-codes/preview'],
      [
        'POST',
        '/api/v1/admin/employee-codes/assign',
        { items: [{ employeeId: 'abc', code: 'SnS900', expectedVersion: 1 }] },
      ],
    ];
    for (const [method, url, payload] of calls) {
      const res = await app.inject({ method: method as 'GET', url, headers: staff, payload: payload as never });
      expect(res.statusCode, `${method} ${url}`).toBe(403);
    }
    const hr = await signIn(app, HR);
    expect((await app.inject({ method: 'GET', url: '/api/v1/admin/logins', headers: hr })).statusCode).toBe(200);
    await app.close();
  });
});

describe('logins list, export and reset', () => {
  it('lists active people, hides internal emails, and exports without passwords', async () => {
    const { app, sqlite } = await boot();
    const admin = await signIn(app, ADMIN);
    const [a] = await stripLogins(sqlite, ['john@sns.test']);
    await sqlite.prepare(`UPDATE employee SET work_email = 'x78@example.invalid' WHERE id = ?`).run(a);
    const list = (await app.inject({ method: 'GET', url: '/api/v1/admin/logins', headers: admin })).json().data;
    const john = list.employees.find((e: { employeeId: string }) => e.employeeId === a);
    expect(john.login).toBeNull();
    expect(john.workEmail).toBeNull();
    expect(JSON.stringify(list)).not.toContain('example.invalid');
    const exp = await app.inject({ method: 'GET', url: '/api/v1/admin/logins/export.xlsx', headers: admin });
    expect(exp.statusCode).toBe(200);
    const wb = XLSX.read(exp.rawPayload, { type: 'buffer' });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets.Logins!, { header: 1 }) as string[][];
    expect(rows[0]).not.toContain('Temporary Password');
    expect(rows.flat().join('|')).toContain('No login');
    await app.close();
  });

  it('reset sets a temp password, forces a change, signs the person out; HR cannot reset an admin', async () => {
    const { app, sqlite } = await boot();
    const admin = await signIn(app, ADMIN);
    const vijay = await signIn(app, STAFF);
    const emp = (await sqlite
      .prepare(`SELECT employee_id AS e FROM user_account WHERE email = ?`)
      .get(STAFF.email)) as { e: string };
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/logins/${emp.e}/reset`,
      headers: admin,
      payload: { temporaryPassword: TEMP },
    });
    expect(res.statusCode).toBe(200);
    const row = (await sqlite
      .prepare(`SELECT password_hash AS h, must_change_password AS m FROM user_account WHERE email = ?`)
      .get(STAFF.email)) as { h: string; m: number };
    expect(row.m).toBe(1);
    expect(await verifyPassword(row.h, TEMP)).toBe(true);
    expect((await app.inject({ method: 'GET', url: '/api/v1/me', headers: vijay })).statusCode).toBe(401);

    const adminEmp = (await sqlite
      .prepare(`SELECT employee_id AS e FROM user_account WHERE email = ?`)
      .get(ADMIN.email)) as { e: string | null };
    if (adminEmp.e) {
      const hr = await signIn(app, HR);
      const denied = await app.inject({
        method: 'POST',
        url: `/api/v1/admin/logins/${adminEmp.e}/reset`,
        headers: hr,
        payload: { temporaryPassword: TEMP },
      });
      expect(denied.statusCode).toBe(403);
    }
    await app.close();
  });

  it('an account made in bulk must change its password before anything else', async () => {
    const { app, sqlite } = await boot();
    const [a] = await stripLogins(sqlite, ['john@sns.test']);
    const admin = await signIn(app, ADMIN);
    await app.inject({
      method: 'POST',
      url: '/api/v1/admin/logins/bulk',
      headers: admin,
      payload: { employeeIds: [a], temporaryPassword: TEMP },
    });
    const john = await signIn(app, { email: 'sns-1003', password: TEMP });
    const me = await app.inject({ method: 'GET', url: '/api/v1/me', headers: john });
    expect(me.json().data.mustChangePassword).toBe(true);
    const blocked = await app.inject({ method: 'GET', url: '/api/v1/leave-requests', headers: john });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    const changed = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/password',
      headers: john,
      payload: { currentPassword: TEMP, newPassword: 'A-brand-new-password-9' },
    });
    expect(changed.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/v1/leave-requests', headers: john })).statusCode).toBe(200);
    const flag = (await sqlite
      .prepare(`SELECT must_change_password AS m FROM user_account WHERE employee_id = ?`)
      .get(a)) as { m: number };
    expect(flag.m).toBe(0);
    await app.close();
  });
});

describe('assign employee IDs', () => {
  async function withPlaceholders() {
    const { app, sqlite } = await boot();
    const admin = await signIn(app, ADMIN);
    const [a, b] = await stripLogins(sqlite, ['john@sns.test', 'david@sns.test']);
    await sqlite.prepare(`UPDATE employee SET employee_code = 'PLACEHOLDER-ANAND' WHERE id = ?`).run(a);
    await sqlite.prepare(`UPDATE employee SET employee_code = 'PLACEHOLDER-VIJAY' WHERE id = ?`).run(b);
    return { app, sqlite, admin, a: a!, b: b! };
  }

  it('previews sequential codes, hides placeholders in the list, and assigns in one transaction', async () => {
    const { app, sqlite, admin, a, b } = await withPlaceholders();
    const list = (await app.inject({ method: 'GET', url: '/api/v1/admin/logins', headers: admin })).json().data;
    expect(JSON.stringify(list).toLowerCase()).not.toContain('placeholder');
    expect(list.nonStandardCodeCount).toBe(2);
    const prev = (await app.inject({ method: 'GET', url: '/api/v1/admin/employee-codes/preview', headers: admin })).json().data;
    expect(prev.items).toHaveLength(2);
    expect(prev.items[0].proposedCode).toMatch(/^SNS-10\d\d$/);
    const items = prev.items.map((i: { employeeId: string; version: number; proposedCode: string }) => ({
      employeeId: i.employeeId,
      code: i.proposedCode,
      expectedVersion: i.version,
    }));
    // a duplicate inside the batch writes nothing
    const dup = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/employee-codes/assign',
      headers: admin,
      payload: { items: [items[0], { ...items[1], code: items[0].code }] },
    });
    expect(dup.statusCode).toBe(409);
    expect(
      ((await sqlite.prepare(`SELECT employee_code AS c FROM employee WHERE id = ?`).get(a)) as { c: string }).c,
    ).toBe('PLACEHOLDER-ANAND');
    const ok = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/employee-codes/assign',
      headers: admin,
      payload: { items },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().data.updated).toBe(2);
    const codes = (await sqlite
      .prepare(`SELECT employee_code AS c FROM employee WHERE id IN (?, ?)`)
      .all(a, b)) as { c: string }[];
    expect(codes.map((c) => c.c).sort()).toEqual(items.map((i: { code: string }) => i.code).sort());
    await app.close();
  });

  it('cannot give someone a placeholder-style code', async () => {
    const { app, admin, a } = await withPlaceholders();
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/employee-codes/assign',
      headers: admin,
      payload: { items: [{ employeeId: a, code: 'Placeholder-9', expectedVersion: 1 }] },
    });
    expect(res.statusCode).toBe(400);
    await app.close();
  });
});

describe('username follows the employee ID only when safe', () => {
  it('syncs for a never-signed-in derived username, keeps it otherwise', async () => {
    const { app, sqlite } = await boot();
    const admin = await signIn(app, ADMIN);
    const [a, b, c] = await stripLogins(sqlite, ['john@sns.test', 'david@sns.test', 'ramesh@sns.test']);
    await app.inject({
      method: 'POST',
      url: '/api/v1/admin/logins/bulk',
      headers: admin,
      payload: { employeeIds: [a, b, c], temporaryPassword: TEMP },
    });
    // b has settled in (signed in and changed password); c's username was hand-picked
    await sqlite
      .prepare(`UPDATE user_account SET last_login_at = ?, must_change_password = 0 WHERE employee_id = ?`)
      .run(new Date().toISOString(), b);
    await sqlite.prepare(`UPDATE user_account SET username = 'ramesh.k' WHERE employee_id = ?`).run(c);
    const names = async () =>
      Object.fromEntries(
        ((await sqlite
          .prepare(`SELECT employee_id AS e, username AS u FROM user_account WHERE employee_id IN (?, ?, ?)`)
          .all(a, b, c)) as { e: string; u: string }[]).map((r) => [r.e, r.u]),
      );
    const { syncUsernameToCode } = await import('./username.js');
    await sqlite.prepare(`UPDATE employee SET employee_code = 'SNS-1003' WHERE id = ?`).run(a);
    await sqlite.prepare(`UPDATE user_account SET username = 'sns-1003' WHERE employee_id = ?`).run(a);
    await sqlite.prepare(`UPDATE user_account SET username = 'sns-1002' WHERE employee_id = ?`).run(b);
    expect((await syncUsernameToCode(sqlite, a!, 'SNS-1003', 'SnS901')).synced).toBe(true);
    const kept = await syncUsernameToCode(sqlite, b!, 'SNS-1002', 'SnS902');
    expect(kept.synced).toBe(false);
    expect(kept.note).toMatch(/Username stays sns-1002/);
    expect((await syncUsernameToCode(sqlite, c!, 'SNS-1004', 'SnS903')).synced).toBe(false);
    const n = await names();
    expect(n[a!]).toBe('sns901');
    expect(n[b!]).toBe('sns-1002');
    expect(n[c!]).toBe('ramesh.k');
    await app.close();
  });
});

describe('Remove deactivates, never deletes', () => {
  it('keeps the employee row and disables the account', async () => {
    const { app, sqlite } = await boot();
    const admin = await signIn(app, ADMIN);
    const emp = (await sqlite
      .prepare(`SELECT e.id, e.version FROM employee e JOIN user_account ua ON ua.employee_id = e.id WHERE ua.email = ?`)
      .get(STAFF.email)) as { id: string; version: number };
    const before = await count(sqlite, 'employee');
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/employees/${emp.id}/deactivate`,
      headers: admin,
      payload: { reason: 'Left', exitedOn: '2026-01-01', expectedVersion: emp.version },
    });
    expect(res.statusCode).toBeLessThan(300);
    expect(await count(sqlite, 'employee')).toBe(before);
    const row = (await sqlite
      .prepare(`SELECT e.status AS s, ua.is_disabled AS d FROM employee e JOIN user_account ua ON ua.employee_id = e.id WHERE e.id = ?`)
      .get(emp.id)) as { s: string; d: number };
    expect(row).toEqual({ s: 'exited', d: 1 });
    await app.close();
  });
});
