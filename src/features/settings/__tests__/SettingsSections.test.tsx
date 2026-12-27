import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SliderBar } from '../../../components/ui/SliderBar';
import { UserAccount } from '../../../types';

const hookState = vi.hoisted(() => ({
  slots: [] as unknown[],
  index: 0,
  reset() {
    this.slots = [];
    this.index = 0;
  },
}));

vi.mock('react', async () => {
  const actual = await vi.importActual<typeof import('react')>('react');
  return {
    ...actual,
    useState: (init: unknown) => {
      const idx = hookState.index++;
      if (!(idx in hookState.slots)) {
        hookState.slots[idx] = typeof init === 'function' ? (init as () => unknown)() : init;
      }
      const setState = (next: unknown) => {
        hookState.slots[idx] =
          typeof next === 'function'
            ? (next as (prev: unknown) => unknown)(hookState.slots[idx])
            : next;
      };
      return [hookState.slots[idx], setState];
    },
    useRef: (init: unknown) => {
      const idx = hookState.index++;
      if (!(idx in hookState.slots)) {
        hookState.slots[idx] = { current: init };
      }
      return hookState.slots[idx];
    },
    useMemo: (factory: () => unknown) => factory(),
    useEffect: () => {},
  };
});

import { ProfileSection } from '../ProfileSection';
import { SyncplaySection } from '../SyncplaySection';
import { UsersAdminSection } from '../UsersAdminSection';

function collectElements(node: ReactNode, out: ReactElement[] = []): ReactElement[] {
  if (Array.isArray(node)) {
    for (const child of node) collectElements(child, out);
    return out;
  }
  if (!isValidElement(node)) return out;
  out.push(node);
  const props = node.props as { children?: ReactNode };
  if (props.children) collectElements(props.children, out);
  return out;
}

const baseUser: UserAccount = {
  id: 'u-1',
  username: 'mika',
  displayName: 'Mika',
  role: 'admin',
  accent: 'white',
  detailBackdrop: true,
  defaultPlayer: 'web',
  preferredSubs: 'on',
  subtitleSize: 'normal',
  subtitleHonorifics: true,
  subtitleSoundDescriptions: true,
  autoPlay: true,
  autoSkipSegments: true,
  skipRecaps: false,
  autoNext: true,
  seekThumbnails: true,
  syncplayEnabled: true,
  syncplayServer: 'syncplay.example:8999',
  syncplayAutoReady: true,
  chatPopupModes: { fullscreen: true, cinema: true, normal: false, maxMessages: 3 },
  chatSound: true,
  chatSoundVolume: 60,
  anilistConnected: false,
  anilistAutoSync: false,
  anilistHistory: false,
};

const watcherUser: UserAccount = {
  ...baseUser,
  id: 'u-2',
  username: 'ren',
  displayName: 'Ren',
  role: 'member',
};

type TextInputProps = {
  type?: string;
  name?: string;
  value?: string;
  'data-lpignore'?: string;
  'data-1p-ignore'?: string;
  onChange: (e: { target: { value: string } }) => void;
  onBlur: () => void;
  onKeyDown: (e: { key: string; currentTarget: { blur: () => void } }) => void;
};

type SliderProps = {
  valuePct: number;
  onChangePct: (pct: number) => void;
  onCommitPct: (pct: number) => void;
};

afterEach(() => {
  hookState.reset();
});

describe('ProfileSection', () => {
  it('adds password-manager ignore attributes and cancels Escape without saving', () => {
    const onUpdateProfile = vi.fn();
    const render = () => {
      hookState.index = 0;
      const tree = ProfileSection({
        currentUser: baseUser,
        onUpdateProfile,
        onUploadAvatar: async () => {},
        onRemoveAvatar: () => {},
        onChangePassword: async () => true,
      });
      return collectElements(tree).find(
        (el) => el.type === 'input' && (el.props as TextInputProps).type === 'text'
      ) as ReactElement<TextInputProps>;
    };

    let input = render();
    expect(input.props['data-lpignore']).toBe('true');
    expect(input.props['data-1p-ignore']).toBe('true');

    input.props.onChange({ target: { value: 'Mika Renamed' } });
    input = render();
    expect(input.props.value).toBe('Mika Renamed');

    input.props.onKeyDown({
      key: 'Escape',
      currentTarget: { blur: () => input.props.onBlur() },
    });
    expect(onUpdateProfile).not.toHaveBeenCalled();

    input = render();
    expect(input.props.value).toBe('Mika');

    input.props.onChange({ target: { value: 'Mika Saved' } });
    input = render();
    input.props.onBlur();
    expect(onUpdateProfile).toHaveBeenCalledTimes(1);
    expect(onUpdateProfile).toHaveBeenCalledWith({ displayName: 'Mika Saved' });
  });
});

describe('SyncplaySection', () => {
  it('adds ignore attributes, cancels Escape without saving, and commits volume only on release', () => {
    const onUpdateUser = vi.fn();
    const render = () => {
      hookState.index = 0;
      const tree = SyncplaySection({
        currentUser: baseUser,
        onUpdateUser,
      });
      const els = collectElements(tree);
      const input = els.find(
        (el) => el.type === 'input' && (el.props as TextInputProps).type === 'text'
      ) as ReactElement<TextInputProps>;
      const slider = els.find((el) => el.type === SliderBar) as ReactElement<SliderProps>;
      return { input, slider };
    };

    let { input, slider } = render();
    expect(input.props['data-lpignore']).toBe('true');
    expect(input.props['data-1p-ignore']).toBe('true');

    // Escape cancels server edit instead of saving on blur
    input.props.onChange({ target: { value: 'other.example:9000' } });
    ({ input } = render());
    input.props.onKeyDown({
      key: 'Escape',
      currentTarget: { blur: () => input.props.onBlur() },
    });
    expect(onUpdateUser).not.toHaveBeenCalled();
    ({ input } = render());
    expect(input.props.value).toBe('syncplay.example:8999');

    // Normal blur commits server address change
    input.props.onChange({ target: { value: 'new.example:8999' } });
    ({ input } = render());
    input.props.onBlur();
    expect(onUpdateUser).toHaveBeenCalledTimes(1);
    expect(onUpdateUser).toHaveBeenCalledWith('u-1', { syncplayServer: 'new.example:8999' });

    // Dragging slider only updates local draft; commit sends a single update
    onUpdateUser.mockClear();
    slider.props.onChangePct(25);
    slider.props.onChangePct(50);
    slider.props.onChangePct(82);
    expect(onUpdateUser).not.toHaveBeenCalled();
    ({ slider } = render());
    expect(slider.props.valuePct).toBe(82);

    slider.props.onCommitPct(82);
    expect(onUpdateUser).toHaveBeenCalledTimes(1);
    expect(onUpdateUser).toHaveBeenCalledWith('u-1', { chatSoundVolume: 82 });
  });
});

describe('UsersAdminSection', () => {
  it('adds ignore attributes on display name input and aria-labels on icon action buttons', () => {
    const html = renderToStaticMarkup(
      createElement(UsersAdminSection, {
        currentUserId: baseUser.id,
        isAdmin: true,
        accounts: [baseUser, watcherUser],
        onAddUser: async () => true,
        onChangeRole: () => {},
        onResetPassword: async () => true,
        onDeleteUser: () => {},
      })
    );
    expect(html).toContain('aria-label="Reset Password for Ren"');
    expect(html).toContain('aria-label="Delete Ren"');

    hookState.index = 0;
    const tree = UsersAdminSection({
      currentUserId: baseUser.id,
      isAdmin: true,
      accounts: [baseUser, watcherUser],
      onAddUser: async () => true,
      onChangeRole: () => {},
      onResetPassword: async () => true,
      onDeleteUser: () => {},
    });
    const displayNameInput = collectElements(tree).find(
      (el) =>
        el.type === 'input' &&
        (el.props as TextInputProps).name === 'new-watcher-display-name'
    ) as ReactElement<TextInputProps>;
    expect(displayNameInput.props['data-lpignore']).toBe('true');
    expect(displayNameInput.props['data-1p-ignore']).toBe('true');
  });
});
