interface Track {
  language: string;
  label: string;
  hidden?: boolean;
  isSignsOrForced?: boolean;
  isExtra?: boolean;
}

/**
 * The same track in the next episode as the one chosen in this one: with the same name, or else in
 * the same language. Undefined when there is none, so the usual choice applies.
 */
export function findSameTrack<T extends Track>(tracks: T[], chosen: Track): T | undefined {
  const same = tracks.filter(
    (t) =>
      !t.hidden &&
      t.language === chosen.language &&
      Boolean(t.isSignsOrForced) === Boolean(chosen.isSignsOrForced) &&
      Boolean(t.isExtra) === Boolean(chosen.isExtra)
  );
  return same.find((t) => t.label === chosen.label) ?? same[0];
}
