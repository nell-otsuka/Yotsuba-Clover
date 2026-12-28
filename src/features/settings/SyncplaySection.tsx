import { useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import { ChatColorSwatches } from '../../components/ui/ChatColorPicker';
import { SelectMenu } from '../../components/ui/SelectMenu';
import { SettingRow } from '../../components/ui/SettingRow';
import { SliderBar } from '../../components/ui/SliderBar';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { UserAvatar } from '../../components/ui/UserAvatar';
import type { UserAccount } from '../../types';
import { MAX_POPUP_LIMIT, MIN_POPUP_LIMIT } from '../../utils/chat';
import { normalizeChatColor } from '../../utils/chatColor';
import type { ChatPopupModes } from '../../utils/chatPopupSetting';
import { normalizeChatPopupModes } from '../../utils/chatPopupSetting';
import { clampChatSoundVolume, playChatNotificationSound } from '../../utils/chatSound';
import { renderEditableSettingField, useEditableSettingDraft } from './editableSettingField';

interface SyncplaySectionProps {
  currentUser: UserAccount;
  onUpdateUser: (userId: string, patch: Partial<UserAccount>) => void;
}

type OverlayModeKey = 'fullscreen' | 'cinema' | 'normal';

const OVERLAY_MODE_ROWS: { key: OverlayModeKey; label: string }[] = [
  { key: 'fullscreen', label: 'In Fullscreen' },
  { key: 'cinema', label: 'In Theater Mode' },
  { key: 'normal', label: 'In the Small Player' },
];

const MAX_MESSAGE_OPTIONS = Array.from(
  { length: MAX_POPUP_LIMIT - MIN_POPUP_LIMIT + 1 },
  (_, idx) => {
    const n = MIN_POPUP_LIMIT + idx;
    return { value: String(n), label: String(n) };
  }
);

interface ChatOverlaysSectionProps {
  popupModes: ChatPopupModes;
  onUpdatePopupModes: (patch: Partial<ChatPopupModes>) => void;
}

function ChatOverlaysSection({ popupModes, onUpdatePopupModes }: ChatOverlaysSectionProps) {
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 pb-0.5 pt-3">
      <div className="text-xs font-medium text-zinc-200">New Messages Over the Video</div>
      <div className="flex flex-col divide-y divide-white/[0.06]">
        {OVERLAY_MODE_ROWS.map((row) => (
          <div key={row.key} className="flex h-12 items-center justify-between">
            <span className="text-xs text-zinc-300">{row.label}</span>
            <ToggleSwitch
              checked={popupModes[row.key]}
              onChange={(next) => onUpdatePopupModes({ [row.key]: next })}
              ariaLabel={`New Messages Over the Video ${row.label}`}
            />
          </div>
        ))}
        <div className="flex h-12 items-center justify-between">
          <span className="text-xs text-zinc-300">Most Messages at Once</span>
          <SelectMenu
            ariaLabel="Most Messages at Once"
            value={String(popupModes.maxMessages)}
            options={MAX_MESSAGE_OPTIONS}
            onChange={(value) => onUpdatePopupModes({ maxMessages: Number(value) })}
          />
        </div>
      </div>
    </div>
  );
}

function renderChatSoundSection(args: {
  chatSound: boolean;
  volumeDraft: number;
  onToggle: (next: boolean) => void;
  onDraftVolume: (next: number) => void;
  onCommitVolume: (next: number) => void;
}) {
  const { chatSound, volumeDraft, onToggle, onDraftVolume, onCommitVolume } = args;
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-zinc-200">Sound for New Messages</span>
        <ToggleSwitch
          checked={chatSound}
          onChange={onToggle}
          ariaLabel="Sound for New Messages"
        />
      </div>
      {chatSound && (
        <div className="flex items-center gap-3">
          <span className="text-xs text-zinc-400">Volume</span>
          <SliderBar
            ariaLabel="Notification sound volume"
            size="sm"
            className="min-w-0 flex-1"
            valuePct={volumeDraft}
            onChangePct={(pct) => onDraftVolume(clampChatSoundVolume(Math.round(pct)))}
            onCommitPct={(pct) => onCommitVolume(Math.round(pct))}
          />
          <span className="w-9 text-right text-xs tabular-nums text-zinc-300">{volumeDraft}%</span>
          <button
            type="button"
            onClick={() => playChatNotificationSound(volumeDraft)}
            aria-label="Test Sound"
            title="Test Sound"
            className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 max-sm:h-10 max-sm:w-10 max-sm:px-0 text-xs font-medium text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-white"
          >
            <Play className="h-3.5 w-3.5 text-zinc-400" />
            <span className="hidden sm:inline">Test Sound</span>
          </button>
        </div>
      )}
    </div>
  );
}

export function SyncplaySection({ currentUser, onUpdateUser }: SyncplaySectionProps) {
  const serverDraft = useEditableSettingDraft(
    currentUser.id,
    currentUser.syncplayServer,
    (trimmed) => {
      if (trimmed !== currentUser.syncplayServer) {
        onUpdateUser(currentUser.id, { syncplayServer: trimmed });
      }
      return trimmed;
    }
  );
  const chatSoundVolume = clampChatSoundVolume(currentUser.chatSoundVolume);
  const [volumeDraft, setVolumeDraft] = useState(chatSoundVolume);

  useEffect(() => {
    setVolumeDraft(chatSoundVolume);
  }, [currentUser.id, chatSoundVolume]);

  const popupModes = normalizeChatPopupModes(currentUser.chatPopupModes);
  const chatSound = currentUser.chatSound !== false;
  const chatColor = normalizeChatColor(currentUser.chatColor);

  const updatePopupModes = (patch: Partial<ChatPopupModes>) => {
    onUpdateUser(currentUser.id, {
      chatPopupModes: { ...popupModes, ...patch },
    });
  };

  const updateChatSoundVolume = (next: number) => {
    const clamped = clampChatSoundVolume(next);
    setVolumeDraft(clamped);
    onUpdateUser(currentUser.id, { chatSoundVolume: clamped });
  };

  return (
    <section className="glass-panel flex flex-col gap-5 rounded-2xl p-5">
      <div className="rounded-xl border border-white/[0.07] bg-white/[0.02]">
        <SettingRow title="Enable Syncplay" help="Watch the same video together">
          <ToggleSwitch
            checked={currentUser.syncplayEnabled}
            onChange={(next) => onUpdateUser(currentUser.id, { syncplayEnabled: next })}
            ariaLabel="Enable Syncplay"
          />
        </SettingRow>
      </div>

      {currentUser.syncplayEnabled && (
        <>
          {renderEditableSettingField({
            label: 'Server Address',
            draft: serverDraft,
            className: 'sm:max-w-[calc(50%-0.5rem)]',
            inputClassName: 'font-mono text-xs',
            hint: 'Everyone you watch with needs the same one. Leave blank for the usual one.',
          })}

          <div className="flex flex-col gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-zinc-200">Chat Color</span>
              <div className="flex items-center gap-2">
                <UserAvatar
                  name={currentUser.displayName}
                  avatarUrl={currentUser.avatarUrl}
                  color={chatColor}
                  size="xs"
                />
                <span className="text-xs font-semibold" style={{ color: chatColor }}>
                  {currentUser.displayName}
                </span>
              </div>
            </div>
            <ChatColorSwatches
              value={currentUser.chatColor}
              onChange={(nextColor) => onUpdateUser(currentUser.id, { chatColor: nextColor })}
            />
          </div>

          <div className="rounded-xl border border-white/[0.07] bg-white/[0.02]">
            <SettingRow
              title="Ready When Joining"
              help="When off, the room waits until you press Ready"
            >
              <ToggleSwitch
                checked={currentUser.syncplayAutoReady}
                onChange={(next) => onUpdateUser(currentUser.id, { syncplayAutoReady: next })}
                ariaLabel="Ready When Joining"
              />
            </SettingRow>
          </div>

          {renderChatSoundSection({
            chatSound,
            volumeDraft,
            onToggle: (next) => onUpdateUser(currentUser.id, { chatSound: next }),
            onDraftVolume: setVolumeDraft,
            onCommitVolume: updateChatSoundVolume,
          })}

          <ChatOverlaysSection popupModes={popupModes} onUpdatePopupModes={updatePopupModes} />
        </>
      )}
    </section>
  );
}
