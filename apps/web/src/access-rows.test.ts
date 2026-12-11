import { describe, expect, it } from 'vitest';
import {
  loginsCsv,
  matchesStatus,
  mergeAccessRows,
  type AccessUser,
  type LoginsEmployee,
} from './access-rows.js';

const BOM = String.fromCharCode(0xfeff);

const emp = (id: string, login: LoginsEmployee['login'] = null): LoginsEmployee => ({
  employeeId: id,
  code: `SNS${id}`,
  codeNeedsAssigning: false,
  name: `Person ${id}`,
  departmentId: 'd1',
  departmentName: null,
  reportingOfficer: null,
  workEmail: null,
  login,
});
const user = (id: string, employeeId: string | null, extra: Partial<AccessUser> = {}) =>
  ({
    id,
    email: null,
    username: `user.${id}`,
    employeeId,
    employeeCode: null,
    firstName: null,
    lastName: null,
    name: `User ${id}`,
    status: 'active',
    employeeVersion: 1,
    departmentName: null,
    teamName: null,
    isDisabled: false,
    lastLoginAt: null,
    activeSessions: 0,
    workstationIp: null,
    workstationSeenAt: null,
    roles: ['employee', 'manager'],
    ...extra,
  }) satisfies AccessUser;

describe('mergeAccessRows', () => {
  const login = (state: 'active' | 'must_change' | 'disabled') => ({
    userId: 'u1',
    username: 'sns001',
    state,
    lastLoginAt: null,
    isAdmin: false,
  });

  it('lists employees without a login and joins roles for those with one', () => {
    const rows = mergeAccessRows([emp('1'), emp('2', login('must_change'))], [user('u1', '2')]);
    expect(rows.map((r) => r.status)).toEqual(['none', 'must_change']);
    expect(rows[0]!.roles).toEqual([]);
    expect(rows[1]!.roles).toEqual(['employee', 'manager']);
    expect(rows[1]!.user?.id).toBe('u1');
  });

  it('adds sign-ins with no current employee as left or stand-alone accounts', () => {
    const rows = mergeAccessRows(
      [emp('1')],
      [user('u9', 'gone', { status: 'exited' }), user('u8', null, { isDisabled: true })],
    );
    expect(rows.map((r) => [r.key, r.status])).toEqual([
      ['1', 'none'],
      ['u:u9', 'left'],
      ['u:u8', 'disabled'],
    ]);
  });

  it('filters by status chip', () => {
    const rows = mergeAccessRows(
      [emp('1'), emp('2', login('active')), emp('3', login('disabled'))],
      [],
    );
    const pick = (f: Parameters<typeof matchesStatus>[1]) =>
      rows.filter((r) => matchesStatus(r, f)).map((r) => r.employeeId);
    expect(pick('none')).toEqual(['1']);
    expect(pick('active')).toEqual(['2']);
    expect(pick('disabled')).toEqual(['3']);
    expect(pick('all')).toHaveLength(3);
  });
});

describe('loginsCsv', () => {
  it('adds the password column only when this action set passwords', () => {
    const plain = loginsCsv([
      { username: 'a', code: 'SNS1', name: 'A', role: 'Employee', status: 'Active' },
    ]);
    expect(plain).not.toContain('Temporary password');
    const withPw = loginsCsv([
      { username: 'a', code: 'SNS1', name: 'A', role: 'Employee', password: 'x', status: 'New' },
      { username: 'b', code: null, name: 'B', role: 'Employee', status: 'Active' },
    ]);
    expect(withPw.split('\r\n')[0]).toBe(
      `${BOM}Username,Employee code,Name,Role,Temporary password,Status`,
    );
    expect(withPw).toContain('b,Not assigned,B,Employee,,Active');
  });

  it('quotes commas and stops Excel formulas', () => {
    const csv = loginsCsv([
      { username: 'a', code: 'X', name: '=HYPERLINK("x")', role: 'HR, Admin', status: 'Active' },
    ]);
    expect(csv).toContain(`"'=HYPERLINK(""x"")","HR, Admin"`);
  });
});
