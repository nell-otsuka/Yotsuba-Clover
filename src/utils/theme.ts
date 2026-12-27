import type { AccentId } from '../types';

export const BRAND_DEFAULT_COLOR = '#fb7185';

export interface AccentPreset {
  id: AccentId;
  name: string;
  hex: string;
  fg: string;
}

export const ACCENT_PRESETS: AccentPreset[] = [
  { id: 'white', name: 'Pure White', hex: '#ffffff', fg: '#09090b' },
  { id: 'sakura', name: 'Sakura', hex: '#f472b6', fg: '#09090b' },
  { id: 'ice', name: 'Ice Blue', hex: '#38bdf8', fg: '#09090b' },
  { id: 'emerald', name: 'Emerald', hex: '#34d399', fg: '#09090b' },
  { id: 'amber', name: 'Amber', hex: '#fbbf24', fg: '#09090b' },
  { id: 'crimson', name: 'Crimson', hex: '#fb7185', fg: '#09090b' },
  { id: 'violet', name: 'Violet', hex: '#a78bfa', fg: '#09090b' },
];
