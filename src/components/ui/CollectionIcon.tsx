import {
  Baby,
  BookOpen,
  Clapperboard,
  Crown,
  Drama,
  Film,
  Flame,
  Folder,
  Gamepad2,
  Ghost,
  Globe,
  Heart,
  Laugh,
  Leaf,
  type LucideIcon,
  Moon,
  Music,
  Popcorn,
  Rocket,
  Skull,
  Snowflake,
  Sparkles,
  Star,
  Swords,
  Tv,
} from 'lucide-react';

const ICONS: Record<string, LucideIcon> = {
  sparkles: Sparkles,
  film: Film,
  tv: Tv,
  popcorn: Popcorn,
  clapperboard: Clapperboard,
  star: Star,
  heart: Heart,
  crown: Crown,
  flame: Flame,
  swords: Swords,
  rocket: Rocket,
  ghost: Ghost,
  skull: Skull,
  laugh: Laugh,
  drama: Drama,
  music: Music,
  book: BookOpen,
  baby: Baby,
  leaf: Leaf,
  snowflake: Snowflake,
  moon: Moon,
  globe: Globe,
  gamepad: Gamepad2,
  folder: Folder,
};

export const COLLECTION_ICONS = Object.keys(ICONS);

interface CollectionIconProps {
  name: string;
  className?: string;
  size?: number | string;
  strokeWidth?: number | string;
  'aria-hidden'?: boolean;
}

export function CollectionIcon({
  name,
  className,
  size,
  strokeWidth,
  'aria-hidden': ariaHidden,
}: CollectionIconProps) {
  const Icon = ICONS[name] ?? Folder;
  return (
    <Icon
      className={className}
      size={size}
      strokeWidth={strokeWidth}
      aria-hidden={ariaHidden}
    />
  );
}
