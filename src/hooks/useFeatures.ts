import { createContext, useContext } from 'react';
import { Features, FULL_HOST, readFeatures } from '../utils/features';

export const FeaturesContext = createContext<Features>(readFeatures(FULL_HOST));

/** What this host has set up. Everything that needs a missing service stays hidden. */
export function useFeatures(): Features {
  return useContext(FeaturesContext);
}
