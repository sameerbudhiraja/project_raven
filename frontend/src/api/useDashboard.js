import { useQuery, useQueryClient } from '@tanstack/react-query';

const refreshMs = 15000;

export function useDashboard(api, ownerId, window) {
  const client = useQueryClient();
  const queryKey = [ownerId, 'dashboard', window];
  const query = useQuery({
    queryKey,
    queryFn: () => api.dashboard(window),
    staleTime: refreshMs,
    refetchInterval: refreshMs,
    refetchOnMount: 'always',
  });
  return {
    ...query,
    refetch: () => client.invalidateQueries({ queryKey: [ownerId, 'dashboard'] }),
  };
}

export function useDashboardHistory(api, ownerId, collection, filters) {
  return useQuery({
    queryKey: [ownerId, 'dashboard', filters.window, collection, filters],
    queryFn: () =>
      collection === 'checks' ? api.dashboardChecks(filters) : api.dashboardIncidents(filters),
    staleTime: refreshMs,
    refetchInterval: filters.cursor ? false : refreshMs,
    refetchOnMount: 'always',
  });
}
