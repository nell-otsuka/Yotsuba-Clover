import { Children, ReactNode } from 'react';

interface MetaLineProps {
  children: ReactNode;
  className?: string;
  /** Closer together, for narrow rows. */
  tight?: boolean;
}

/** Facts in a row, kept apart by space alone. */
export function MetaLine({ children, className = '', tight = false }: MetaLineProps) {
  return (
    <div
      className={`flex min-w-0 flex-wrap items-center gap-y-1 overflow-hidden ${tight ? 'gap-x-2.5' : 'gap-x-3 sm:gap-x-4'} ${className}`}
    >
      {Children.toArray(children)
        .filter((part) => part !== '')
        .map((part, index) => (
          <span key={index} className="inline-flex items-center whitespace-nowrap empty:hidden">
            {part}
          </span>
        ))}
    </div>
  );
}
