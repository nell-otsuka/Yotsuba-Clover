import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SliderBar } from '../../../components/ui/SliderBar';
import { TouchPlayerLayout } from '../TouchPlayerLayout';

describe('TouchPlayerLayout', () => {
  it('keeps the controls on screen when the seek bar is touched', () => {
    const onActivity = vi.fn();
    render(
      <TouchPlayerLayout
        visible
        title="Sample Show"
        playback={{
          isPlaying: true, loading: false, failed: false, scrubbing: false, isFullscreen: false, playLock: null,
        }}
        actions={{
          onBack: vi.fn(), onTogglePlay: vi.fn(), onSkipDelta: vi.fn(), onToggleFullscreen: vi.fn(),
          onToggleControls: vi.fn(), onActivity, onHold: vi.fn(),
        }}
        slots={{
          actions: null, time: null, skipButton: null,
          seekBar: <SliderBar valuePct={10} onChangePct={() => {}} ariaLabel="Seek" />,
        }}
      />
    );
    const seekBar = screen.getByRole('slider', { name: 'Seek' });
    fireEvent.pointerDown(seekBar, { pointerType: 'touch', pointerId: 1 });
    expect(onActivity).toHaveBeenCalledTimes(1);
    fireEvent.pointerUp(seekBar, { pointerType: 'touch', pointerId: 1 });
    expect(onActivity).toHaveBeenCalledTimes(2);
  });
});
