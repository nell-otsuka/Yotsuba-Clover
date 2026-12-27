import type { ReactNode } from 'react';

interface SectionProps {
  title: string;
  /** Shown at the end of the title row. */
  side?: ReactNode;
  children: ReactNode;
}

export function Section({ title, side, children }: SectionProps) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-base font-bold tracking-tight text-white sm:text-lg">
          {title}
        </h2>
        {side}
      </div>
      {children}
    </section>
  );
}
