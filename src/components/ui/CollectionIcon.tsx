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
  LucideIcon,
  LucideProps,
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

export function CollectionIcon({ name, ...props }: LucideProps & { name: string }) {
  const Icon = ICONS[name] ?? Folder;
  return <Icon {...props} />;
}
