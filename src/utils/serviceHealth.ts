import { ServiceHealth } from '../types';

export type HealthTone = 'checking' | 'healthy' | 'warning';

export function summarizeServices(services: ServiceHealth[]): { tone: HealthTone; label: string } {
  if (services.length === 0) return { tone: 'checking', label: 'Checking Containers' };
  const healthy = services.filter((s) => s.status === 'healthy').length;
  return healthy === services.length
    ? { tone: 'healthy', label: `All ${services.length} Containers Healthy` }
    : { tone: 'warning', label: `${healthy} / ${services.length} Containers Healthy` };
}
