import type { ServiceHealth } from '../types';

export type HealthTone = 'checking' | 'healthy' | 'warning';

export interface HealthSummary {
  tone: HealthTone;
  label: string;
}

/** One word on all services, for the side bar and the System page. */
export function summarizeServices(
  services: ServiceHealth[],
  isServerAnswering = true
): HealthSummary {
  if (!isServerAnswering) return { tone: 'warning', label: 'Yotsuba Does Not Answer' };
  const checked = services.filter((s) => s.status !== 'unknown');
  if (checked.length === 0) return { tone: 'checking', label: 'Checking Services' };
  const healthy = checked.filter((s) => s.status === 'healthy').length;
  return healthy === checked.length
    ? { tone: 'healthy', label: checked.length === 1 ? 'Healthy' : `All ${checked.length} Healthy` }
    : { tone: 'warning', label: `${healthy} / ${checked.length} Healthy` };
}
