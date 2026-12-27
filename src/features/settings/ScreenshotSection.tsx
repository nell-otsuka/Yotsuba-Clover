import { FolderOpen } from 'lucide-react';
import { SettingRow } from '../../components/ui/SettingRow';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { useScreenshotSettings } from '../../hooks/useScreenshotSettings';
import type { NotifyFn } from '../../hooks/useToasts';

export function ScreenshotSection({ onNotify }: { onNotify: NotifyFn }) {
  const { settings, setSaving, chooseFolder } = useScreenshotSettings(onNotify);
  if (!settings) return null;

  return (
    <section className="glass-panel flex flex-col gap-5 rounded-2xl p-5">
      <h2 className="font-display text-base font-bold text-white">Screenshots</h2>

      <div className="flex flex-col divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-white/[0.02]">
        <SettingRow title="Save to a Folder" help="As well as copying them">
          <ToggleSwitch
            checked={settings.saveToFolder}
            onChange={setSaving}
            ariaLabel="Save to a Folder"
          />
        </SettingRow>
        <div className="flex items-center justify-between gap-4 px-4 py-3">
          <div className="min-w-0">
            <div className="text-xs text-zinc-200">Folder</div>
            <div className="truncate font-mono text-[11px] text-zinc-500" title={settings.folder}>
              {settings.folder}
            </div>
          </div>
          <button
            type="button"
            onClick={chooseFolder}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-white"
          >
            <FolderOpen className="h-3.5 w-3.5 text-zinc-400" />
            Choose Folder
          </button>
        </div>
      </div>
    </section>
  );
}
