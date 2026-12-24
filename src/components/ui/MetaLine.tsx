import { Children, ReactNode } from 'react';

interface MetaLineProps {
  children: ReactNode;
  className?: string;
  /** Closer together, for narrow rows. */
  tight?: boolean;
}

/** Details split by dots. A dot that would start a wrapped line is cut off at the edge. */
export function MetaLine({ children, className = '', tight = false }: MetaLineProps) {
  return (
    <div className="min-w-0 overflow-hidden">
      <div
        className={`flex flex-wrap items-center gap-y-1 ${tight ? '-ml-2' : '-ml-3 sm:-ml-4'} ${className}`}
      >
        {Children.toArray(children)
          .filter((part) => part !== '')
          .map((part, index) => (
            <span
              key={index}
              className={`relative inline-flex items-center whitespace-nowrap before:absolute before:text-zinc-600 ${
                tight
                  ? "pl-2 before:left-0 before:w-2 before:text-center before:content-['·']"
                  : "pl-3 before:left-0 before:w-3 before:text-center before:content-['•'] sm:pl-4 sm:before:w-4"
              }`}
            >
              {part}
            </span>
          ))}
      </div>
    </div>
  );
}
