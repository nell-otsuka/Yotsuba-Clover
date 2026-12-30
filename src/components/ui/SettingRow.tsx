import type { ReactNode } from 'react';

interface SettingRowProps {
  title: string;
  help?: string;
  /** The control is a dropdown. All of them in a list are equally wide. */
  isMenu?: boolean;
  children: ReactNode;
}

const MENU =
  'shrink-0 [&_[aria-haspopup=listbox]]:w-full [&_[aria-haspopup=listbox]]:justify-between';

/** A setting with its control on the right. The help fits on two lines at most. */
export function SettingRow({ title, help, isMenu = false, children }: SettingRowProps) {
  return (
    <div className="flex min-h-16 items-center justify-between gap-3 px-4 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs text-zinc-200">{title}</p>
        {help && <p className="mt-0.5 text-[11px] leading-snug text-zinc-500">{help}</p>}
      </div>
      <div className={isMenu ? `${MENU} w-36 sm:w-40` : 'flex shrink-0'}>{children}</div>
    </div>
  );
}
