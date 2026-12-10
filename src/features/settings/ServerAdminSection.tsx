import { useState } from 'react';
import { NotifyFn } from '../../hooks/useToasts';

interface ServerAdminSectionProps {
  isAdmin: boolean;
  onNotify: NotifyFn;
}

export function ServerAdminSection({ isAdmin, onNotify }: ServerAdminSectionProps) {
  const [qualityCap, setQualityCap] = useState<'1080p' | '4k'>('1080p');
  const [minSeeders, setMinSeeders] = useState(5);
  const [vpnCountry, setVpnCountry] = useState('Switzerland');
  const [subLang, setSubLang] = useState('English (.en.srt)');

  return (
    <section className="glass-panel flex flex-col gap-5 rounded-2xl p-5">
      <h2 className="font-display text-base font-bold text-white">Server &amp; Quality Defaults</h2>

      <fieldset
        disabled={!isAdmin}
        className="grid min-w-0 grid-cols-1 gap-4 disabled:opacity-60 sm:grid-cols-2"
      >
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-zinc-300">Default Quality Profile</span>
          <div className="flex gap-2">
            {(['1080p', '4k'] as const).map((q) => (
              <button
                key={q}
                onClick={() => setQualityCap(q)}
                className={`flex-1 rounded-xl border py-2 text-xs font-semibold uppercase transition-colors ${
                  qualityCap === q
                    ? 'bg-accent text-accent-fg border-transparent'
                    : 'border-white/10 bg-white/[0.03] text-zinc-300'
                }`}
              >
                {q}
              </button>
            ))}
          </div>
        </div>

        <label className="flex flex-col gap-2">
          <span className="text-xs font-medium text-zinc-300">Minimum Seeders (Prowlarr)</span>
          <input
            type="number"
            min={1}
            max={50}
            value={minSeeders}
            onChange={(e) => setMinSeeders(Number(e.target.value) || 5)}
            className="h-9 rounded-xl border border-white/10 bg-black/45 px-3 text-xs text-white outline-none focus:border-white/25"
          />
        </label>

        <label className="flex flex-col gap-2">
          <span className="text-xs font-medium text-zinc-300">Preferred ProtonVPN Region</span>
          <select
            value={vpnCountry}
            onChange={(e) => setVpnCountry(e.target.value)}
            className="h-9 rounded-xl border border-white/10 bg-[#0e0e13] px-3 text-xs text-zinc-200 outline-none focus:border-white/25"
          >
            <option value="Switzerland">Switzerland</option>
            <option value="Germany">Germany</option>
            <option value="Netherlands">Netherlands</option>
            <option value="Sweden">Sweden</option>
          </select>
        </label>

        <label className="flex flex-col gap-2">
          <span className="text-xs font-medium text-zinc-300">Bazarr Subtitle Language</span>
          <select
            value={subLang}
            onChange={(e) => setSubLang(e.target.value)}
            className="h-9 rounded-xl border border-white/10 bg-[#0e0e13] px-3 text-xs text-zinc-200 outline-none focus:border-white/25"
          >
            <option value="English (.en.srt)">English (.en.srt)</option>
            <option value="French (.fr.srt)">French (.fr.srt)</option>
            <option value="English + French">English + French</option>
          </select>
        </label>
      </fieldset>

      {isAdmin && (
        <div className="flex justify-end">
          <button
            onClick={() =>
              onNotify(
                'Server Defaults Saved',
                `${qualityCap.toUpperCase()} · min ${minSeeders} seeds · VPN ${vpnCountry}`,
                'success'
              )
            }
            className="bg-accent text-accent-fg h-9 rounded-xl px-4 text-xs font-semibold"
          >
            Save Defaults
          </button>
        </div>
      )}
    </section>
  );
}
