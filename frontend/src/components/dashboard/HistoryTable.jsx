import { useState } from 'react';
import { Card } from '../ui/card.jsx';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../ui/table.jsx';
import { Failure } from '../common.jsx';
import { useDashboardHistory } from '../../api/useDashboard.js';
import { dateTime, latency, monitorLabel, reasonLabel } from './format.js';

const outcomes = { PASS: 'Passed', FAIL: 'Failed', UNKNOWN: 'Unknown' };
const states = { OPEN: 'Open', RESOLVED: 'Resolved' };
const tones = {
  PASS: 'text-emerald-700',
  FAIL: 'text-rose-700',
  UNKNOWN: 'text-amber-700',
  OPEN: 'text-rose-700',
  RESOLVED: 'text-emerald-700',
};

function CheckCells({ row }) {
  return (
    <>
      <TableCell>{dateTime(row.scheduledAt)}</TableCell>
      <TableCell className={tones[row.outcome]}>{outcomes[row.outcome]}</TableCell>
      <TableCell>{row.status ?? '—'}</TableCell>
      <TableCell>{row.status === null ? '—' : latency(row.durationMs)}</TableCell>
      <TableCell>{reasonLabel(row.reason)}</TableCell>
    </>
  );
}

function IncidentCells({ row }) {
  return (
    <>
      <TableCell className={tones[row.state]}>{states[row.state]}</TableCell>
      <TableCell>{reasonLabel(row.reason)}</TableCell>
      <TableCell>{dateTime(row.firstFailedAt)}</TableCell>
      <TableCell>{dateTime(row.openedAt)}</TableCell>
      <TableCell>{row.recoveredAt ? dateTime(row.recoveredAt) : '—'}</TableCell>
      <TableCell>{row.resolvedAt ? dateTime(row.resolvedAt) : '—'}</TableCell>
    </>
  );
}

export function HistoryTable({ api, ownerId, collection, window, monitorId, monitors }) {
  const [filter, setFilter] = useState('');
  const [showRetained, setShowRetained] = useState(false);
  const [pages, setPages] = useState([]);
  const cursor = pages.at(-1);
  const isChecks = collection === 'checks';
  const title = isChecks ? 'Scheduled checks' : 'Incident history';
  const columns = isChecks
    ? ['Scheduled', 'Outcome', 'HTTP', 'Response', 'Result']
    : ['State', 'Reason', 'First failure', 'Opened', 'First recovery', 'Resolved'];
  const query = useDashboardHistory(api, ownerId, collection, {
    window: showRetained ? 'retained' : window,
    limit: 10,
    ...(monitorId && { monitorId }),
    ...(cursor && { cursor }),
    ...(filter && { [isChecks ? 'outcome' : 'state']: filter }),
  });
  const next = query.data?.next;
  return (
    <Card className="min-w-0 gap-3 overflow-hidden py-4">
      <div className="flex flex-wrap items-center justify-between gap-2 px-5">
        <h2>{title}</h2>
        <div className="flex flex-wrap items-center gap-3">
          {!isChecks && (
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                className="accent-indigo-600"
                checked={showRetained}
                onChange={(event) => {
                  setShowRetained(event.target.checked);
                  setPages([]);
                }}
              />
              All retained incidents
            </label>
          )}
          <select
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
            aria-label={'Filter ' + collection}
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setPages([]);
            }}
          >
            <option value="">{isChecks ? 'All outcomes' : 'All states'}</option>
            {Object.entries(isChecks ? outcomes : states).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>
      {query.isPending && (
        <p role="status" className="px-5">
          Loading {collection}…
        </p>
      )}
      {query.error && <Failure error={query.error} retry={() => query.refetch()} />}
      {query.data?.items.length === 0 && (
        <p className="px-5 pb-2 text-sm">
          No matching {collection}
          {showRetained ? '' : ' in this window'}.
        </p>
      )}
      {!!query.data?.items.length && (
        <Table aria-label={title} className="text-xs tabular-nums">
          <TableHeader className="bg-slate-50">
            <TableRow>
              <TableHead className="pl-5">Monitor</TableHead>
              {columns.map((name) => (
                <TableHead key={name}>{name}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {query.data.items.map((row) => {
              const monitor = monitors.find((item) => item.id === row.monitorId);
              return (
                <TableRow key={row.id}>
                  <TableCell
                    className="max-w-56 truncate pl-5"
                    title={monitor && monitorLabel(monitor)}
                  >
                    {monitor?.application.serviceName ?? row.monitorId}
                    <small className="truncate">{monitor?.url}</small>
                  </TableCell>
                  {isChecks ? <CheckCells row={row} /> : <IncidentCells row={row} />}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      {(cursor || next) && (
        <div className="flex justify-end gap-2 px-5 text-xs">
          <button
            className="secondary"
            disabled={!cursor || query.isFetching}
            onClick={() => setPages(pages.slice(0, -1))}
          >
            Newer
          </button>
          <button
            className="secondary"
            disabled={!next || query.isFetching}
            onClick={() => setPages([...pages, next])}
          >
            Older
          </button>
        </div>
      )}
    </Card>
  );
}
