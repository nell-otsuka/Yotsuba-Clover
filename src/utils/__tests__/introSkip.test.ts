import { describe, expect, it } from 'vitest';
import { shouldAutoSkipIntro } from '../introSkip';

const intro = { startSec: 0, endSec: 90 };
const fromStart = { enabled: true, alreadySkipped: false, resumeSec: 0, positionSec: 0, intro };

describe('shouldAutoSkipIntro', () => {
  it('skips the opening of an episode that starts from the beginning', () => {
    expect(shouldAutoSkipIntro(fromStart)).toBe(true);
    expect(shouldAutoSkipIntro({ ...fromStart, positionSec: 45 })).toBe(true);
  });

  it('keeps a saved position while the player still shows 0:00 before jumping there', () => {
    expect(shouldAutoSkipIntro({ ...fromStart, resumeSec: 845, positionSec: 0 })).toBe(false);
  });

  it('keeps a position that was saved inside the opening', () => {
    expect(shouldAutoSkipIntro({ ...fromStart, resumeSec: 40, positionSec: 40 })).toBe(false);
  });

  it('treats the first seconds as the beginning', () => {
    expect(shouldAutoSkipIntro({ ...fromStart, resumeSec: 2 })).toBe(true);
  });

  it('skips once, only when turned on, and only inside the opening', () => {
    expect(shouldAutoSkipIntro({ ...fromStart, alreadySkipped: true })).toBe(false);
    expect(shouldAutoSkipIntro({ ...fromStart, enabled: false })).toBe(false);
    expect(shouldAutoSkipIntro({ ...fromStart, positionSec: 91 })).toBe(false);
    expect(shouldAutoSkipIntro({ ...fromStart, intro: null })).toBe(false);
  });

  it('finds an opening that does not start at 0:00', () => {
    const late = { startSec: 120, endSec: 210 };
    expect(shouldAutoSkipIntro({ ...fromStart, intro: late, positionSec: 30 })).toBe(false);
    expect(shouldAutoSkipIntro({ ...fromStart, intro: late, positionSec: 121 })).toBe(true);
  });
});
