import { useState } from 'react';

interface UserAvatarProps {
  name: string;
  avatarUrl?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  useAccent?: boolean;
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
  size = 'sm',
  useAccent = true,
  className = '',
}: UserAvatarProps) {
  const cls = SIZE_CLASSES[size];
  // A picture that fails to load falls back to the initial
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  if (avatarUrl && avatarUrl !== failedUrl) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        onError={() => setFailedUrl(avatarUrl)}
        className={`${cls} shrink-0 border border-white/10 object-cover ${className}`}
      />
    );
  }

  return (
    <div
      className={`${cls} flex shrink-0 items-center justify-center font-bold ${
        useAccent ? 'bg-accent text-accent-fg' : 'bg-white/15 text-white'
      } ${className}`}
    >
      {name[0]?.toUpperCase() || 'U'}
    </div>
  );
}
