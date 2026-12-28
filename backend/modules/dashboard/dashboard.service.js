import { historyRetentionDays } from '../monitoring/rules.js';
import { dayMs } from '../../utils/time.js';
import { cursors, historyPage } from '../../utils/pagination.js';
import { dashboardRange, summarizeDashboard } from './dashboard.metrics.js';
import {
  aggregateChecks,
  countFailures,
  listDashboardMonitors,
  readHistory,
} from './dashboard.repository.js';

export class DashboardService {
  constructor(db, cursorSecret, clock = () => new Date()) {
    this.db = db;
    this.cursorSecret = cursorSecret;
    this.clock = clock;
  }

  async overview(ownerId, { window }) {
    const range = dashboardRange(window, this.clock());
    return this.db.$transaction(
      async (tx) => {
        const monitors = await listDashboardMonitors(tx, ownerId);
        const ids = monitors.map((item) => item.id);
        if (!ids.length) return summarizeDashboard([], [], [], range);
        const rows = await aggregateChecks(tx, ids, range);
        const failures = await countFailures(tx, ids, range);
        return summarizeDashboard(monitors, rows, failures, range);
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async history(ownerId, collection, { limit, cursor, ...filters }) {
    const codec = cursors(this.cursorSecret, 'dashboard:' + collection + JSON.stringify(filters));
    const after = codec.decode(ownerId, cursor);
    const to = this.clock();
    const range =
      filters.window === 'retained'
        ? { from: new Date(to.getTime() - historyRetentionDays * dayMs), to }
        : dashboardRange(filters.window, to);
    const rows = await readHistory(this.db, ownerId, collection, filters, range, after, limit + 1);
    return historyPage(
      rows,
      limit,
      collection === 'checks' ? 'scheduledAt' : 'openedAt',
      codec,
      ownerId,
    );
  }
}
