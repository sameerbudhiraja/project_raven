import { lazy, Suspense } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Activity, ArrowLeft } from 'lucide-react';
import { dashboardWindows } from '../../../shared/schemas/dashboard.schema.js';
import { useDashboard } from '../api/useDashboard.js';
import { Failure, Freshness, Loading } from '../components/common.jsx';
import { MetricCards } from '../components/dashboard/MetricCards.jsx';
import { MonitorTable } from '../components/dashboard/MonitorTable.jsx';
import { HistoryTable } from '../components/dashboard/HistoryTable.jsx';
import { monitorLabel } from '../components/dashboard/format.js';

const Charts = lazy(() => import('../components/dashboard/Charts.jsx'));

export default function Dashboard({ api, user }) {
  const [params, setParams] = useSearchParams();
  const selectedWindow = params.get('window');
  const window = dashboardWindows.includes(selectedWindow) ? selectedWindow : '24h';
  const monitorId = params.get('monitorId') ?? '';
  function selectMonitor(id) {
    setParams(id ? { window, monitorId: id } : { window });
  }
  const query = useDashboard(api, user.id, window);
  if (query.isPending) return <Loading />;
  if (query.error) return <Failure error={query.error} retry={() => query.refetch()} />;
  const data = query.data;
  const selected = data.monitors.find((item) => item.id === monitorId);
  if (monitorId && !selected)
    return (
      <div className="panel section-title">
        <h1>Monitor unavailable</h1>
        <p>This monitor is archived or unavailable to this account.</p>
        <Link className="secondary mt-5" to="/dashboard">
          <ArrowLeft /> All monitors
        </Link>
      </div>
    );
  if (!data.monitors.length)
    return (
      <div className="empty panel">
        <Activity className="text-indigo-600" size={40} />
        <h2>Start monitoring</h2>
        <p>Create a monitor in an application and activate its schedule to see check results.</p>
        <Link className="primary" to="/apps">
          View applications
        </Link>
      </div>
    );
  const report = selected ?? data.overall;
  return (
    <div className="grid min-w-0 grid-cols-1 gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1>Monitoring dashboard</h1>
        <Freshness query={query} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <select
          className="w-full max-w-md min-w-0 truncate rounded-lg border border-slate-300 bg-white px-3 py-2 font-medium"
          aria-label="Monitor"
          value={monitorId}
          onChange={(e) => selectMonitor(e.target.value)}
        >
          <option value="">All monitors ({data.monitors.length})</option>
          {data.monitors.map((item) => (
            <option key={item.id} value={item.id}>
              {monitorLabel(item)}
            </option>
          ))}
        </select>
        <div
          role="group"
          aria-label="Time window"
          className="flex rounded-lg border border-slate-200 bg-white p-1"
        >
          {dashboardWindows.map((value) => (
            <button
              key={value}
              aria-pressed={window === value}
              className="rounded-md px-4 py-1 text-sm font-medium text-slate-600 hover:bg-slate-50 aria-pressed:bg-indigo-600 aria-pressed:text-white"
              onClick={() => setParams({ window: value, ...(monitorId && { monitorId }) })}
            >
              {value}
            </button>
          ))}
        </div>
      </div>
      <MetricCards metrics={report.metrics} />
      <div className="text-xs leading-relaxed text-slate-600">
        {data.bucketMinutes}-minute intervals · Times shown locally. Uptime counts passing checks.
        Availability weights each check by its scheduled interval. Both exclude unknown results.
        Coverage shows the share of checks with a definite result.
      </div>
      <MonitorTable data={data} monitorId={monitorId} onSelect={selectMonitor} />
      <Suspense fallback={<p role="status">Loading charts…</p>}>
        <Charts report={report} bucketMinutes={data.bucketMinutes} />
      </Suspense>
      {['incidents', 'checks'].map((collection) => (
        <HistoryTable
          key={collection + ':' + window + ':' + monitorId}
          collection={collection}
          api={api}
          ownerId={user.id}
          window={window}
          monitorId={monitorId}
          monitors={data.monitors}
        />
      ))}
    </div>
  );
}
