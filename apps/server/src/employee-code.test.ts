import { describe, expect, it } from 'vitest';
import { displayCode, isNonStandardCode, nextEmployeeCode, proposeCodes } from './employee-code.js';
import { isInternalEmail, visibleEmail } from './internal-email.js';

const run = (to: number) => Array.from({ length: to }, (_, i) => `SnS${String(i + 1).padStart(3, '0')}`);

describe('next employee code', () => {
  it('continues the run and ignores the SnS555 outlier', () => {
    expect(nextEmployeeCode([...run(202), 'SnS555'])).toBe('SnS203');
  });
  it('does not reuse a gap inside the run', () => {
    const codes = run(150).filter((c) => c !== 'SnS140');
    expect(nextEmployeeCode(codes)).toBe('SnS151');
  });
  it('treats mixed case as one format and keeps the common casing', () => {
    expect(nextEmployeeCode(['SnS010', 'sns011', 'SnS012'])).toBe('SnS013');
  });
  it('ignores PLACEHOLDER codes, even ones ending in digits', () => {
    expect(nextEmployeeCode([...run(5), 'PLACEHOLDER-ANAND', 'PLACEHOLDER-9999'])).toBe('SnS006');
  });
  it('skips a candidate that is already taken, case-insensitively', () => {
    // 060 is beyond a >50 gap so it is not in the run, but it is still taken.
    expect(nextEmployeeCode([...run(5), 'sns006'])).toBe('SnS007');
  });
  it('falls back to SNS-1001 on an empty list, and continues demo codes', () => {
    expect(nextEmployeeCode([])).toBe('SNS-1001');
    expect(nextEmployeeCode(['PLACEHOLDER-X'])).toBe('SNS-1001');
    expect(nextEmployeeCode(Array.from({ length: 50 }, (_, i) => `SNS-${1001 + i}`))).toBe('SNS-1051');
  });
  it('proposes n sequential unique codes', () => {
    expect(proposeCodes([...run(202), 'SnS555'], 3)).toEqual(['SnS203', 'SnS204', 'SnS205']);
  });
  it('flags non-standard codes and hides placeholders', () => {
        expect(isNonStandardCode('PLACEHOLDER-ANAND')).toBe(true);
    expect(isNonStandardCode('NEW JOINER')).toBe(true);
    expect(isNonStandardCode('ADM-0001')).toBe(false);
    expect(isNonStandardCode('SnS555')).toBe(false);
    expect(displayCode('PLACEHOLDER-ANAND')).toBeNull();
    expect(displayCode('SnS001')).toBe('SnS001');
  });
});

describe('internal email', () => {
  it('hides stand-in addresses only', () => {
    expect(isInternalEmail('sns078@example.invalid')).toBe(true);
    expect(isInternalEmail('placeholder-anand@sns.local')).toBe(true);
    expect(visibleEmail('a@simonandsons.com')).toBe('a@simonandsons.com');
    expect(visibleEmail('sns078@example.invalid')).toBeNull();
  });
});
