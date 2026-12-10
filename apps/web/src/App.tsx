import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ErrorState, Skeleton } from '@sns/ui';
import { api, ApiError, can, type Me } from './api.js';
import { LoginPage } from './pages/Login.js';
import { SetupPage } from './pages/Setup.js';
import { Shell } from './pages/Shell.js';
import { ErrorBoundary } from './ErrorBoundary.js';
import { PasswordPage } from './pages/Password.js';

// Each page is its own chunk, fetched when first visited, so sign-in and Home stay light.
const ApprovalRoutingPage = lazy(() =>
  import('./pages/ApprovalRouting.js').then((m) => ({ default: m.ApprovalRoutingPage })),
);
const AllowancesPage = lazy(() =>
  import('./pages/Allowances.js').then((m) => ({ default: m.AllowancesPage })),
);
const UsersPage = lazy(() => import('./pages/Users.js').then((m) => ({ default: m.UsersPage })));
const LoginsPage = lazy(() => import('./pages/Logins.js').then((m) => ({ default: m.LoginsPage })));
const HomePage = lazy(() => import('./pages/Home.js').then((m) => ({ default: m.HomePage })));
const ApplyPage = lazy(() => import('./pages/Apply.js').then((m) => ({ default: m.ApplyPage })));
const QueuePage = lazy(() => import('./pages/Queue.js').then((m) => ({ default: m.QueuePage })));
const CalendarPage = lazy(() =>
  import('./pages/Calendar.js').then((m) => ({ default: m.CalendarPage })),
);
const TeamPage = lazy(() => import('./pages/Team.js').then((m) => ({ default: m.TeamPage })));
const PeoplePage = lazy(() => import('./pages/People.js').then((m) => ({ default: m.PeoplePage })));
const ReportsPage = lazy(() =>
  import('./pages/Reports.js').then((m) => ({ default: m.ReportsPage })),
);
const AuditPage = lazy(() => import('./pages/Audit.js').then((m) => ({ default: m.AuditPage })));
const SettingsPage = lazy(() =>
  import('./pages/Settings.js').then((m) => ({ default: m.SettingsPage })),
);
const AttendancePage = lazy(() =>
  import('./pages/Attendance.js').then((m) => ({ default: m.AttendancePage })),
);
const ProfilePage = lazy(() =>
  import('./pages/Profile.js').then((m) => ({ default: m.ProfilePage })),
);
const TransactionsPage = lazy(() =>
  import('./pages/Transactions.js').then((m) => ({ default: m.TransactionsPage })),
);
const DevicesPage = lazy(() =>
  import('./pages/Devices.js').then((m) => ({ default: m.DevicesPage })),
);

export function App() {
  return (
    <ErrorBoundary scope="app">
      <AppInner />
    </ErrorBoundary>
  );
}

function AppInner() {
  const setup = useQuery({
    queryKey: ['setup'],
    queryFn: () =>
      api<{ needsSetup: boolean; setupTokenRequired?: boolean; sampleDataAllowed?: boolean }>(
        '/api/v1/setup/status',
      ),
  });
  const me = useQuery({
    queryKey: ['me'],
    queryFn: () => api<Me>('/api/v1/me'),
    retry: false,
  });

  if (setup.isPending) return <Skeleton />;
  if (setup.data?.needsSetup) {
    return (
      <SetupPage
        setupTokenRequired={setup.data.setupTokenRequired === true}
        sampleDataAllowed={setup.data.sampleDataAllowed === true}
      />
    );
  }
  if (me.isPending) return <Skeleton />;
  if (me.isError) {
    const err = me.error;
    if (err instanceof ApiError && (err.status === 401 || err.code === 'UNAUTHENTICATED')) {
      return <LoginPage />;
    }
    if (err instanceof ApiError && err.code === 'NETWORK') {
      return (
        <main
          className="login-pane"
          style={{ minHeight: '100vh', maxWidth: 520, margin: '0 auto' }}
        >
          <ErrorState
            title="Cannot reach the Leave OS server"
            body="The office computer may be off, asleep, or disconnected from the network."
            requestId={err.requestId}
            onRetry={() => void me.refetch()}
          />
        </main>
      );
    }
  }
  if (!me.data) return <LoginPage />;
  // A temporary password (new sign-in or admin reset) must be replaced before anything else.
  if (me.data.mustChangePassword) return <PasswordPage me={me.data} />;

  return (
    <Shell me={me.data}>
      <PageBoundary>
        <Routes>
          <Route path="/" element={<HomePage me={me.data} />} />
          <Route path="/apply" element={<ApplyPage me={me.data} />} />
          <Route path="/requests" element={<QueuePage me={me.data} />} />
          <Route path="/requests/:id" element={<QueuePage me={me.data} />} />
          <Route path="/approvals" element={<QueuePage me={me.data} />} />
          <Route path="/approvals/:id" element={<QueuePage me={me.data} />} />
          <Route path="/calendar" element={<CalendarPage me={me.data} />} />
          <Route path="/team" element={<TeamPage weekendDays={me.data.weekendDays} />} />
          <Route
            path="/people"
            element={
              can(me.data, 'employee.read:company') ||
              can(me.data, 'employee.read:reports_recursive') ? (
                <PeoplePage me={me.data} />
              ) : (
                <Navigate to="/" replace />
              )
            }
          />
          <Route path="/reports" element={<ReportsPage />} />
          <Route path="/audit" element={<AuditPage />} />
          <Route path="/settings" element={<SettingsPage me={me.data} />} />
          <Route path="/attendance" element={<AttendancePage me={me.data} />} />
          <Route
            path="/admin/routing"
            element={
              can(me.data, 'approval.routing.manage') || can(me.data, 'employee.update:company') ? (
                <ApprovalRoutingPage me={me.data} />
              ) : (
                <Navigate to="/" replace />
              )
            }
          />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/password" element={<PasswordPage me={me.data} voluntary />} />
          <Route path="/transactions" element={<TransactionsPage me={me.data} />} />
          <Route path="/allowances" element={<AllowancesPage />} />
          <Route
            path="/admin/devices"
            element={
              can(me.data, 'workstation.manage') ? (
                <DevicesPage me={me.data} />
              ) : (
                <Navigate to="/" replace />
              )
            }
          />
          <Route
            path="/admin/users"
            element={
              can(me.data, 'user.account.create') ? (
                <UsersPage me={me.data} />
              ) : (
                <Navigate to="/" replace />
              )
            }
          />
          <Route
            path="/admin/logins"
            element={
              can(me.data, 'user.account.create') ? (
                <LoginsPage me={me.data} />
              ) : (
                <Navigate to="/" replace />
              )
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </PageBoundary>
    </Shell>
  );
}

/** A crash on one page leaves the sidebar usable; moving to another page clears it. */
function PageBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <ErrorBoundary key={pathname} scope="page">
      <Suspense fallback={<Skeleton />}>{children}</Suspense>
    </ErrorBoundary>
  );
}
