import { useEffect, useRef, useState } from 'react';
import { SkipForward, Undo2 } from 'lucide-react';
import { MEDIA_FROST_CONTROL_CLASS } from '../../components/ui/overlayClasses';

export interface PlayerSkipAction {
  kind: 'recap' | 'intro' | 'outro' | 'unskip' | 'continue';
  label: string;
  onClick: () => void;
}

/** How long a new offer stays by itself. After that it comes and goes with the controls. */
const OFFER_MS = 8000;

interface SkipButtonProps {
  action: PlayerSkipAction | null;
  controlsVisible: boolean;
}

export function SkipButton({ action, controlsVisible }: SkipButtonProps) {
  // Keeps the text while the button fades out
  const lastActionRef = useRef(action);
  if (action) lastActionRef.current = action;
  const shownAction = lastActionRef.current;

  const offer = action?.label ?? null;
  const [newOffer, setNewOffer] = useState<string | null>(null);
  useEffect(() => {
    setNewOffer(offer);
    if (!offer) return;
    const id = window.setTimeout(() => setNewOffer(null), OFFER_MS);
    return () => window.clearTimeout(id);
  }, [offer]);

  if (!shownAction) return null;
  const visible =
    action !== null && (controlsVisible || newOffer === offer || action.kind === 'continue');
  const Icon = shownAction.kind === 'unskip' ? Undo2 : SkipForward;

  return (
    <button
      type="button"
      inert={!visible}
      onClick={(e) => {
        e.stopPropagation();
        shownAction.onClick();
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      className={`group/skip flex h-11 shrink-0 items-center transition-opacity duration-200 ${
        visible ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
      }`}
    >
      <span className={`flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/20 ${MEDIA_FROST_CONTROL_CLASS} px-3 text-xs font-semibold text-white transition-colors group-hover/skip:border-transparent group-hover/skip:bg-accent group-hover/skip:text-accent-fg pointer-fine:h-9 pointer-fine:px-3.5`}>
        <Icon className="h-3.5 w-3.5" />
        {shownAction.label}
      </span>
    </button>
  );
}
