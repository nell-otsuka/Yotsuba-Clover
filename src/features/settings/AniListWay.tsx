import { useEffect, useRef, useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { GeneralSettings, HostChoices } from '../../api/settingsApi';
import { SelectMenu } from '../../components/ui/SelectMenu';
import { SettingRow } from '../../components/ui/SettingRow';
import { cleanAddress, copyText } from '../../utils/address';

interface AniListWayProps {
  settings: GeneralSettings;
  choices: HostChoices;
  onUpdate: (patch: Partial<GeneralSettings>) => void;
}

const TOKEN_PAGE = 'https://anilist.co/api/v2/oauth/pin';
const FIELD =
  'h-10 min-w-0 flex-1 rounded-xl border border-white/10 bg-black/45 px-3 text-xs text-white outline-none focus:border-white/25';

/** How everyone on this server connects AniList, with what the host has to enter there. */
export function AniListWay({ settings, choices, onUpdate }: AniListWayProps) {
  const { anilistSignIn, appAddress } = settings;
  const [address, setAddress] = useState(appAddress);
  const [isCopied, setIsCopied] = useState(false);
  const redirectRef = useRef<HTMLInputElement>(null);

  useEffect(() => setAddress(appAddress), [appAddress]);
  useEffect(() => {
    if (!isCopied) return;
    const timer = setTimeout(() => setIsCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [isCopied]);

  const saveAddress = () => {
    const next = cleanAddress(address);
    setAddress(next);
    if (next !== appAddress) onUpdate({ appAddress: next });
  };

  const redirect = anilistSignIn ? `${appAddress}/api/anilist/return` : TOKEN_PAGE;

  return (
    <div className="flex flex-col gap-2.5">
      <h2 className="font-display text-base font-bold text-white">AniList</h2>
      <div className="flex flex-col divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-white/[0.02]">
        <SettingRow title="Connect With" help="For every account" isMenu>
          <SelectMenu
            ariaLabel="Connect With"
            value={anilistSignIn ? 'sign-in' : 'token'}
            options={[
              { value: 'sign-in', label: 'AniList Sign-In' },
              { value: 'token', label: 'Copied Token' },
            ]}
            onChange={(way) =>
              onUpdate(
                way === 'sign-in'
                  ? { anilistSignIn: true, appAddress: appAddress || window.location.origin }
                  : { anilistSignIn: false }
              )
            }
          />
        </SettingRow>

        {anilistSignIn && (
          <label className="flex flex-col gap-2 p-4 text-xs text-zinc-200">
            Address of Yotsuba
            <span className="flex">
              <input
                type="url"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                onBlur={saveAddress}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                }}
                spellCheck={false}
                autoCapitalize="none"
                placeholder="https://yotsuba.example.com"
                className={FIELD}
              />
            </span>
            <span className="text-[11px] text-zinc-500">The one everyone can open</span>
          </label>
        )}

        <div className="flex flex-col gap-2 p-4">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-zinc-200">Redirect URL</span>
            <a
              href="https://anilist.co/settings/developer"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-400 transition-colors hover:text-white"
            >
              Enter It on AniList
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          <div className="flex gap-2">
            <input
              ref={redirectRef}
              readOnly
              value={redirect}
              aria-label="Redirect URL"
              onFocus={(e) => e.currentTarget.select()}
              className={FIELD}
            />
            <button
              type="button"
              onClick={() => void copyText(redirect, redirectRef.current).then(setIsCopied)}
              aria-label="Copy Redirect URL"
              title="Copy"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-zinc-300 transition-colors hover:bg-white/[0.08] hover:text-white"
            >
              {isCopied ? (
                <Check className="h-4 w-4 text-emerald-400" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>
      </div>
      {anilistSignIn && !choices.canSignInOnAniList && (
        <p className="text-xs text-amber-300">
          Add ANILIST_CLIENT_SECRET to the .env file and restart Yotsuba. Until then, people copy a
          token.
        </p>
      )}
    </div>
  );
}
