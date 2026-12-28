import { lazy, Suspense, useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Mail, Settings2, Sparkles } from 'lucide-react';
import { id } from '../../../shared/schemas/common.schema.js';
import { AppIcon, Badge, Failure, Freshness, Loading } from '../components/common.jsx';

const Monitors = lazy(() => import('../components/Monitors.jsx'));

function CopyId({ value }) {
  const [status, setStatus] = useState('');
  return (
    <div className="flex flex-wrap items-center gap-2">
      <code className="break-all">{value}</code>
      <button
        className="icon-button"
        type="button"
        aria-label="Copy application ID"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setStatus('Copied');
          } catch {
            setStatus('Select the ID to copy it.');
          }
        }}
      >
        <Copy size={15} />
      </button>
      <small role="status">{status}</small>
    </div>
  );
}

const options = [
  {
    key: 'aiEnabled',
    label: 'AI analysis',
    Icon: Sparkles,
    description: 'Allow a model provider to process selected, redacted incident evidence.',
  },
  {
    key: 'emailEnabled',
    label: 'Email alerts',
    Icon: Mail,
    description: 'Receive incident and recovery alerts at your verified primary address.',
  },
];

function Preferences({ app, api, user, settings }) {
  const cache = useQueryClient();
  const [changes, setChanges] = useState({});
  const patch = {};
  for (const { key } of options) {
    if (changes[key] !== undefined && changes[key] !== app[key]) patch[key] = changes[key];
  }
  const hasChanges = Object.keys(patch).length > 0;
  const save = useMutation({
    mutationFn: () => api.patch(app.id, patch),
    onSuccess: (receipt) => {
      cache.setQueryData([user.id, 'app', app.id], { ...app, ...receipt });
      setChanges({});
    },
  });
  return (
    <form
      className="panel"
      onSubmit={(event) => {
        event.preventDefault();
        if (hasChanges) save.mutate();
      }}
    >
      <div className="section-title">
        <h2>Preferences</h2>
        <p>
          Raven saves these choices for future use. AI analysis and email delivery are unavailable.
        </p>
      </div>
      {options.map(({ key, label, Icon, description }) => {
        const isChecked = changes[key] ?? app[key];
        const isEmailUnverified = key === 'emailEnabled' && !user.emailVerified;
        return (
          <div className="preference" key={key}>
            <Icon className="text-slate-500" size={19} />
            <div className="flex-1">
              <strong>{label}</strong>
              <p id={key}>{description}</p>
              {isEmailUnverified && (
                <small className="text-amber-800">
                  Verify your email in your account before opting in.
                </small>
              )}
            </div>
            {settings ? (
              <button
                type="button"
                className="switch"
                role="switch"
                aria-label={label}
                aria-describedby={key}
                aria-checked={isChecked}
                disabled={save.isPending || (isEmailUnverified && !isChecked)}
                onClick={() => {
                  save.reset();
                  setChanges({ ...changes, [key]: !isChecked });
                }}
              >
                <span />
              </button>
            ) : (
              <span className="choice">{app[key] ? 'Opted in' : 'Off'}</span>
            )}
          </div>
        );
      })}
      {save.error && <Failure error={save.error} />}
      {settings && (
        <div className="actions">
          {save.isSuccess && (
            <span className="mr-auto flex items-center gap-1 text-emerald-700" role="status">
              <Check size={16} /> Preferences saved
            </span>
          )}
          <Link className="secondary" to={'/apps/' + app.id}>
            Overview
          </Link>
          <button disabled={!hasChanges || save.isPending} className="primary">
            {save.isPending ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      )}
    </form>
  );
}

function DeleteApplication({ app, user, api }) {
  const [confirmation, setConfirmation] = useState(null);
  const cache = useQueryClient();
  const navigate = useNavigate();
  const remove = useMutation({
    mutationFn: () => api.deleteApp(app.id),
    onSuccess: async () => {
      const appKey = [user.id, 'app', app.id];
      await cache.cancelQueries({ queryKey: appKey });
      cache.removeQueries({ queryKey: appKey });
      cache.removeQueries({ queryKey: [user.id, 'apps'] });
      cache.removeQueries({ queryKey: [user.id, 'dashboard'] });
      navigate('/apps', { replace: true });
    },
  });
  return (
    <section className="panel mt-5 border-red-200" aria-labelledby="delete-heading">
      <div className="section-title">
        <h2 id="delete-heading">Delete application</h2>
        <p>
          This permanently removes <strong className="break-all">{app.serviceName}</strong> (
          {app.environment}), its preferences and all its monitors, including archived ones.
        </p>
      </div>
      {confirmation === null ? (
        <div className="actions">
          <button className="danger" onClick={() => setConfirmation('')}>
            Delete application
          </button>
        </div>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (confirmation === app.serviceName && !remove.isPending) remove.mutate();
          }}
        >
          <div className="section-title border-t border-slate-200">
            <label htmlFor="confirmation">
              Type <span className="break-all">{app.serviceName}</span> to confirm
            </label>
            <input
              autoFocus
              type="text"
              id="confirmation"
              autoComplete="off"
              spellCheck={false}
              value={confirmation}
              disabled={remove.isPending}
              onChange={(e) => setConfirmation(e.target.value)}
            />
            {remove.error && <Failure error={remove.error} />}
          </div>
          <div className="actions">
            <button
              className="secondary"
              type="button"
              disabled={remove.isPending}
              onClick={() => {
                remove.reset();
                setConfirmation(null);
              }}
            >
              Cancel
            </button>
            <button
              className="danger"
              disabled={confirmation !== app.serviceName || remove.isPending}
            >
              {remove.isPending ? 'Deleting…' : 'Permanently delete'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

export function ApplicationDetails({ api, user, settings = false }) {
  const appId = useParams().appId ?? '';
  const isValid = id.safeParse(appId).success;
  const query = useQuery({
    queryKey: [user.id, 'app', appId],
    queryFn: () => api.get(appId),
    enabled: isValid,
  });
  if (!isValid) return <Failure error={new Error('Invalid application ID.')} />;
  if (query.isPending) return <Loading />;
  if (query.error) return <Failure error={query.error} retry={() => query.refetch()} />;
  const app = query.data;
  return (
    <div className="form-width">
      <div className="heading">
        <div className="flex min-w-0 items-center gap-3">
          <AppIcon />
          <div>
            <h1 className="break-all">{settings ? 'Settings' : app.serviceName}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              {settings && <strong className="break-all">{app.serviceName}</strong>}
              <Badge value={app.environment} />
            </div>
          </div>
        </div>
        {!settings && (
          <Link className="secondary" to={'/apps/' + appId + '/settings'}>
            <Settings2 />
            Settings
          </Link>
        )}
      </div>
      {!settings && (
        <section className="panel section-title mb-5">
          <h2>Application ID</h2>
          <CopyId key={appId} value={app.id} />
        </section>
      )}
      {!settings && (
        <Suspense fallback={<p role="status">Loading monitors…</p>}>
          <Monitors key={appId} appId={appId} api={api} user={user} />
        </Suspense>
      )}
      <Preferences
        key={appId + String(settings)}
        app={app}
        api={api}
        user={user}
        settings={settings}
      />
      {settings && <DeleteApplication key={appId} app={app} api={api} user={user} />}
      <div className="mt-3 flex justify-end">
        <Freshness query={query} />
      </div>
    </div>
  );
}
