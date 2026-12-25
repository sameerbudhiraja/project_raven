import { useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { ChartNoAxesColumn, ChevronDown } from 'lucide-react';
import { Failure } from './common.jsx';

const hourMs = 3_600_000;
const resultColors = { PASS: 'text-emerald-700', FAIL: 'text-rose-700', UNKNOWN: 'text-amber-800' };

function bucketColor(bucket) {
  if (!bucket) return 'bg-slate-200';
  if (bucket.fail) return 'bg-rose-500';
  if (bucket.unknown) return 'bg-amber-400';
  return 'bg-emerald-500';
}

const formatTime = (iso) =>
  new Date(iso).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
function percent(count, total) {
  return total ? ((count / total) * 100).toFixed(1) + '%' : '—';
}

export function MonitorHistory(props) {
  const [isExpanded, setExpanded] = useState(false);
  return (
    <div className="w-full min-w-0">
      <button
        className="flex items-center gap-2 font-medium text-indigo-700"
        aria-expanded={isExpanded}
        onClick={() => setExpanded(!isExpanded)}
      >
        <ChartNoAxesColumn size={17} /> History{' '}
        <ChevronDown size={15} className={isExpanded ? 'rotate-180' : ''} />
      </button>
      {isExpanded && <History {...props} />}
    </div>
  );
}

function History({ item, appId, user, api }) {
  const key = [user.id, 'app', appId, 'monitors', item.id];
  const refetchInterval = item.state === 'ACTIVE' ? 30000 : false;
  const series = useQuery({
    queryKey: [...key, 'series'],
    queryFn: () => api.series(item.id),
    refetchInterval,
  });
  const incidents = useQuery({
    queryKey: [...key, 'incidents'],
    queryFn: () => api.incidents(appId, item.id),
    refetchInterval,
  });
  const checks = useInfiniteQuery({
    queryKey: [...key, 'checks'],
    initialPageParam: null,
    queryFn: ({ pageParam }) => api.checks(item.id, pageParam),
    getNextPageParam: (last) => last.next,
    refetchInterval,
  });
  const error = series.error ?? checks.error ?? incidents.error;
  if (error)
    return (
      <Failure
        error={error}
        retry={() => {
          void checks.refetch();
          void series.refetch();
          void incidents.refetch();
        }}
      />
    );
  if (!series.data || !checks.data || !incidents.data) return <p role="status">Loading history…</p>;
  const hours = series.data.items;
  const latest = Math.floor(series.dataUpdatedAt / hourMs) * hourMs;
  const total = hours.reduce(
    (sum, bucket) => ({
      pass: sum.pass + bucket.pass,
      fail: sum.fail + bucket.fail,
      unknown: sum.unknown + bucket.unknown,
      durationSumMs: sum.durationSumMs + (bucket.meanMs ?? 0) * bucket.durationCount,
      durationCount: sum.durationCount + bucket.durationCount,
    }),
    { pass: 0, fail: 0, unknown: 0, durationSumMs: 0, durationCount: 0 },
  );
  const knownCount = total.pass + total.fail;
  const rows = checks.data.pages.flatMap((page) => page.items);
  return (
    <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
      <strong>Scheduled checks · hourly summary</strong>
      <div className="my-3 grid grid-cols-3 gap-2">
        {Object.entries({
          Uptime: percent(total.pass, knownCount),
          Coverage: percent(knownCount, knownCount + total.unknown),
          'Avg. latency': total.durationCount
            ? Math.round(total.durationSumMs / total.durationCount) + ' ms'
            : '—',
        }).map(([key, value]) => (
          <div key={key}>
            <small>{key}</small>
            <strong className="text-lg">{value}</strong>
          </div>
        ))}
      </div>
      <div className="flex gap-1" aria-label="Hourly results">
        {Array.from({ length: 24 }, (_, i) => {
          const timestamp = latest - (23 - i) * hourMs;
          const bucket = hours.find((bucket) => Date.parse(bucket.hour) === timestamp);
          const title =
            formatTime(new Date(timestamp).toISOString()) +
            ' · ' +
            (bucket
              ? bucket.pass + ' passed, ' + bucket.fail + ' failed, ' + bucket.unknown + ' unknown'
              : 'No samples');
          return (
            <span
              key={timestamp}
              role="img"
              aria-label={title}
              title={title}
              className={'h-7 flex-1 rounded-sm ' + bucketColor(bucket)}
            />
          );
        })}
      </div>
      <div className="mt-2 flex flex-wrap justify-between gap-1 text-xs text-slate-600">
        <span>
          {total.pass} passed · {total.fail} failed · {total.unknown} unknown
        </span>
        <span>Newest on right</span>
      </div>
      <p>
        Uptime excludes unknown checks. Coverage shows how many checks returned a definite result.
      </p>
      <div className="mt-5">
        <strong>Recent incidents</strong>
        {incidents.data.items.length === 0 && <p>No incidents recorded.</p>}
        {incidents.data.items.map((incident) => (
          <div key={incident.id} className="mt-2 rounded-lg bg-white p-3">
            <strong className={incident.state === 'OPEN' ? 'text-rose-700' : 'text-emerald-700'}>
              {incident.state}
            </strong>{' '}
            · {incident.reason}
            <small>
              Opened {formatTime(incident.openedAt)}
              {incident.resolvedAt ? ' · Resolved ' + formatTime(incident.resolvedAt) : ''}
            </small>
          </div>
        ))}
      </div>
      <div className="mt-5">
        <strong>Recent checks · last 24 hours</strong>
        {!rows.length && <p>No scheduled checks yet. Manual checks are excluded.</p>}
        {rows.map((row) => (
          <div
            key={row.id}
            className="mt-2 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-2 text-xs"
          >
            <span className="mr-auto">{formatTime(row.scheduledAt)}</span>
            <strong className={resultColors[row.outcome]}>{row.outcome}</strong>
            {row.reason !== 'PASS' && row.reason} {row.status && ' HTTP ' + row.status}{' '}
            {row.durationMs !== null && row.durationMs + ' ms'}
          </div>
        ))}
        {checks.hasNextPage && (
          <button
            className="secondary mt-3"
            disabled={checks.isFetching}
            onClick={() => checks.fetchNextPage()}
          >
            Older checks
          </button>
        )}
      </div>
    </div>
  );
}
