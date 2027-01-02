import { act, fireEvent, render, screen } from '@testing-library/react';
import { Check, Info, Trash2 } from 'lucide-react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LONG_PRESS_MS } from '../../../utils/contextMenu';
import { ContextMenuProvider } from '../ContextMenu';
import { useContextMenuTrigger } from '../contextMenuTrigger';

function SampleCard({
  title,
  onOpen,
  onAction,
  onDelete,
}: {
  title: string;
  onOpen: () => void;
  onAction: () => void;
  onDelete?: () => void;
}) {
  const handlers = useContextMenuTrigger(() => ({
    title,
    subtitle: 'Series',
    actions: [
      { label: 'Open Details', icon: Info, onSelect: onOpen },
      { label: 'Mark as Watched', icon: Check, onSelect: onAction },
      ...(onDelete ? [{ label: 'Delete Files', icon: Trash2, isDangerous: true, onSelect: onDelete }] : []),
    ],
  }));

  return (
    <div {...handlers} data-testid={`card-${title}`}>
      <button type="button" onClick={onOpen}>
        {title}
      </button>
    </div>
  );
}

afterEach(() => {
  vi.useRealTimers();
});

describe('ContextMenu', () => {
  it('opens a desktop popover on right-click, runs an action, and closes', () => {
    vi.useFakeTimers();
    const onOpen = vi.fn();
    const onAction = vi.fn();
    render(
      <ContextMenuProvider>
        <SampleCard title="Harbour Lights" onOpen={onOpen} onAction={onAction} />
      </ContextMenuProvider>
    );

    const card = screen.getByTestId('card-Harbour Lights');
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 140 });
    fireEvent(card, event);
    expect(event.defaultPrevented).toBe(true);
    expect(screen.getByRole('menu', { name: 'Harbour Lights' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Mark as Watched' }));
    expect(onAction).toHaveBeenCalledTimes(1);
    act(() => {
      vi.advanceTimersByTime(150);
    });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('lets Shift+Right-Click pass through to the browser menu', () => {
    render(
      <ContextMenuProvider>
        <SampleCard title="Harbour Lights" onOpen={vi.fn()} onAction={vi.fn()} />
      </ContextMenuProvider>
    );

    const card = screen.getByTestId('card-Harbour Lights');
    const event = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      shiftKey: true,
      clientX: 50,
      clientY: 50,
    });
    card.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('supports keyboard navigation and restores focus on Escape', () => {
    vi.useFakeTimers();
    render(
      <ContextMenuProvider>
        <SampleCard title="Harbour Lights" onOpen={vi.fn()} onAction={vi.fn()} onDelete={vi.fn()} />
      </ContextMenuProvider>
    );

    const card = screen.getByTestId('card-Harbour Lights');
    const focusSpy = vi.spyOn(card, 'focus');
    fireEvent.contextMenu(card, { clientX: 100, clientY: 100 });

    const menu = screen.getByRole('menu', { name: 'Harbour Lights' });
    const items = screen.getAllByRole('menuitem');
    expect(items[0]).toHaveFocus();

    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(items[1]).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'End' });
    expect(items[2]).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'Home' });
    expect(items[0]).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(items[2]).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Escape' });
    act(() => {
      vi.advanceTimersByTime(150);
    });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(focusSpy).toHaveBeenCalledTimes(1);
  });

  it('replaces the open menu when right-clicking a second target', () => {
    render(
      <ContextMenuProvider>
        <SampleCard title="First Title" onOpen={vi.fn()} onAction={vi.fn()} />
        <SampleCard title="Second Title" onOpen={vi.fn()} onAction={vi.fn()} />
      </ContextMenuProvider>
    );

    fireEvent.contextMenu(screen.getByTestId('card-First Title'), { clientX: 80, clientY: 80 });
    expect(screen.getByRole('menu', { name: 'First Title' })).toBeInTheDocument();

    fireEvent.contextMenu(screen.getByTestId('card-Second Title'), { clientX: 220, clientY: 180 });
    expect(screen.queryByRole('menu', { name: 'First Title' })).not.toBeInTheDocument();
    expect(screen.getByRole('menu', { name: 'Second Title' })).toBeInTheDocument();
  });

  it('opens a sheet on long-press, suppresses the synthetic click, and allows the next tap inside', () => {
    vi.useFakeTimers();
    const onOpen = vi.fn();
    const onAction = vi.fn();
    render(
      <ContextMenuProvider>
        <SampleCard title="Lanterns" onOpen={onOpen} onAction={onAction} />
      </ContextMenuProvider>
    );

    const card = screen.getByTestId('card-Lanterns');
    const button = screen.getByRole('button', { name: 'Lanterns' });

    fireEvent.touchStart(card, { touches: [{ clientX: 100, clientY: 120 }] });
    act(() => {
      vi.advanceTimersByTime(LONG_PRESS_MS);
    });
    expect(screen.getByRole('dialog', { name: 'Lanterns' })).toBeInTheDocument();

    // Synthetic click emitted right after the hold must not open the card behind the sheet
    fireEvent.touchEnd(card);
    fireEvent.click(button);
    expect(onOpen).not.toHaveBeenCalled();

    // Next intentional tap inside the sheet runs the chosen action
    const menuItem = screen.getByRole('menuitem', { name: 'Mark as Watched' });
    fireEvent.touchStart(menuItem, { touches: [{ clientX: 120, clientY: 500 }] });
    fireEvent.click(menuItem);
    expect(onAction).toHaveBeenCalledTimes(1);
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('cancels long-press when the finger drags or the component unmounts', () => {
    vi.useFakeTimers();
    const { unmount } = render(
      <ContextMenuProvider>
        <SampleCard title="Lanterns" onOpen={vi.fn()} onAction={vi.fn()} />
      </ContextMenuProvider>
    );

    const card = screen.getByTestId('card-Lanterns');
    fireEvent.touchStart(card, { touches: [{ clientX: 100, clientY: 120 }] });
    fireEvent.touchMove(card, { touches: [{ clientX: 130, clientY: 120 }] });
    act(() => {
      vi.advanceTimersByTime(LONG_PRESS_MS + 50);
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.touchStart(card, { touches: [{ clientX: 100, clientY: 120 }] });
    unmount();
    act(() => {
      vi.advanceTimersByTime(LONG_PRESS_MS + 50);
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
