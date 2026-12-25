import { createContext, useContext } from 'react';
import { ALL_SERVICES, Features, readFeatures } from '../utils/features';

export const FeaturesContext = createContext<Features>(readFeatures(ALL_SERVICES));

/** What this host has set up. Everything that needs a missing service stays hidden. */
export function useFeatures(): Features {
  return useContext(FeaturesContext);
}
