import { Activity, CircleCheck, Clock3, ListChecks } from 'lucide-react';
import { Card } from '../ui/card.jsx';
import { latency, percent } from './format.js';

function MetricCard({ title, value, detail, icon: Icon }) {
  return (
    <Card className="min-w-0 gap-2 p-4">
      <div className="flex items-center justify-between gap-1 text-xs font-medium text-slate-600">
        {title}
        <Icon className="text-indigo-500" size={16} />
      </div>
      <div className="text-xl font-semibold tracking-tight tabular-nums sm:text-2xl">{value}</div>
      <div className="text-xs text-slate-500">{detail}</div>
    </Card>
  );
}

export function MetricCards({ metrics }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <MetricCard
        icon={Activity}
        title="Availability"
        value={percent(metrics.availability)}
        detail="Weighted by check interval"
      />
      <MetricCard
        icon={CircleCheck}
        title="Sample uptime"
        value={percent(metrics.uptime)}
        detail={percent(metrics.coverage) + ' coverage'}
      />
      <MetricCard
        icon={Clock3}
        title="Mean response"
        value={latency(metrics.meanMs)}
        detail={
          <span className="flex flex-wrap gap-x-2 gap-y-1">
            <span>p50 {latency(metrics.p50Ms)}</span>
            <span>p95 {latency(metrics.p95Ms)}</span>
            <span>p99 {latency(metrics.p99Ms)}</span>
          </span>
        }
      />
      <MetricCard
        icon={ListChecks}
        title="Scheduled checks"
        value={metrics.total.toLocaleString()}
        detail={
          metrics.pass.toLocaleString() +
          ' passed · ' +
          metrics.fail.toLocaleString() +
          ' failed · ' +
          metrics.unknown.toLocaleString() +
          ' unknown'
        }
      />
    </div>
  );
}
