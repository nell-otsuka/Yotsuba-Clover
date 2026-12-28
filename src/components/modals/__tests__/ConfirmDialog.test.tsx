import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from '../ConfirmDialog';

describe('ConfirmDialog', () => {
  it('uses unique useId-backed ARIA references per instance and explicit button types', () => {
    render(
      <>
        <ConfirmDialog
          request={{
            title: 'Delete Episode',
            message: 'First confirmation message',
            confirmLabel: 'Delete',
            onConfirm: vi.fn(),
          }}
          onClose={vi.fn()}
        />
        <ConfirmDialog
          request={{
            title: 'Remove User',
            message: 'Second confirmation message',
            confirmLabel: 'Remove',
            onConfirm: vi.fn(),
          }}
          onClose={vi.fn()}
        />
      </>
    );

    const dialogs = screen.getAllByRole('alertdialog');
    expect(dialogs).toHaveLength(2);

    const labelledByIds = dialogs.map((d) => d.getAttribute('aria-labelledby'));
    const describedByIds = dialogs.map((d) => d.getAttribute('aria-describedby'));

    expect(labelledByIds[0]).toBeTruthy();
    expect(labelledByIds[0]).not.toBe('confirm-title');
    expect(labelledByIds[0]).not.toBe(labelledByIds[1]);
    expect(describedByIds[0]).toBeTruthy();
    expect(describedByIds[0]).not.toBe('confirm-message');
    expect(describedByIds[0]).not.toBe(describedByIds[1]);

    for (const button of screen.getAllByRole('button')) {
      expect(button).toHaveAttribute('type', 'button');
    }
  });
});
