import { useEffect, useRef, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { ChatColorSwatches } from '../../components/ui/ChatColorPicker';
import { SelectMenu } from '../../components/ui/SelectMenu';
import { SliderBar } from '../../components/ui/SliderBar';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { UserAvatar } from '../../components/ui/UserAvatar';
import { UserAccount } from '../../types';
import { MAX_POPUP_LIMIT, MIN_POPUP_LIMIT } from '../../utils/chat';
import { normalizeChatColor } from '../../utils/chatColor';
import { ChatPopupModes, normalizeChatPopupModes } from '../../utils/chatPopupSetting';
import { clampChatSoundVolume, playChatNotificationSound } from '../../utils/chatSound';

interface SyncplaySectionProps {
  currentUser: UserAccount;
  onUpdateUser: (userId: string, patch: Partial<UserAccount>) => void;
}

type OverlayModeKey = 'fullscreen' | 'cinema' | 'normal';

const OVERLAY_MODE_ROWS: { key: OverlayModeKey; label: string }[] = [
  { key: 'fullscreen', label: 'In fullscreen' },
  { key: 'cinema', label: 'In cinema mode' },
  { key: 'normal', label: 'In normal mode' },
];

const MAX_MESSAGE_OPTIONS = Array.from(
  { length: MAX_POPUP_LIMIT - MIN_POPUP_LIMIT + 1 },
  (_, idx) => {
    const n = MIN_POPUP_LIMIT + idx;
    return { value: String(n), label: String(n) };
  }
);

export function SyncplaySection({ currentUser, onUpdateUser }: SyncplaySectionProps) {
  const cancelingRef = useRef(false);
  const [serverDraft, setServerDraft] = useState(currentUser.syncplayServer);
  const chatSoundVolume = clampChatSoundVolume(currentUser.chatSoundVolume);
  const [volumeDraft, setVolumeDraft] = useState(chatSoundVolume);

  useEffect(() => {
    setServerDraft(currentUser.syncplayServer);
  }, [currentUser.id, currentUser.syncplayServer]);

  useEffect(() => {
    setVolumeDraft(chatSoundVolume);
  }, [currentUser.id, chatSoundVolume]);

  const commitServer = () => {
    if (cancelingRef.current) {
      cancelingRef.current = false;
      return;
    }
    const trimmed = serverDraft.trim();
    if (trimmed !== currentUser.syncplayServer) {
      onUpdateUser(currentUser.id, { syncplayServer: trimmed });
    }
    if (trimmed !== serverDraft) {
      setServerDraft(trimmed);
    }
  };

  const popupModes = normalizeChatPopupModes(currentUser.chatPopupModes);
  const chatSound = currentUser.chatSound !== false;

  const updatePopupModes = (patch: Partial<ChatPopupModes>) => {
    onUpdateUser(currentUser.id, {
      chatPopupModes: { ...popupModes, ...patch },
    });
  };

  const toggleChatSound = (next: boolean) => {
    onUpdateUser(currentUser.id, { chatSound: next });
  };

  const updateChatSoundVolume = (next: number) => {
    const clamped = clampChatSoundVolume(next);
    setVolumeDraft(clamped);
    onUpdateUser(currentUser.id, { chatSoundVolume: clamped });
  };

  return (
    <section className="glass-panel flex flex-col gap-5 rounded-2xl p-5">
      <div>
        <h2 className="font-display text-base font-bold text-white">Syncplay</h2>
        <p className="mt-0.5 text-xs text-zinc-400">
          Watch in sync with friends right inside the player.
        </p>
      </div>

      <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3">
        <span className="text-xs font-medium text-zinc-200">Enable Syncplay</span>
        <ToggleSwitch
          checked={currentUser.syncplayEnabled}
          onChange={(next) => onUpdateUser(currentUser.id, { syncplayEnabled: next })}
          ariaLabel="Enable Syncplay"
        />
      </div>

      {currentUser.syncplayEnabled && (
        <>
          <label className="flex flex-col gap-1.5 sm:max-w-[calc(50%-0.5rem)]">
            <span className="text-xs font-medium text-zinc-300">Server Address</span>
            <input
              type="text"
              autoComplete="off"
              data-lpignore="true"
              data-1p-ignore="true"
              value={serverDraft}
              onChange={(e) => setServerDraft(e.target.value)}
              onBlur={commitServer}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.currentTarget.blur();
                } else if (e.key === 'Escape') {
                  cancelingRef.current = true;
                  setServerDraft(currentUser.syncplayServer);
                  e.currentTarget.blur();
                }
              }}
              className="h-10 rounded-xl border border-white/10 bg-black/45 px-3 font-mono text-xs text-white outline-none focus:border-white/30"
            />
          </label>

          <div className="flex flex-col gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-zinc-200">Chat color</span>
              <div className="flex items-center gap-2">
                <UserAvatar
                  name={currentUser.displayName}
                  avatarUrl={currentUser.avatarUrl}
                  color={normalizeChatColor(currentUser.chatColor)}
                  size="xs"
                />
                <span
                  className="text-xs font-semibold"
                  style={{ color: normalizeChatColor(currentUser.chatColor) }}
                >
                  {currentUser.displayName}
                </span>
              </div>
            </div>
            <ChatColorSwatches
              value={currentUser.chatColor}
              onChange={(chatColor) => onUpdateUser(currentUser.id, { chatColor })}
            />
          </div>

          <div className="flex items-center justify-between gap-4 rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3">
            <span className="text-xs text-zinc-200">Set Ready automatically when joining room</span>
            <ToggleSwitch
              checked={currentUser.syncplayAutoReady}
              onChange={(next) => onUpdateUser(currentUser.id, { syncplayAutoReady: next })}
              ariaLabel="Auto-ready on join"
            />
          </div>

          <div className="flex flex-col gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-200">Play sound on new messages</span>
              <ToggleSwitch
                checked={chatSound}
                onChange={toggleChatSound}
                ariaLabel="Play sound on new messages"
              />
            </div>
            {chatSound && (
              <div className="flex items-center gap-3 border-t border-white/[0.06] pt-3">
                <span className="text-xs text-zinc-400">Volume</span>
                <SliderBar
                  ariaLabel="Notification sound volume"
                  size="sm"
                  className="min-w-0 flex-1"
                  valuePct={volumeDraft}
                  onChangePct={(pct) => setVolumeDraft(clampChatSoundVolume(Math.round(pct)))}
                  onCommitPct={(pct) => updateChatSoundVolume(Math.round(pct))}
                />
                <span className="w-9 text-right text-xs tabular-nums text-zinc-300">
                  {volumeDraft}%
                </span>
                <button
                  type="button"
                  onClick={() => playChatNotificationSound(volumeDraft)}
                  aria-label="Test sound"
                  title="Test sound"
                  className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 max-sm:h-10 max-sm:w-10 max-sm:px-0 text-xs font-medium text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-white"
                >
                  <Volume2 className="h-3.5 w-3.5 text-zinc-400" />
                  <span className="hidden sm:inline">Test sound</span>
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2 rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3">
            <div className="text-xs font-medium text-zinc-200">
              Show new messages over the video
            </div>
            <div className="flex flex-col divide-y divide-white/[0.06]">
              {OVERLAY_MODE_ROWS.map((row) => (
                <div key={row.key} className="flex h-12 items-center justify-between">
                  <span className="text-xs text-zinc-300">{row.label}</span>
                  <ToggleSwitch
                    checked={popupModes[row.key]}
                    onChange={(next) => updatePopupModes({ [row.key]: next })}
                    ariaLabel={`Show new messages over the video ${row.label.toLowerCase()}`}
                  />
                </div>
              ))}
              <div className="flex h-12 items-center justify-between">
                <span className="text-xs text-zinc-300">Max messages shown at once</span>
                <SelectMenu
                  ariaLabel="Max messages shown at once"
                  value={String(popupModes.maxMessages)}
                  options={MAX_MESSAGE_OPTIONS}
                  onChange={(value) => updatePopupModes({ maxMessages: Number(value) })}
                />
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
