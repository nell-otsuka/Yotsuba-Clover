import { describe, expect, it, vi } from 'vitest';
import { createDownload } from '../../../utils/__tests__/fixtures';
import { listActions } from '../downloadActions';

const actions = {
  onRetry: vi.fn(),
  onPickRelease: vi.fn(),
  onSearchSubtitles: vi.fn(),
  onCancel: vi.fn(),
  onDismiss: vi.fn(),
};

describe('listActions', () => {
  it('offers another release beside the same one after a failure', () => {
    const failed = createDownload({ step: 'failed', startedBy: 'app' });
    const { main, second, menu } = listActions(failed, actions);
    main?.onSelect();
    second?.onSelect();
    menu[0].onSelect();
    expect(actions.onRetry).toHaveBeenCalledWith(failed);
    expect(actions.onPickRelease).toHaveBeenCalledWith(failed);
    expect(actions.onCancel).toHaveBeenCalledWith(failed);
    expect(menu).toHaveLength(1);
  });
});
