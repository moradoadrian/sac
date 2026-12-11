import { Injectable } from '@nestjs/common';

export interface MetricsSnapshot {
  startedAt: string;
  uptimeSeconds: number;
  requests: {
    total: number;
    status2xx: number;
    status3xx: number;
    status4xx: number;
    status5xx: number;
    avgLatencyMs: number;
    maxLatencyMs: number;
  };
  memory: {
    rssMb: number;
    heapUsedMb: number;
    heapTotalMb: number;
  };
  topRoutes: Array<{
    route: string;
    count: number;
    errors5xx: number;
    avgLatencyMs: number;
  }>;
}

interface RouteBucket {
  count: number;
  errors5xx: number;
  totalDurationMs: number;
}

const UUID_SEGMENT_REGEX =
  /\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?=\/|$)/gi;
const NUMERIC_SEGMENT_REGEX = /\/\d+(?=\/|$)/g;

export function sanitizePathForMetrics(rawUrl: string): string {
  const pathOnly = rawUrl.split('?')[0] || '/';
  return pathOnly
    .replace(UUID_SEGMENT_REGEX, '/:id')
    .replace(NUMERIC_SEGMENT_REGEX, '/:num')
    .slice(0, 120);
}

@Injectable()
export class ApiMetricsService {
  private readonly startedAt = new Date();
  private total = 0;
  private status2xx = 0;
  private status3xx = 0;
  private status4xx = 0;
  private status5xx = 0;
  private totalDurationMs = 0;
  private maxLatencyMs = 0;
  private readonly routes = new Map<string, RouteBucket>();
  private readonly maxTrackedRoutes = 100;

  recordRequest(method: string, rawUrl: string, statusCode: number, durationMs: number): void {
    const safeDuration = Math.max(0, Math.round(durationMs));
    this.total += 1;
    this.totalDurationMs += safeDuration;
    if (safeDuration > this.maxLatencyMs) {
      this.maxLatencyMs = safeDuration;
    }

    if (statusCode >= 500) {
      this.status5xx += 1;
    } else if (statusCode >= 400) {
      this.status4xx += 1;
    } else if (statusCode >= 300) {
      this.status3xx += 1;
    } else if (statusCode >= 200) {
      this.status2xx += 1;
    }

    const key = `${method.toUpperCase()} ${sanitizePathForMetrics(rawUrl)}`;
    let bucket = this.routes.get(key);
    if (!bucket) {
      if (this.routes.size >= this.maxTrackedRoutes) {
        return;
      }
      bucket = { count: 0, errors5xx: 0, totalDurationMs: 0 };
      this.routes.set(key, bucket);
    }
    bucket.count += 1;
    bucket.totalDurationMs += safeDuration;
    if (statusCode >= 500) {
      bucket.errors5xx += 1;
    }
  }

  getSnapshot(): MetricsSnapshot {
    const mem = process.memoryUsage();
    const toMb = (bytes: number) => Math.round((bytes / (1024 * 1024)) * 10) / 10;

    const topRoutes = Array.from(this.routes.entries())
      .map(([route, b]) => ({
        route,
        count: b.count,
        errors5xx: b.errors5xx,
        avgLatencyMs: b.count > 0 ? Math.round((b.totalDurationMs / b.count) * 10) / 10 : 0,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 15);

    return {
      startedAt: this.startedAt.toISOString(),
      uptimeSeconds: Math.floor((Date.now() - this.startedAt.getTime()) / 1000),
      requests: {
        total: this.total,
        status2xx: this.status2xx,
        status3xx: this.status3xx,
        status4xx: this.status4xx,
        status5xx: this.status5xx,
        avgLatencyMs:
          this.total > 0 ? Math.round((this.totalDurationMs / this.total) * 10) / 10 : 0,
        maxLatencyMs: this.maxLatencyMs,
      },
      memory: {
        rssMb: toMb(mem.rss),
        heapUsedMb: toMb(mem.heapUsed),
        heapTotalMb: toMb(mem.heapTotal),
      },
      topRoutes,
    };
  }
}
