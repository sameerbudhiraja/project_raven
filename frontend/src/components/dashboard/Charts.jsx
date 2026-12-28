import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Card } from '../ui/card.jsx';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../ui/table.jsx';
import { dateTime, latency, percent, reasonLabel } from './format.js';

const uptimeLines = [
  ['uptime', 'Uptime', '#008567'],
  ['coverage', 'Coverage', '#6069d9'],
];
const responseLines = [
  ['meanMs', 'Mean', '#475569'],
  ['p50Ms', 'p50', '#008567'],
  ['p95Ms', 'p95', '#545edc'],
  ['p99Ms', 'p99', '#ce651e'],
];
const checkBars = [
  ['pass', 'Passed', '#14a17e'],
  ['fail', 'Failed', '#e05263'],
  ['unknown', 'Unknown', '#e5a234'],
];
const tick = { fontSize: 11, fill: '#64748b' };
const grid = <CartesianGrid strokeDasharray="3 4" stroke="#e2e8f0" vertical={false} />;

function ChartCard({ title, legend = [], empty, children }) {
  return (
    <Card className="min-w-0 gap-4 px-4 py-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2>{title}</h2>
        <div className="flex flex-wrap gap-3">
          {legend.map(([, label, color]) => (
            <span key={label} className="flex items-center gap-1 text-xs text-slate-600">
              <span className="size-2 rounded-full" style={{ backgroundColor: color }} />
              {label}
            </span>
          ))}
        </div>
      </div>
      <div className="h-48 min-w-0 overflow-clip">
        {empty ? (
          <div className="grid h-full place-items-center text-center text-sm text-slate-500">
            {empty}
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            {children}
          </ResponsiveContainer>
        )}
      </div>
    </Card>
  );
}

function timeAxis(bucketMinutes) {
  const format = new Intl.DateTimeFormat(undefined, {
    ...(bucketMinutes >= 360 ? { month: 'short', day: 'numeric' } : {}),
    hour: '2-digit',
    minute: '2-digit',
  });
  return (
    <XAxis
      dataKey="start"
      tickFormatter={(value) => format.format(new Date(value))}
      tick={tick}
      axisLine={false}
      tickLine={false}
      tickMargin={9}
      minTickGap={24}
    />
  );
}

function Trend({ title, lines, series, bucketMinutes, formatValue, empty, isRatio = false }) {
  return (
    <ChartCard title={title} legend={lines} empty={empty}>
      <LineChart data={series} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
        {grid}
        {timeAxis(bucketMinutes)}
        <YAxis
          tick={tick}
          tickLine={false}
          axisLine={false}
          width={52}
          domain={isRatio ? [0, 1] : [0, 'auto']}
          tickFormatter={isRatio ? (value) => Math.round(value * 100) + '%' : undefined}
        />
        <Tooltip labelFormatter={dateTime} formatter={formatValue} />
        {lines.map(([key, name, color], index) => (
          <Line
            key={key}
            name={name}
            dataKey={key}
            stroke={color}
            strokeWidth={2}
            strokeDasharray={index % 2 ? '5 4' : undefined}
            dot={{ r: 2, fill: color }}
            connectNulls={false}
            isAnimationActive={false}
          />
        ))}
      </LineChart>
    </ChartCard>
  );
}

function BucketTable({ series }) {
  return (
    <details className="min-w-0 rounded-xl border border-slate-200 bg-white">
      <summary className="cursor-pointer px-5 py-3 font-medium">View chart data</summary>
      <Table aria-label="Chart data" className="text-xs tabular-nums">
        <TableHeader>
          <TableRow>
            {[
              'Bucket start',
              'Passed',
              'Failed',
              'Unknown',
              'Uptime',
              'Coverage',
              'Mean',
              'p50',
              'p95',
              'p99',
            ].map((name) => (
              <TableHead key={name}>{name}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {series.map((row) => (
            <TableRow key={row.start}>
              <TableCell>{dateTime(row.start)}</TableCell>
              <TableCell>{row.pass}</TableCell>
              <TableCell>{row.fail}</TableCell>
              <TableCell>{row.unknown}</TableCell>
              <TableCell>{percent(row.uptime)}</TableCell>
              <TableCell>{percent(row.coverage)}</TableCell>
              {responseLines.map(([key]) => (
                <TableCell key={key}>{latency(row[key])}</TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </details>
  );
}

export default function Charts({ report, bucketMinutes }) {
  const { metrics, series, failures } = report;
  const empty = !metrics.total && 'No scheduled checks in this window.';
  return (
    <>
      <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2">
        <Trend
          title="Uptime history"
          lines={uptimeLines}
          series={series}
          bucketMinutes={bucketMinutes}
          formatValue={percent}
          empty={empty}
          isRatio
        />
        <Trend
          title="Response time · ms"
          lines={responseLines}
          series={series}
          bucketMinutes={bucketMinutes}
          formatValue={latency}
          empty={!metrics.durationCount && 'No completed HTTP responses.'}
        />
        <ChartCard title="Check outcomes" legend={checkBars} empty={empty}>
          <BarChart data={series} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
            {grid}
            {timeAxis(bucketMinutes)}
            <YAxis tick={tick} allowDecimals={false} tickLine={false} axisLine={false} width={43} />
            <Tooltip labelFormatter={dateTime} />
            {checkBars.map(([key, name, color]) => (
              <Bar
                key={key}
                name={name}
                dataKey={key}
                stackId="checks"
                fill={color}
                maxBarSize={25}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ChartCard>
        <ChartCard
          title="Failure distribution"
          empty={empty || (!failures.length && 'No failed checks in this window.')}
        >
          <BarChart layout="vertical" data={failures} margin={{ right: 40, left: 0 }}>
            <XAxis type="number" hide />
            <YAxis
              type="category"
              dataKey="reason"
              tickFormatter={reasonLabel}
              tick={tick}
              width={115}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip labelFormatter={reasonLabel} cursor={{ fill: '#f8fafc' }} />
            <Bar
              name="Failures"
              dataKey="count"
              fill="#e05263"
              radius={[0, 4, 4, 0]}
              maxBarSize={26}
              isAnimationActive={false}
              label={{ position: 'right', fontSize: 12, fill: '#475569' }}
            />
          </BarChart>
        </ChartCard>
      </div>
      <BucketTable series={series} />
    </>
  );
}
