export type ApplyFields = {
  startDate: string;
  endDate: string;
  reason: string;
  employeeChosen: boolean;
};

export type ApplyErrors = Partial<Record<'startDate' | 'endDate' | 'reason' | 'employee', string>>;

/** What the form needs before it can be sent, worded for the person filling it in. */
export function applyErrors(f: ApplyFields): ApplyErrors {
  const e: ApplyErrors = {};
  if (!f.employeeChosen) e.employee = 'Choose who this leave is for.';
  if (!f.startDate) e.startDate = 'Pick the first day of leave.';
  if (!f.endDate) e.endDate = 'Pick the last day of leave.';
  else if (f.startDate && f.endDate < f.startDate)
    e.endDate = 'The last day cannot be before the first day.';
  if (f.reason.trim().length < 3) e.reason = 'Add a short reason (at least 3 characters).';
  return e;
}
