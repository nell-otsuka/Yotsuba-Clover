import type { ReactNode } from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ContextMenuHost, type OpenContextMenuArgs } from './ContextMenuHost';
import { ContextMenuContext } from './contextMenuTrigger';

interface ContextMenuProviderProps {
  /** Changes close any open context menu (for example on user or route changes). */
  closeKey?: string;
  children: ReactNode;
}

export function ContextMenuProvider({ closeKey, children }: ContextMenuProviderProps) {
  const [request, setRequest] = useState<OpenContextMenuArgs | null>(null);

  const open = useCallback((args: OpenContextMenuArgs) => {
    if (args.actions.length === 0) return;
    setRequest(args);
  }, []);

  const close = useCallback(() => setRequest(null), []);

  useEffect(() => {
    setRequest(null);
  }, [closeKey]);

  const api = useMemo(() => ({ open, close }), [open, close]);

  return (
    <ContextMenuContext.Provider value={api}>
      {children}
      <ContextMenuHost request={request} onClose={close} />
    </ContextMenuContext.Provider>
  );
}
