import type { ConfirmRequest } from '../../components/modals/ConfirmDialog';
import { countOf } from '../../utils/anilist';

/** Asked when the AniList history is not used anymore, but what it marked is still there. */
export function removeMarksRequest(marked: number, onConfirm: () => void): ConfirmRequest {
  return {
    title: 'Remove the Marks From AniList?',
    message: `${countOf(marked, 'episode')} ${marked === 1 ? 'is' : 'are'} marked as watched because of your list. What you watched here stays marked.`,
    confirmLabel: 'Remove Marks',
    onConfirm,
  };
}
