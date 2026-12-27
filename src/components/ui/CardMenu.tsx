import { ActionMenu, MenuAction } from './ActionMenu';

/** The menu at the end of the title line, right below the wide picture of a card. */
export function CardMenu({ ariaLabel, actions }: { ariaLabel: string; actions: MenuAction[] }) {
  if (actions.length === 0) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-20 aspect-video">
      <div className="pointer-events-auto absolute right-0 top-full mt-1.5 pointer-coarse:mt-0">
        <ActionMenu ariaLabel={ariaLabel} actions={actions} size="card" />
      </div>
    </div>
  );
}
