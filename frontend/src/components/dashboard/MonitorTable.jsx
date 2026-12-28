import { Link } from 'react-router';
import { ArrowUpRight, CircleAlert } from 'lucide-react';
import { Card } from '../ui/card.jsx';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../ui/table.jsx';
import { latency, percent } from './format.js';

function status(item) {
  if (item.state === 'PAUSED') return ['Paused', 'bg-slate-100 text-slate-600'];
  if (item.state === 'DRAFT') return ['Draft', 'bg-slate-100 text-slate-600'];
  if (item.coverage === 'UNKNOWN') return ['Unknown', 'bg-amber-50 text-amber-800'];
  if (item.recovering) return ['Recovering · 1/2', 'bg-amber-50 text-amber-800'];
  if (item.health === 'UP') return ['Up', 'bg-emerald-50 text-emerald-700'];
  if (item.health === 'DOWN') return ['Down', 'bg-rose-50 text-rose-700'];
  return ['Suspect', 'bg-amber-50 text-amber-800'];
}

function MonitorRow({ item, selected, onSelect }) {
  const [label, color] = status(item);
  const { application, metrics } = item;
  return (
    <TableRow data-state={selected ? 'selected' : undefined}>
      <TableCell className="pl-5">
        <button
          type="button"
          aria-pressed={selected}
          className="block max-w-64 truncate font-medium text-indigo-700 hover:underline"
          title={item.url}
          onClick={() => onSelect(selected ? '' : item.id)}
        >
          {item.url}
        </button>
        <Link
          className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-indigo-600"
          to={'/apps/' + application.id}
        >
          <span className="max-w-56 truncate">
            {application.serviceName} · {application.environment}
          </span>
          <ArrowUpRight size={13} />
        </Link>
      </TableCell>
      <TableCell>
        <span
          className={
            'inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-xs font-medium ' + color
          }
        >
          <span className="size-1.5 rounded-full bg-current" />
          {label}
        </span>
        {item.incidentId && (
          <div className="mt-1 flex items-center gap-1 text-xs text-rose-700">
            <CircleAlert size={13} /> Open incident
          </div>
        )}
      </TableCell>
      <TableCell>{percent(metrics.availability)}</TableCell>
      <TableCell>{percent(metrics.uptime)}</TableCell>
      <TableCell>{percent(metrics.coverage)}</TableCell>
      <TableCell>{latency(metrics.meanMs)}</TableCell>
      <TableCell>{latency(metrics.p95Ms)}</TableCell>
      <TableCell className="pr-5">
        {metrics.fail} / {metrics.total}
      </TableCell>
    </TableRow>
  );
}

export function MonitorTable({ data, monitorId, onSelect }) {
  return (
    <Card className="min-w-0 gap-3 overflow-hidden py-4">
      <div className="flex flex-wrap items-center justify-between gap-2 px-5">
        <h2>All monitors</h2>
        <span className="text-xs text-slate-600">
          {data.activeCount} active · {data.openIncidentCount} open incidents
        </span>
      </div>
      <Table aria-label="All monitors" className="text-xs tabular-nums">
        <TableHeader className="bg-slate-50">
          <TableRow>
            {[
              'Endpoint',
              'Status',
              'Availability',
              'Uptime',
              'Coverage',
              'Mean',
              'p95',
              'Failed / total',
            ].map((label) => (
              <TableHead key={label} className="first:pl-5 last:pr-5">
                {label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.monitors.map((item) => (
            <MonitorRow
              key={item.id}
              item={item}
              selected={monitorId === item.id}
              onSelect={onSelect}
            />
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}
