import { describe, expect, it } from 'vitest';
import { ServiceHealth } from '../../types';
import { summarizeServices } from '../serviceHealth';

const services = (...statuses: ServiceHealth['status'][]) =>
  statuses.map((status, i) => ({ id: String(i), status }) as ServiceHealth);

describe('summarizeServices', () => {
  it('reports every service as healthy only when all of them are', () => {
    expect(summarizeServices(services('healthy', 'healthy'))).toEqual({
      tone: 'healthy',
      label: 'All 2 Containers Healthy',
    });
  });

  it('warns with the healthy count when a service has a problem', () => {
    expect(summarizeServices(services('healthy', 'warning', 'healthy'))).toEqual({
      tone: 'warning',
      label: '2 / 3 Containers Healthy',
    });
    expect(summarizeServices(services('warning')).label).toBe('0 / 1 Containers Healthy');
  });

  it('leaves out services that could not be checked', () => {
    expect(summarizeServices(services('healthy', 'unknown'))).toEqual({
      tone: 'healthy',
      label: 'All 1 Containers Healthy',
    });
    expect(summarizeServices(services('warning', 'unknown')).label).toBe('0 / 1 Containers Healthy');
    expect(summarizeServices(services('unknown')).tone).toBe('checking');
  });

  it('does not claim anything before the first check', () => {
    expect(summarizeServices([]).tone).toBe('checking');
  });
});
