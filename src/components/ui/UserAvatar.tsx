import { useState } from 'react';
import { chatColorForeground } from '../../utils/chatColor';

interface UserAvatarProps {
  name: string;
  avatarUrl?: string;
  /** Optional custom background hex color for the fallback initial (used in chat). */
  color?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<UserAvatarProps['size']>, string> = {
  xs: 'h-6 w-6 rounded-md text-[10px]',
  sm: 'h-7 w-7 rounded-lg text-xs',
  md: 'h-9 w-9 rounded-lg text-sm',
  lg: 'h-14 w-14 rounded-2xl text-lg',
  xl: 'h-16 w-16 rounded-2xl text-xl',
};

export function UserAvatar({
  name,
  avatarUrl,
  color,
  size = 'sm',
  className = '',
}: UserAvatarProps) {
  const cls = SIZE_CLASSES[size];
  // A picture that fails to load falls back to the initial
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  if (avatarUrl && avatarUrl !== failedUrl) {
    return (
      <img
        src={avatarUrl}
        alt=""
        onError={() => setFailedUrl(avatarUrl)}
        className={`${cls} shrink-0 border border-white/10 object-cover ${className}`}
      />
    );
  }

  return (
    <div
      style={color ? { backgroundColor: color, color: chatColorForeground(color) } : undefined}
      className={`${cls} ${color ? '' : 'bg-accent text-accent-fg'} flex shrink-0 items-center justify-center font-bold ${className}`}
    >
      {name[0]?.toUpperCase() || 'U'}
    </div>
  );
}
