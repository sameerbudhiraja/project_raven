import { useInfiniteQuery } from '@tanstack/react-query';
import { ChevronRight, Plus } from 'lucide-react';
import { Link } from 'react-router';
import { AppIcon, Badge, Failure, Freshness, Loading } from '../components/common.jsx';

function EmptyApplications() {
  return (
    <div className="empty panel">
      <svg width="200" height="130" viewBox="0 0 200 130" aria-hidden="true">
        <g stroke="#cad1f5" strokeWidth="1.5" strokeDasharray="4 4" fill="none">
          <path d="M13 44 100 89 187 44M35 106 100 72 165 106" />
          <ellipse cx="100" cy="82" rx="84" ry="33" />
        </g>
        <g stroke="#6875df" strokeWidth="2" strokeLinejoin="round">
          <path d="m100 19 42 22v46l-42 22-42-22V41Z" fill="#e4e8ff" />
          <path d="m100 19 42 22-42 22-42-22Z" fill="#f6f7ff" />
          <path d="M142 41v46l-42 22V63Z" fill="#a7afff" />
          <path d="m79 30 42 22v18" fill="none" />
          <path d="M33 23v12m-6-6h12m121 47v12m-6-6h12" strokeLinecap="round" />
          <circle cx="23" cy="68" r="4" fill="#fff" />
          <circle cx="174" cy="28" r="3" fill="#fff" />
        </g>
      </svg>
      <h2>No applications yet</h2>
      <p>Register a service and choose its environment.</p>
      <Link className="primary" to="/apps/new">
        <Plus />
        New application
      </Link>
    </div>
  );
}
export function Applications({ api, user }) {
  const query = useInfiniteQuery({
    queryKey: [user.id, 'apps'],
    initialPageParam: null,
    queryFn: ({ pageParam }) => api.list(pageParam),
    getNextPageParam: (last) => last.next,
  });
  if (query.isPending) return <Loading />;
  if (query.error && !query.data)
    return <Failure error={query.error} retry={() => query.refetch()} />;
  const applications = query.data.pages.flatMap((page) => page.items);
  return (
    <>
      <div className="heading">
        <div>
          <h1>Applications</h1>
          <p>Manage services and their environments.</p>
        </div>
        {!!applications.length && (
          <Link className="primary" to="/apps/new">
            <Plus />
            New application
          </Link>
        )}
      </div>
      {query.error && <Failure error={query.error} retry={() => query.refetch()} />}
      {applications.length ? (
        <section aria-label="Your applications" className="panel overflow-hidden">
          <div className="list-row list-header">
            <span>Service name</span>
            <span>Environment</span>
            <span className="identifier">Application ID</span>
          </div>
          {applications.map((app) => (
            <Link key={app.id} className="list-row" to={'/apps/' + app.id}>
              <span className="flex min-w-0 items-center gap-3">
                <AppIcon />
                <strong className="truncate" title={app.serviceName}>
                  {app.serviceName}
                </strong>
              </span>
              <Badge value={app.environment} />
              <code className="identifier truncate">{app.id}</code>
              <ChevronRight className="text-slate-400" size={17} />
            </Link>
          ))}
          {query.hasNextPage && (
            <div className="border-t border-slate-200 p-4 text-center">
              <button
                className="secondary"
                disabled={query.isFetching}
                onClick={() => query.fetchNextPage()}
              >
                Load more
              </button>
            </div>
          )}
        </section>
      ) : (
        <EmptyApplications />
      )}
      <div className="mt-3 flex justify-end">
        <Freshness query={query} />
      </div>
    </>
  );
}
