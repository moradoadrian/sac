import type { DashboardMetrics } from '@sac/shared-types';
import { http } from './http';

export const dashboardService = {
  async getSummary(): Promise<DashboardMetrics> {
    const { data } = await http.get<DashboardMetrics>('/dashboard/summary');
    return data;
  },
};
