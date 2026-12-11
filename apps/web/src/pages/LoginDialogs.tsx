import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, ErrorState, Skeleton } from '@sns/ui';
import { api } from '../api.js';
import { Dialog } from '../Dialog.js';
import { useToast } from '../toast.js';

/** The temporary password offered by default; HR can change it before creating logins. */
export const DEFAULT_PASSWORD = 'Simonandsons123';

type Preview = {
  items: { employeeId: string; name: string; version: number; proposedCode: string }[];
};

/** The same rule the server applies; the server's own message is shown if it still refuses. */
// eslint-disable-next-line react-refresh/only-export-components
export function passwordProblem(pw: string): string | null {
  if (pw.length < 12)
    return `The temporary password must be at least 12 characters (${pw.length} so far).`;
  if (pw.length > 200) return 'The temporary password must be at most 200 characters.';
  if (pw.trim() !== pw) return 'The temporary password cannot start or end with a space.';
  return null;
}

export function PasswordField({
  value,
  onChange,
  show,
  onToggle,
  id,
  inputRef,
}: {
  value: string;
  onChange: (v: string) => void;
  show: boolean;
  onToggle: () => void;
  id: string;
  inputRef?: React.Ref<HTMLInputElement>;
}) {
  return (
    <span className="pwfield">
      <input
        id={id}
        ref={inputRef}
        className="input"
        type={show ? 'text' : 'password'}
        autoComplete="new-password"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <Button size="sm" type="button" aria-pressed={show} onClick={onToggle}>
        {show ? 'Hide' : 'Show'}
      </Button>
    </span>
  );
}

export function AssignDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const preview = useQuery({
    queryKey: ['employee-code-preview'],
    queryFn: () => api<Preview>('/api/v1/admin/employee-codes/preview'),
    gcTime: 0,
  });
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[] | null>(null);

  const items = preview.data?.items ?? [];
  const codeOf = (i: Preview['items'][number]) => codes[i.employeeId] ?? i.proposedCode;

  async function confirm() {
    const blank = items.find((i) => codeOf(i).trim().length < 2);
    if (blank) {
      setError(`Enter an employee ID for ${blank.name}.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ updated: number; usernameNotes: string[] }>(
        '/api/v1/admin/employee-codes/assign',
        {
          method: 'POST',
          body: JSON.stringify({
            items: items.map((i) => ({
              employeeId: i.employeeId,
              code: codeOf(i).trim(),
              expectedVersion: i.version,
            })),
          }),
        },
      );
      toast(`Assigned ${r.updated} employee ID${r.updated === 1 ? '' : 's'}.`);
      onDone();
      if (r.usernameNotes.length) setNotes(r.usernameNotes);
      else onClose();
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Could not assign the IDs.';
      setError(`${msg} Nothing was changed.`);
      toast(`${msg} Nothing was changed.`, false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      title="Assign employee IDs"
      width={560}
      onClose={onClose}
      footer={
        notes ? (
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        ) : (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button
              variant="primary"
              aria-busy={busy}
              onClick={() =>
                items.length
                  ? void confirm()
                  : toast(
                      preview.isLoading ? 'Still preparing the list…' : 'Nothing to assign.',
                      false,
                    )
              }
            >
              {busy
                ? 'Assigning…'
                : `Assign ${items.length || ''} ID${items.length === 1 ? '' : 's'}`}
            </Button>
          </>
        )
      }
    >
      {notes ? (
        <>
          <p style={{ margin: '0 0 8px' }}>IDs assigned. About sign-in names:</p>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
            {notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </>
      ) : preview.isLoading ? (
        <Skeleton rows={4} />
      ) : preview.isError ? (
        <ErrorState
          title="Could not prepare the IDs"
          body={preview.error instanceof Error ? preview.error.message : 'Try again.'}
          onRetry={() => void preview.refetch()}
        />
      ) : items.length === 0 ? (
        <p>Everyone already has a normal employee ID.</p>
      ) : (
        <>
          <p style={{ margin: '0 0 10px', fontSize: 13.5 }}>
            These people have no proper employee ID. The next IDs continue the company sequence;
            change any of them before you confirm.
          </p>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <tbody>
              {items.map((i) => (
                <tr key={i.employeeId}>
                  <td style={{ padding: '4px 8px 4px 0' }}>{i.name}</td>
                  <td>
                    <input
                      className="input"
                      aria-label={`Employee ID for ${i.name}`}
                      value={codeOf(i)}
                      onChange={(e) => {
                        setError(null);
                        setCodes({ ...codes, [i.employeeId]: e.target.value });
                      }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {error ? (
            <div className="form-error" role="alert" style={{ marginTop: 8 }}>
              {error}
            </div>
          ) : null}
        </>
      )}
    </Dialog>
  );
}
