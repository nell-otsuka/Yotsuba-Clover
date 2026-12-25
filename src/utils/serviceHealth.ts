import { ServiceHealth } from '../types';

export type HealthTone = 'checking' | 'healthy' | 'warning';

export function summarizeServices(services: ServiceHealth[]): { tone: HealthTone; label: string } {
  const checked = services.filter((s) => s.status !== 'unknown');
  if (checked.length === 0) return { tone: 'checking', label: 'Checking Services' };
  const healthy = checked.filter((s) => s.status === 'healthy').length;
  return healthy === checked.length
    ? { tone: 'healthy', label: checked.length === 1 ? 'Healthy' : `All ${checked.length} Healthy` }
    : { tone: 'warning', label: `${healthy} / ${checked.length} Healthy` };
}
