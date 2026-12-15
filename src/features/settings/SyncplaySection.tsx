import { useState } from 'react';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { UserAccount } from '../../types';
import {
  ChatPopupModes,
  loadChatPopupModes,
  saveChatPopupModes,
} from '../../utils/chatPopupSetting';

interface SyncplaySectionProps {
  currentUser: UserAccount;
  onUpdateUser: (userId: string, patch: Partial<UserAccount>) => void;
}

const OVERLAY_MODE_ROWS: { key: keyof ChatPopupModes; label: string }[] = [
  { key: 'fullscreen', label: 'In fullscreen' },
  { key: 'cinema', label: 'In cinema mode' },
  { key: 'normal', label: 'In normal mode' },
];

export function SyncplaySection({ currentUser, onUpdateUser }: SyncplaySectionProps) {
  const [popupModes, setPopupModes] = useState<ChatPopupModes>(() => loadChatPopupModes());

  const updatePopupMode = (key: keyof ChatPopupModes, next: boolean) => {
    const updated = { ...popupModes, [key]: next };
    saveChatPopupModes(updated);
    setPopupModes(updated);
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
              value={currentUser.syncplayServer}
              onChange={(e) => onUpdateUser(currentUser.id, { syncplayServer: e.target.value })}
              className="h-10 rounded-xl border border-white/10 bg-black/45 px-3 font-mono text-xs text-white outline-none focus:border-white/30"
            />
          </label>

          <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3">
            <span className="text-xs text-zinc-200">Set Ready automatically when joining room</span>
            <ToggleSwitch
              checked={currentUser.syncplayAutoReady}
              onChange={(next) => onUpdateUser(currentUser.id, { syncplayAutoReady: next })}
              ariaLabel="Auto-ready on join"
            />
          </div>

          <div className="flex flex-col gap-2 rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3">
            <div className="text-xs font-medium text-zinc-200">
              Show new messages over the video
            </div>
            <div className="flex flex-col divide-y divide-white/[0.06]">
              {OVERLAY_MODE_ROWS.map((row) => (
                <div key={row.key} className="flex items-center justify-between py-2.5 first:pt-1 last:pb-0.5">
                  <span className="text-xs text-zinc-300">{row.label}</span>
                  <ToggleSwitch
                    checked={popupModes[row.key]}
                    onChange={(next) => updatePopupMode(row.key, next)}
                    ariaLabel={`Show new messages over the video ${row.label.toLowerCase()}`}
                  />
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
