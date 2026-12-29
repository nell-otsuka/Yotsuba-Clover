import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Trash2 } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import { ActionMenu } from '../ActionMenu';
import { ConfirmDialog } from '../../modals/ConfirmDialog';

describe('ActionMenu', () => {
  it('gets the focus back after a question it opened is closed', async () => {
    const user = userEvent.setup();
    function Page() {
      const [isAsking, setIsAsking] = useState(false);
      return (
        <>
          <ActionMenu ariaLabel="More" actions={[{ label: 'Delete', icon: Trash2, onSelect: () => setIsAsking(true) }]} />
          <ConfirmDialog
            request={isAsking ? { title: 'Delete It?', message: 'It is gone then', confirmLabel: 'Delete', onConfirm: () => undefined } : null}
            onClose={() => setIsAsking(false)}
          />
        </>
      );
    }
    render(<Page />);
    await user.click(screen.getByRole('button', { name: 'More' }));
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'More' })).toHaveFocus();
  });
});
