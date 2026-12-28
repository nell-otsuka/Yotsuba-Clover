import { useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { settingsApi } from '../../../api/settingsApi';
import { LibraryEditor } from '../../../features/libraries/LibraryEditor';
import type { LibraryDraft } from '../../../features/libraries/LibraryEditor';
import { EditorSheetModal } from '../EditorSheetModal';

interface Draft {
  name: string;
}

function NameForm({ shown, onEdited }: { shown: Draft; onEdited: (edited: boolean) => void }) {
  const [name, setName] = useState(shown.name);
  return (
    <input
      aria-label="Name"
      value={name}
      onChange={(e) => {
        setName(e.target.value);
        onEdited(e.target.value !== shown.name);
      }}
    />
  );
}

function renderSheet(value: Draft | null) {
  const onClose = vi.fn();
  const sheet = (next: Draft | null) => (
    <EditorSheetModal
      value={next} ariaLabel={() => 'Editor'} discardMessage="Not saved yet." saving={false} onClose={onClose}
    >
      {({ shown, onEdited }) => <NameForm shown={shown} onEdited={onEdited} />}
    </EditorSheetModal>
  );
  const view = render(sheet(value));
  return { onClose, show: (next: Draft | null) => view.rerender(sheet(next)) };
}

const pressEscape = () => fireEvent.keyDown(window, { key: 'Escape' });
const typeName = (value: string) =>
  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value } });

describe('EditorSheetModal', () => {
  it('asks before it drops changes, and closes right away without any', () => {
    const { onClose } = renderSheet({ name: 'One' });
    typeName('Changed');
    pressEscape();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText('Discard Changes?')).toBeInTheDocument();
    pressEscape();
    typeName('One');
    pressEscape();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('starts clean for what is opened next, also while the last one is leaving', async () => {
    const empty = { name: '' };
    const { onClose, show } = renderSheet(empty);
    typeName('Left over');
    pressEscape();
    show(null);
    show(empty);
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('');
    await waitFor(() => expect(screen.queryByText('Discard Changes?')).not.toBeInTheDocument());
    pressEscape();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it('restores focus to the page trigger when confirming Discard closes both dialogs together', () => {
    const trigger = document.body.appendChild(document.createElement('button'));
    trigger.textContent = 'Open Editor';
    trigger.focus();

    function Harness() {
      const [draft, setDraft] = useState<Draft | null>({ name: 'One' });
      return (
        <EditorSheetModal
          value={draft}
          ariaLabel={() => 'Editor'}
          discardMessage="Not saved yet."
          saving={false}
          onClose={() => setDraft(null)}
        >
          {({ shown, onEdited }) => <NameForm shown={shown} onEdited={onEdited} />}
        </EditorSheetModal>
      );
    }

    render(<Harness />);
    const input = screen.getByRole('textbox', { name: 'Name' });
    input.focus();
    fireEvent.change(input, { target: { value: 'Changed' } });
    pressEscape();
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(trigger).toHaveFocus();
    trigger.remove();
  });

  it('keeps focus in the confirm dialog if the lower sheet closes while confirm stays open', () => {
    const trigger = document.body.appendChild(document.createElement('button'));
    trigger.focus();

    const { show } = renderSheet({ name: 'One' });
    const input = screen.getByRole('textbox', { name: 'Name' });
    input.focus();
    fireEvent.change(input, { target: { value: 'Changed' } });
    pressEscape();
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();

    // Closing the sheet resets confirm too; focus must land back on the page trigger
    show(null);
    expect(trigger).toHaveFocus();
    trigger.remove();
  });
});

describe('LibraryEditor', () => {
  afterEach(() => vi.restoreAllMocks());

  it('goes back from the folders to the form on Escape and keeps what was typed', async () => {
    vi.spyOn(settingsApi, 'getFolders').mockResolvedValue({ path: '/media', parent: null, folders: [] });
    const onClose = vi.fn();
    const library: LibraryDraft = {
      id: '', name: '', type: 'tv', use: 'normal', folders: ['/media/shows'], inSidebar: true,
    };
    render(
      <LibraryEditor
        library={library} libraries={[]} sources={null} saving={false} error=""
        onSave={vi.fn()} onRemove={vi.fn()} onClose={onClose}
      />
    );
    typeName('Shows');
    fireEvent.click(screen.getByRole('button', { name: 'Add Folder' }));
    expect(screen.queryByRole('textbox', { name: 'Name' })).not.toBeInTheDocument();
    pressEscape();
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Shows');
    expect(onClose).not.toHaveBeenCalled();
  });
});
