import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, can, type Me } from '../api.js';
import { AttentionDialog, type AttentionItem } from '../Attention.js';

type LoginsSummary = {
  employees: { login: unknown; codeNeedsAssigning: boolean }[];
  nonStandardCodeCount: number;
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The dashboard's "do this first" popup: decisions waiting, and people who cannot sign in. */
export function HomeAttention({ pendingCount }: { pendingCount: number }) {
  // The signed-in user is already cached by the app shell.
  const me = useQueryClient().getQueryData<Me>(['me']);
  const hr = me ? can(me, 'user.account.create') : false;
  const logins = useQuery({
    queryKey: ['admin-logins'],
    queryFn: () => api<LoginsSummary>('/api/v1/admin/logins'),
    enabled: hr,
  });
  if (hr && logins.isPending) return null;
  const noLogin =
    logins.data?.employees.filter((e) => !e.login && !e.codeNeedsAssigning).length ?? 0;
  const noId = logins.data?.nonStandardCodeCount ?? 0;
  const items: AttentionItem[] = [];
  if (pendingCount > 0)
    items.push({
      key: 'pending',
      text: `${plural(pendingCount, 'leave request is', 'leave requests are')} waiting for your decision.`,
      action: { label: 'Open queue', to: '/approvals' },
    });
  if (noId > 0)
    items.push({
      key: 'ids',
      text: `${plural(noId, 'person has', 'people have')} no employee ID yet.`,
      action: { label: 'Assign IDs', to: '/admin/users' },
    });
  if (noLogin > 0)
    items.push({
      key: 'logins',
      text: `${plural(noLogin, 'person has', 'people have')} no login, so they cannot apply for leave.`,
      action: { label: 'Create logins', to: '/admin/users' },
    });
  return <AttentionDialog storageKey="home" items={items} />;
}
