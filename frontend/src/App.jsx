import { lazy, Suspense, useState } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Link, Navigate, Route, Routes, NavLink, useMatch } from 'react-router';
import {
  ChevronRight,
  LayoutGrid,
  Activity,
  Settings2,
  SquareStack,
  ShieldCheck,
  PanelLeft,
} from 'lucide-react';
import { canManageApplications } from '../../shared/schemas/auth.schema.js';
import { id } from '../../shared/schemas/common.schema.js';
import { client } from './api/client.js';
import { Brand, Failure, Loading } from './components/common.jsx';
import { Applications } from './pages/Applications.jsx';
import { CreateApplication } from './pages/CreateApplication.jsx';
import { ApplicationDetails } from './pages/ApplicationDetails.jsx';

const Dashboard = lazy(() => import('./pages/Dashboard.jsx'));

export function App(props) {
  return <SessionScope key={props.subject} {...props} />;
}
function SessionScope({ subject, getToken, account }) {
  // The query cache lives for one identity only.
  const [cache] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60000 } } }),
  );
  return (
    <QueryClientProvider client={cache}>
      <Shell api={client(getToken)} subject={subject} account={account} />
    </QueryClientProvider>
  );
}

function Shell({ api, subject, account }) {
  const me = useQuery({ queryKey: [subject, 'me'], queryFn: api.me });
  const [isNavOpen, setNavOpen] = useState(false);
  const appId = id.safeParse(useMatch('/apps/:id/*')?.params.id).data;
  const isCreating = appId === 'new';
  const isViewingApp = !!appId && !isCreating;
  const dashboard = useMatch('/dashboard');
  const settings = useMatch('/apps/:id/settings');
  const user = me.data;
  const section = settings ? 'Settings' : 'Overview';
  return (
    <div className="shell">
      {isNavOpen && (
        <button
          aria-label="Close navigation"
          className="backdrop"
          onClick={() => setNavOpen(false)}
        />
      )}
      <aside className={isNavOpen ? 'open' : ''}>
        <Link to="/apps" onClick={() => setNavOpen(false)}>
          <Brand />
        </Link>
        <nav aria-label="Workspace" onClick={() => setNavOpen(false)}>
          <span className="eyebrow">Workspace</span>
          <NavLink to="/dashboard">
            <Activity /> Monitoring
          </NavLink>
          <Link className={!isViewingApp && !dashboard ? 'active' : ''} to="/apps">
            <LayoutGrid /> Applications
          </Link>
          {isViewingApp && (
            <>
              <span className="eyebrow">Application</span>
              <NavLink end to={'/apps/' + appId}>
                <SquareStack /> Overview
              </NavLink>
              <NavLink to={'/apps/' + appId + '/settings'}>
                <Settings2 /> Settings
              </NavLink>
            </>
          )}
        </nav>
        <div className="profile">
          {account}
          <div>
            <strong className="capitalize">{user?.role ?? 'Account'}</strong>
            {user && (
              <span className="flex items-center gap-1 text-xs text-slate-400">
                {user.emailVerified && <ShieldCheck size={13} />}Email{' '}
                {user.emailVerified ? 'verified' : 'unverified'}
              </span>
            )}
          </div>
        </div>
      </aside>
      <div className="min-w-0">
        <header>
          <button
            className="menu icon-button"
            aria-label="Open navigation"
            aria-expanded={isNavOpen}
            onClick={() => setNavOpen(!isNavOpen)}
          >
            <PanelLeft />
          </button>
          <Link to="/apps">Applications</Link>
          {dashboard && (
            <>
              <ChevronRight /> Monitoring
            </>
          )}
          {appId && (
            <>
              <ChevronRight />
              {isCreating ? 'New application' : section}
            </>
          )}
        </header>
        <main className="content">
          <OwnerRoutes api={api} me={me} />
        </main>
      </div>
    </div>
  );
}

function OwnerRoutes({ api, me }) {
  if (me.isPending) return <Loading />;
  if (me.error) return <Failure error={me.error} retry={() => me.refetch()} />;
  const user = me.data;
  if (!canManageApplications(user?.role)) {
    return (
      <div className="panel p-7">Operator accounts do not have access to owner applications.</div>
    );
  }
  return (
    <Routes>
      <Route
        path="/dashboard"
        element={
          <Suspense fallback={<Loading />}>
            <Dashboard api={api} user={user} />
          </Suspense>
        }
      />
      <Route path="/apps" element={<Applications api={api} user={user} />} />
      <Route path="/apps/new" element={<CreateApplication api={api} user={user} />} />
      <Route path="/apps/:appId" element={<ApplicationDetails api={api} user={user} />} />
      <Route
        path="/apps/:appId/settings"
        element={<ApplicationDetails api={api} user={user} settings />}
      />
      <Route path="*" element={<Navigate replace to="/apps" />} />
    </Routes>
  );
}
