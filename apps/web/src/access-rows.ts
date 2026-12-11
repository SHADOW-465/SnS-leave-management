/** One row per person on Users & Access: every employee, with or without a sign-in. */

export type LoginState = 'active' | 'must_change' | 'disabled';
export type AccessStatus = 'none' | 'must_change' | 'active' | 'disabled' | 'left';

/** A row of GET /api/v1/admin/logins (current employees only). */
export type LoginsEmployee = {
  employeeId: string;
  code: string | null;
  codeNeedsAssigning: boolean;
  name: string;
  departmentId: string;
  departmentName: string | null;
  reportingOfficer: string | null;
  workEmail: string | null;
  login: null | {
    userId: string;
    username: string | null;
    state: LoginState;
    lastLoginAt: string | null;
    isAdmin: boolean;
  };
};

/** A row of GET /api/v1/admin/users (every sign-in, including people who left). */
export type AccessUser = {
  id: string;
  email: string | null;
  username: string | null;
  employeeId: string | null;
  employeeCode: string | null;
  firstName: string | null;
  lastName: string | null;
  name: string | null;
  status: string | null;
  employeeVersion: number | null;
  departmentName: string | null;
  teamName: string | null;
  isDisabled: boolean;
  lastLoginAt: string | null;
  activeSessions: number;
  workstationIp: string | null;
  workstationSeenAt: string | null;
  roles: string[];
};

export type AccessRow = {
  key: string;
  employeeId: string | null;
  code: string | null;
  codeNeedsAssigning: boolean;
  name: string;
  email: string | null;
  departmentId: string | null;
  departmentName: string | null;
  username: string | null;
  roles: string[];
  status: AccessStatus;
  lastLoginAt: string | null;
  user: AccessUser | null;
};

export const STATUS_LABEL: Record<AccessStatus, string> = {
  none: 'No login',
  must_change: 'Active, must change password',
  active: 'Active',
  disabled: 'Disabled',
  left: 'Left',
};

export function mergeAccessRows(employees: LoginsEmployee[], users: AccessUser[]): AccessRow[] {
  const byEmployee = new Map(users.filter((u) => u.employeeId).map((u) => [u.employeeId, u]));
  const seen = new Set<string>();
  const rows: AccessRow[] = employees.map((e) => {
    const u = byEmployee.get(e.employeeId) ?? null;
    if (u) seen.add(u.id);
    const status: AccessStatus = !e.login
      ? 'none'
      : e.login.state === 'disabled'
        ? 'disabled'
        : e.login.state;
    return {
      key: e.employeeId,
      employeeId: e.employeeId,
      code: e.code,
      codeNeedsAssigning: e.codeNeedsAssigning,
      name: e.name,
      email: u?.email ?? e.workEmail,
      departmentId: e.departmentId,
      departmentName: e.departmentName,
      username: e.login?.username ?? u?.username ?? null,
      roles: u?.roles ?? (e.login?.isAdmin ? ['admin'] : e.login ? ['employee'] : []),
      status,
      lastLoginAt: e.login?.lastLoginAt ?? u?.lastLoginAt ?? null,
      user: u,
    };
  });
  // Sign-ins with no current employee: people who left, and stand-alone admin accounts.
  for (const u of users) {
    if (seen.has(u.id)) continue;
    rows.push({
      key: `u:${u.id}`,
      employeeId: u.employeeId,
      code: u.employeeCode,
      codeNeedsAssigning: false,
      name: u.name ?? u.username ?? u.email ?? 'Account',
      email: u.email,
      departmentId: null,
      departmentName: u.departmentName,
      username: u.username,
      roles: u.roles,
      status: u.status === 'exited' ? 'left' : u.isDisabled ? 'disabled' : 'active',
      lastLoginAt: u.lastLoginAt,
      user: u,
    });
  }
  return rows;
}

export type StatusFilter = 'all' | 'none' | 'active' | 'disabled';

export function matchesStatus(r: AccessRow, f: StatusFilter): boolean {
  if (f === 'all') return true;
  if (f === 'none') return r.status === 'none';
  if (f === 'active') return r.status === 'active' || r.status === 'must_change';
  return r.status === 'disabled' || r.status === 'left';
}

export type ExportRow = {
  username: string | null;
  code: string | null;
  name: string;
  role: string;
  password?: string;
  status: string;
};

/** A spreadsheet cell that Excel cannot run as a formula. */
function cell(v: string): string {
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

const BOM = String.fromCharCode(0xfeff);

/**
 * CSV that Excel opens directly (the byte-order mark keeps names with accents intact). The
 * password column appears only when at least one row carries a password from this action.
 */
// ponytail: CSV, not .xlsx — the web app has no spreadsheet library; see DW-UX-01.
export function loginsCsv(rows: ExportRow[]): string {
  const withPw = rows.some((r) => r.password);
  const header = [
    'Username',
    'Employee code',
    'Name',
    'Role',
    ...(withPw ? ['Temporary password'] : []),
    'Status',
  ];
  const lines = rows.map((r) =>
    [
      r.username ?? '',
      r.code ?? 'Not assigned',
      r.name,
      r.role,
      ...(withPw ? [r.password ?? ''] : []),
      r.status,
    ]
      .map(cell)
      .join(','),
  );
  return `${BOM}${[header.join(','), ...lines].join('\r\n')}\r\n`;
}
