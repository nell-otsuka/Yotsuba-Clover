import { useEffect, useState } from 'react';
import { anilistApi } from '../api/anilistApi';
import type { WaitingAniListAccount } from '../api/anilistApi';
import { errorText } from '../utils/apiError';

const PROBLEMS: Record<string, string> = {
  expired: 'This took too long, or it was used already. Start again in Yotsuba.',
  cancelled: 'You did not approve it on AniList. You can close this page.',
  failed: 'AniList did not finish the sign-in. Try again in Yotsuba.',
};

type Step =
  | { kind: 'loading' }
  | { kind: 'ask'; account: WaitingAniListAccount }
  | { kind: 'done' }
  | { kind: 'problem'; text: string };

function readStep(): Step {
  const problem = new URLSearchParams(window.location.search).get('problem');
  if (!problem) return { kind: 'loading' };
  return { kind: 'problem', text: PROBLEMS[problem] ?? PROBLEMS.failed };
}

const toProblem = (err: unknown): Step => ({
  kind: 'problem',
  text: errorText(err, PROBLEMS.failed),
});

/** The AniList account that waits to be connected in this browser. */
export function useWaitingAniList() {
  const [step, setStep] = useState<Step>(readStep);
  const [busy, setBusy] = useState(false);
  const isLoading = step.kind === 'loading';

  useEffect(() => {
    if (!isLoading) return;
    let active = true;
    void anilistApi
      .getWaiting()
      .then((account): Step => ({ kind: 'ask', account }), toProblem)
      .then((next) => {
        if (active) setStep(next);
      });
    return () => {
      active = false;
    };
  }, [isLoading]);

  const confirm = async () => {
    setBusy(true);
    setStep(await anilistApi.confirmWaiting().then((): Step => ({ kind: 'done' }), toProblem));
    setBusy(false);
  };

  return { step, busy, confirm };
}
