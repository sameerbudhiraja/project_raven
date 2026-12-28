import { Link } from 'react-router';
import { MonitorHistory } from './MonitorHistory.jsx';
import { HostVerification } from './HostVerification.jsx';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, Archive, Pencil, Plus } from 'lucide-react';
import { DraftEditor } from './DraftEditor.jsx';
import { Failure } from './common.jsx';

const badgeClasses = {
  ACTIVE: 'production',
  PAUSED: 'staging',
  DRAFT: 'development',
  ARCHIVED: 'development',
};

export default function Monitors({ appId, api, user }) {
  const cache = useQueryClient();
  const queryKey = [user.id, 'app', appId, 'monitors'];
  const isAdmin = user.role === 'admin';
  const [pages, setPages] = useState([]);
  const cursor = pages.at(-1);
  const query = useQuery({
    queryKey: [...queryKey, 'list', cursor],
    queryFn: () => api.monitors(appId, cursor),
    refetchInterval: 15000,
    refetchOnMount: 'always',
  });
  const [editing, setEditing] = useState(null);
  const [archiveTarget, setArchiveTarget] = useState(null);
  const pendingArchive = query.data?.items.find(
    (item) => item.id === archiveTarget?.id && item.version === archiveTarget.version,
  );
  async function refresh() {
    await cache.invalidateQueries({ queryKey });
  }
  const archive = useMutation({
    mutationFn: (item) => api.archiveMonitor(item.id, item.version),
    onSuccess: async () => {
      await refresh();
      setArchiveTarget(null);
    },
    onError: async () => {
      setArchiveTarget(null);
      await refresh();
    },
  });
  function renderMonitors() {
    if (editing)
      return (
        <DraftEditor
          api={api}
          isAdmin={isAdmin}
          appId={appId}
          draft={editing === 'new' ? undefined : editing}
          close={() => {
            setEditing(null);
            void refresh();
          }}
          saved={async () => {
            if (editing === 'new') setPages([]);
            await refresh();
            setEditing(null);
          }}
        />
      );
    if (query.error) return <Failure error={query.error} retry={() => query.refetch()} />;
    if (query.isPending)
      return (
        <div role="status" className="preference">
          Loading monitors…
        </div>
      );
    if (!query.data.items.length) {
      return (
        <div className="preference text-slate-500">
          <Activity size={18} />
          {cursor ? 'No more monitors on this page' : 'No monitors yet'}
        </div>
      );
    }
    return query.data.items.map((item) => (
      <div className="preference flex-wrap" key={item.id}>
        <div className="min-w-0 flex-1 basis-60">
          <div className="flex items-start gap-2">
            <span className={'badge ' + badgeClasses[item.state]}>{item.state.toLowerCase()}</span>
            <strong className="break-all">{item.url}</strong>
          </div>
          <p>
            GET · Every {item.intervalSec / 60} minutes · HTTP {item.expectedStatus}
          </p>
          {item.assertion && (
            <code className="break-all">
              {item.assertion.path} = {JSON.stringify(item.assertion.equals)}
            </code>
          )}
        </div>
        {pendingArchive?.id === item.id ? (
          <div className="flex flex-wrap items-center gap-2">
            <span>Archive this monitor?</span>
            <button
              className="secondary"
              disabled={archive.isPending}
              onClick={() => {
                setArchiveTarget(null);
                archive.reset();
              }}
            >
              Cancel
            </button>
            <button
              className="secondary text-red-700"
              disabled={archive.isPending}
              onClick={() => archive.mutate(pendingArchive)}
            >
              Confirm archive
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <button
              className="secondary"
              disabled={!!pendingArchive || !!item.incidentId}
              onClick={() => setEditing(item)}
            >
              <Pencil />
              Edit
            </button>
            <button
              className="icon-button"
              aria-label={'Archive ' + item.url}
              title="Archive monitor"
              disabled={!!pendingArchive || !!item.incidentId}
              onClick={() => {
                archive.reset();
                setArchiveTarget(item);
              }}
            >
              <Archive size={18} />
            </button>
          </div>
        )}
        {item.incidentId && (
          <div className="w-full rounded-lg bg-rose-50 p-3 text-rose-800" role="status">
            <strong>Open incident</strong>
            {item.recovering ? ' · Recovery check 1 of 2' : ''}
            <small>Editing and archiving are unavailable until recovery.</small>
          </div>
        )}
        <HostVerification
          key={item.version}
          api={api}
          item={item}
          refresh={refresh}
          isAdmin={isAdmin}
        />
        <Link
          className="flex items-center gap-2 font-medium text-indigo-700"
          to={'/dashboard?monitorId=' + item.id}
        >
          <Activity size={17} />
          View dashboard
        </Link>
        <MonitorHistory api={api} item={item} appId={appId} user={user} />
      </div>
    ));
  }

  const editorTitle = editing === 'new' ? 'New monitor' : 'Edit monitor';
  return (
    <section className="panel mb-5" aria-labelledby="monitor-heading">
      <div className="section-title flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="monitor-heading">{editing ? editorTitle : 'Monitors'}</h2>
          <p>
            {isAdmin
              ? 'Admins can run checks and start schedules without host verification.'
              : 'Verify your host, then run a check or start a schedule.'}
          </p>
        </div>
        {!editing && (
          <button className="primary" disabled={!!pendingArchive} onClick={() => setEditing('new')}>
            <Plus />
            New monitor
          </button>
        )}
      </div>
      {renderMonitors()}
      {!editing && (cursor || query.data?.next) && (
        <div className="actions">
          <button
            className="secondary"
            disabled={!cursor || query.isFetching || !!pendingArchive}
            onClick={() => setPages(pages.slice(0, -1))}
          >
            Newer monitors
          </button>
          <button
            className="secondary"
            disabled={!query.data?.next || query.isFetching || !!pendingArchive}
            onClick={() => setPages([...pages, query.data.next])}
          >
            Older monitors
          </button>
        </div>
      )}
      {archive.error && <Failure error={archive.error} />}
    </section>
  );
}
