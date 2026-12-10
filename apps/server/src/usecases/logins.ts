import * as XLSX from 'xlsx';
import { hashPassword } from '@sns/auth';
import { withTx } from '@sns/database';
import { DomainError, newId } from '@sns/domain';
import { authorizeAction, requirePrincipal, type RequestContext } from '../ctx.js';
import { displayCode, isNonStandardCode, proposeCodes } from '../employee-code.js';
import { visibleEmail } from '../internal-email.js';
import { syncUsernameToCode, uniqueUsername } from '../username.js';
import { setEmployeeTemporaryPassword } from './auth.js';
import { audit } from './leave.js';

const APP_URL = 'https://sns-leave-os.vercel.app';
const NOT_ASSIGNED = 'Not assigned';
const NO_DEPARTMENT = 'No department';

/** The catch-all department is not a real one: show it as "No department". */
export function displayDepartment(name: string | null | undefined): string | null {
  return !name || name.trim().toLowerCase() === 'general' ? null : name;
}

interface EmployeeRow {
  employeeId: string;
  code: string;
  name: string;
  status: string;
  version: number;
  workEmail: string;
  departmentId: string;
  departmentName: string | null;
  officer: string | null;
  userId: string | null;
  username: string | null;
  isDisabled: number | null;
  mustChange: number | null;
  lastLoginAt: string | null;
  isAdmin: number | null;
}

async function loadEmployees(ctx: RequestContext): Promise<EmployeeRow[]> {
  return (await ctx.sqlite
    .prepare(
      `SELECT e.id AS "employeeId", e.employee_code AS code,
              e.first_name || ' ' || e.last_name AS name, e.status, e.version,
              e.work_email AS "workEmail", e.department_id AS "departmentId",
              d.name AS "departmentName",
              m.first_name || ' ' || m.last_name AS officer,
              ua.id AS "userId", ua.username, ua.is_disabled AS "isDisabled",
              ua.must_change_password AS "mustChange", ua.last_login_at AS "lastLoginAt",
              (SELECT 1 FROM user_role ur JOIN role r ON r.id = ur.role_id
                WHERE ur.user_account_id = ua.id AND r.code = 'admin') AS "isAdmin"
         FROM employee e
         LEFT JOIN department d ON d.id = e.department_id
         LEFT JOIN employee m ON m.id = e.manager_employee_id
         LEFT JOIN user_account ua ON ua.employee_id = e.id
        ORDER BY e.first_name, e.last_name`,
    )
    .all()) as EmployeeRow[];
}

type LoginState = 'active' | 'must_change' | 'disabled';
function stateOf(r: EmployeeRow): LoginState {
  if (Number(r.isDisabled) === 1) return 'disabled';
  return Number(r.mustChange) === 1 ? 'must_change' : 'active';
}
const STATE_LABEL: Record<LoginState | 'none', string> = {
  none: 'No login',
  active: 'Has login',
  must_change: 'Must change password',
  disabled: 'Login disabled',
};

export async function listLogins(ctx: RequestContext) {
  await authorizeAction(ctx, 'user.account.create', null);
  const all = await loadEmployees(ctx);
  const active = all.filter((r) => r.status !== 'exited');
  const departments = (await ctx.sqlite
    .prepare(`SELECT id, name FROM department ORDER BY name`)
    .all()) as { id: string; name: string }[];
  return {
    employees: active.map((r) => ({
      employeeId: r.employeeId,
      code: displayCode(r.code),
      codeNeedsAssigning: isNonStandardCode(r.code),
      name: r.name,
      departmentId: r.departmentId,
      departmentName: displayDepartment(r.departmentName),
      reportingOfficer: r.officer,
      workEmail: visibleEmail(r.workEmail),
      login: r.userId
        ? {
            userId: r.userId,
            username: r.username,
            state: stateOf(r),
            lastLoginAt: r.lastLoginAt,
            isAdmin: Number(r.isAdmin) === 1,
          }
        : null,
    })),
    departments: departments.map((d) => ({
      id: d.id,
      name: displayDepartment(d.name) ?? NO_DEPARTMENT,
    })),
    nonStandardCodeCount: active.filter((r) => isNonStandardCode(r.code)).length,
  };
}

// ---------------------------------------------------------------------------------------
// Excel
// ---------------------------------------------------------------------------------------

interface SheetRow {
  code: string | null;
  name: string;
  department: string | null;
  officer: string | null;
  loginId: string | null;
  password?: string;
  status: string;
}

/** Builds the workbook in memory. Passwords exist only in these bytes, never in the database. */
function buildWorkbook(rows: SheetRow[], withPassword: boolean): Buffer {
  const header = [
    'Employee Code',
    'Name',
    'Department',
    'Reporting Officer',
    'Login ID',
    ...(withPassword ? ['Temporary Password'] : []),
    'Account Status',
  ];
  const body = rows.map((r) => [
    r.code ?? NOT_ASSIGNED,
    r.name,
    r.department ?? NO_DEPARTMENT,
    r.officer ?? '',
    r.loginId ?? '',
    ...(withPassword ? [r.password ?? ''] : []),
    r.status,
  ]);
  const notes = [
    [],
    ['Notes'],
    [`Sign in at ${APP_URL}`],
    ['Please change your password after first sign-in.'],
  ];
  const ws = XLSX.utils.aoa_to_sheet([header, ...body, ...notes]);
  ws['!cols'] = header.map((h, i) => ({
    wch: Math.min(40, Math.max(h.length, ...body.map((r) => String(r[i] ?? '').length)) + 2),
  }));
  ws['!autofilter'] = {
    ref: XLSX.utils.encode_range({
      s: { r: 0, c: 0 },
      e: { r: Math.max(body.length, 1), c: header.length - 1 },
    }),
  };
  // ponytail: xlsx 0.18.5 (community) writes no cell styles and drops frozen panes (checked by
  // unzipping the sheet); widths and the filter row are what it can do. DW-item tracks styling.
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Logins');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

const stamp = (ctx: RequestContext) => ctx.today.replaceAll('-', '');

export async function exportLoginList(ctx: RequestContext) {
  await authorizeAction(ctx, 'user.account.create', null);
  const rows = (await loadEmployees(ctx))
    .filter((r) => r.status !== 'exited')
    .map<SheetRow>((r) => ({
      code: displayCode(r.code),
      name: r.name,
      department: displayDepartment(r.departmentName),
      officer: r.officer,
      loginId: r.username,
      status: STATE_LABEL[r.userId ? stateOf(r) : 'none'],
    }));
  return { buffer: buildWorkbook(rows, false), filename: `sns-login-list-${stamp(ctx)}.xlsx` };
}

// ---------------------------------------------------------------------------------------
// Bulk create
// ---------------------------------------------------------------------------------------

export async function bulkCreateLogins(
  ctx: RequestContext,
  input: { employeeIds: string[]; temporaryPassword: string },
) {
  const p = requirePrincipal(ctx);
  await authorizeAction(ctx, 'user.account.create', null);
  const ids = [...new Set(input.employeeIds)];
  const byId = new Map((await loadEmployees(ctx)).map((r) => [r.employeeId, r]));
  const takenEmails = new Set(
    (
      (await ctx.sqlite.prepare(`SELECT LOWER(email) AS e FROM user_account`).all()) as {
        e: string;
      }[]
    ).map((r) => r.e),
  );
  const role = (await ctx.sqlite.prepare(`SELECT id FROM role WHERE code = 'employee'`).get()) as
    | { id: string }
    | undefined;
  if (!role) {
    throw new DomainError('NO_ROLES', 'The Employee role is missing.', { httpStatus: 500 });
  }

  const skipped: { employeeId: string; name: string; reason: string }[] = [];
  const eligible: EmployeeRow[] = [];
  for (const id of ids) {
    const r = byId.get(id);
    const skip = (reason: string) => skipped.push({ employeeId: id, name: r?.name ?? id, reason });
    if (!r) skip('Employee not found');
    else if (r.status === 'exited') skip('Has left the company');
    else if (r.userId) skip('Already has a login');
    else if (displayCode(r.code) === null) {
      skip('Needs an employee ID first (use Assign employee IDs)');
    } else if (takenEmails.has(r.workEmail.toLowerCase())) {
      skip('Email already used by another login');
    } else eligible.push(r);
  }

  // Each account gets its own salt; hashing happens before the transaction opens.
  const hashes = await Promise.all(eligible.map(() => hashPassword(input.temporaryPassword)));

  const created: {
    employeeId: string;
    code: string;
    name: string;
    departmentName: string | null;
    reportingOfficer: string | null;
    username: string;
  }[] = [];
  await withTx(ctx.sqlite, async () => {
    for (const [i, r] of eligible.entries()) {
      // Re-read inside the transaction so a concurrent create cannot double up.
      const fresh = (await ctx.sqlite
        .prepare(
          `SELECT e.status, (SELECT 1 FROM user_account WHERE employee_id = e.id) AS has
             FROM employee e WHERE e.id = ?`,
        )
        .get(r.employeeId)) as { status: string; has: number | null } | undefined;
      if (!fresh || fresh.status === 'exited' || fresh.has) {
        skipped.push({
          employeeId: r.employeeId,
          name: r.name,
          reason: fresh?.has ? 'Already has a login' : 'Has left the company',
        });
        continue;
      }
      const userId = newId();
      const username = await uniqueUsername(ctx.sqlite, r.code);
      await ctx.sqlite
        .prepare(
          `INSERT INTO user_account (id, employee_id, email, username, password_hash, password_algo, must_change_password, is_disabled, created_at, created_by, updated_at, updated_by)
           VALUES (?, ?, ?, ?, ?, 'argon2id', 1, 0, ?, ?, ?, ?)`,
        )
        .run(
          userId,
          r.employeeId,
          r.workEmail,
          username,
          hashes[i],
          ctx.now,
          p.userId,
          ctx.now,
          p.userId,
        );
      await ctx.sqlite
        .prepare(
          `INSERT INTO user_role (user_account_id, role_id, granted_by, granted_at) VALUES (?, ?, ?, ?)`,
        )
        .run(userId, role.id, p.userId, ctx.now);
      created.push({
        employeeId: r.employeeId,
        code: r.code,
        name: r.name,
        departmentName: displayDepartment(r.departmentName),
        reportingOfficer: r.officer,
        username,
      });
    }
    if (created.length) {
      // The audit row records who and how many: never the password.
      await audit(ctx, 'user.account.bulk_created', 'user_account', newId(), null, {
        count: created.length,
        employeeIds: created.map((c) => c.employeeId),
      });
    }
  });

  const buffer = buildWorkbook(
    created.map((c) => ({
      code: c.code,
      name: c.name,
      department: c.departmentName,
      officer: c.reportingOfficer,
      loginId: c.username,
      password: input.temporaryPassword,
      status: 'Must change password at first sign-in',
    })),
    true,
  );
  return {
    created,
    skipped,
    workbookBase64: buffer.toString('base64'),
    filename: `sns-new-logins-${stamp(ctx)}.xlsx`,
  };
}

export async function resetLoginPassword(
  ctx: RequestContext,
  employeeId: string,
  temporaryPassword: string,
) {
  await authorizeAction(ctx, 'user.password.reset', null);
  const r = (await loadEmployees(ctx)).find((x) => x.employeeId === employeeId);
  if (!r) throw new DomainError('NOT_FOUND', 'Employee not found.', { httpStatus: 404 });
  if (!r.userId && displayCode(r.code) === null) {
    throw new DomainError('CODE_NEEDED', 'Assign this person an employee ID first.', {
      httpStatus: 409,
    });
  }
  const out = await setEmployeeTemporaryPassword(ctx, employeeId, temporaryPassword);
  const buffer = buildWorkbook(
    [
      {
        code: displayCode(r.code),
        name: r.name,
        department: displayDepartment(r.departmentName),
        officer: r.officer,
        loginId: out.username,
        password: temporaryPassword,
        status: 'Must change password at first sign-in',
      },
    ],
    true,
  );
  return {
    username: out.username,
    created: out.created,
    workbookBase64: buffer.toString('base64'),
    filename: `sns-login-${stamp(ctx)}.xlsx`,
  };
}

// ---------------------------------------------------------------------------------------
// Assign employee IDs
// ---------------------------------------------------------------------------------------

function assertCanAssignCodes(ctx: RequestContext) {
  const p = requirePrincipal(ctx);
  if (!p.permissions.includes('employee.update:company')) {
    throw new DomainError('FORBIDDEN', 'Only HR or an administrator can assign employee IDs.', {
      httpStatus: 403,
    });
  }
  return p;
}

export async function previewEmployeeCodes(ctx: RequestContext) {
  assertCanAssignCodes(ctx);
  const all = await loadEmployees(ctx);
  const codes = all.map((r) => r.code);
  const todo = all.filter((r) => r.status !== 'exited' && isNonStandardCode(r.code));
  const proposed = proposeCodes(codes, todo.length);
  return {
    items: todo.map((r, i) => ({
      employeeId: r.employeeId,
      name: r.name,
      version: Number(r.version),
      proposedCode: proposed[i]!,
    })),
  };
}

export async function assignEmployeeCodes(
  ctx: RequestContext,
  items: { employeeId: string; code: string; expectedVersion: number }[],
) {
  const p = assertCanAssignCodes(ctx);
  const all = await loadEmployees(ctx);
  const byId = new Map(all.map((r) => [r.employeeId, r]));
  const batch = new Set(items.map((i) => i.employeeId));
  const used = new Set(
    all.filter((r) => !batch.has(r.employeeId)).map((r) => r.code.toLowerCase()),
  );
  const seen = new Set<string>();
  for (const it of items) {
    const code = it.code.trim();
    if (!byId.has(it.employeeId)) {
      throw new DomainError('NOT_FOUND', 'An employee in the list no longer exists.', {
        httpStatus: 404,
      });
    }
    if (/^placeholder/i.test(code) || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(code)) {
      throw new DomainError('BAD_CODE', `'${code}' is not a valid employee ID.`, {
        httpStatus: 400,
      });
    }
    const key = code.toLowerCase();
    if (used.has(key) || seen.has(key)) {
      throw new DomainError('DUPLICATE', `Employee ID '${code}' is already in use.`, {
        httpStatus: 409,
      });
    }
    seen.add(key);
  }
  const usernameNotes: string[] = [];
  await withTx(ctx.sqlite, async () => {
    for (const it of items) {
      const r = byId.get(it.employeeId)!;
      const code = it.code.trim();
      const bump = await ctx.sqlite
        .prepare(
          `UPDATE employee SET employee_code = ?, version = version + 1, updated_at = ?, updated_by = ?
            WHERE id = ? AND version = ?`,
        )
        .run(code, ctx.now, p.userId, it.employeeId, it.expectedVersion);
      if (bump.changes !== 1) {
        throw new DomainError('CONFLICT', `${r.name} has changed. Reload and try again.`, {
          httpStatus: 409,
        });
      }
      const sync = await syncUsernameToCode(ctx.sqlite, it.employeeId, r.code, code);
      if (sync.note) usernameNotes.push(`${r.name}: ${sync.note}`);
      await audit(
        ctx,
        'employee.updated',
        'employee',
        it.employeeId,
        { employeeCode: r.code },
        { employeeCode: code },
      );
    }
  });
  return { updated: items.length, usernameNotes };
}
