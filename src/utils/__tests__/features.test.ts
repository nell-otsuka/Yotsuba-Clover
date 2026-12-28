import { describe, expect, it } from 'vitest';
import { FULL_HOST, OptionalService, readFeatures } from '../features';

describe('readFeatures', () => {
  const hasSchedule = (services: OptionalService[]) =>
    readFeatures({ ...FULL_HOST, services }).schedule;

  it('shows the schedule as soon as one service knows dates', () => {
    expect(hasSchedule(['seerr'])).toBe(true);
    expect(hasSchedule(['sonarr'])).toBe(true);
    expect(hasSchedule(['radarr'])).toBe(true);
    expect(hasSchedule(['qbit', 'bazarr'])).toBe(false);
  });
});
