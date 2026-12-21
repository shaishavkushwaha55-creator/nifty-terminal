import { describe, it, expect } from 'vitest';
import { SILENT_MS, followLabel } from '../src/app/SimClock';

describe('a following device says what the other device does (0.27.1)', () => {
  it('live, paused, closed, not known yet, and no news', () => {
    expect(followLabel(1, 2_000, false).text).toBe('LIVE');
    expect(followLabel(0, 600_000, false).text).toBe('PAUSED');                      // paused: silence is normal
    expect(followLabel(1, 2_000, true).text).toBe('CLOSED');
    expect(followLabel(null, 600_000, false).text).toBe('FOLLOWING');               // that device has an older page open and does not say
    expect(followLabel(10, SILENT_MS + 1, false).text).toBe('WAITING');              // it should be running, but nothing comes
    expect(followLabel(10, SILENT_MS, false).text).toBe('LIVE');
  });
});
