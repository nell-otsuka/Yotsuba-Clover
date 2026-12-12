import { CLOVER_PATHS } from '../../utils/brandIcon';

interface BrandIconProps {
  className?: string;
}

export function BrandIcon({ className = 'h-6 w-6' }: BrandIconProps) {
  return (
    <svg
      viewBox="0 0 29.894 29.895"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      {CLOVER_PATHS.map((d, idx) => (
        <path key={idx} d={d} />
      ))}
    </svg>
  );
}
