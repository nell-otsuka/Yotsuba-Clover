import type { ComponentType } from 'react';
import { AlertTriangle, CheckCircle2, CircleHelp, ExternalLink, Loader2 } from 'lucide-react';
import type { ServiceId } from '../../api/settingsApi';
import { SMALL_BUTTON_CLASS } from '../../components/ui/buttonClasses';
import type { SystemAction } from '../../hooks/useSystemState';
import type { ServiceHealth } from '../../types';
import { resolveServiceHref } from '../../utils/serviceLink';
import { SERVICE_INFO } from '../services';

export interface CardAction {
  id: SystemAction;
  label: string;
  icon: ComponentType<{ className?: string }>;
  run: () => void;
}

interface ServiceStatusIconProps {
  isChecking: boolean;
  status: ServiceHealth['status'] | 'unknown';
}

function ServiceStatusIcon({ isChecking, status }: ServiceStatusIconProps) {
  if (isChecking) {
    return <span className="mt-0.5 h-4 w-4 shrink-0 animate-pulse rounded-full bg-white/[0.06]" />;
  }
  if (status === 'healthy') {
    return <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />;
  }
  if (status === 'unknown') {
    return <CircleHelp className="mt-0.5 h-4 w-4 shrink-0 text-zinc-500" />;
  }
  return <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />;
}

interface ServiceCardActionsProps {
  service: ServiceHealth;
  actions: CardAction[];
  needsFix: boolean;
  href: string | null;
  isFirstCheck: boolean;
  busyAction: SystemAction | null;
  onOpenSettings: (service: ServiceId) => void;
}

function ServiceCardActions({
  service,
  actions,
  needsFix,
  href,
  isFirstCheck,
  busyAction,
  onOpenSettings,
}: ServiceCardActionsProps) {
  if (!needsFix && actions.length === 0) return null;
  return (
    <div className="mt-auto flex gap-2 pt-1">
      {actions.map(({ id, label, icon: Icon, run }) => (
        <button
          key={id}
          type="button"
          onClick={run}
          disabled={busyAction !== null || isFirstCheck}
          className={`${SMALL_BUTTON_CLASS} min-w-0 flex-1`}
        >
          {busyAction === id ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-zinc-400" />
          ) : (
            <Icon className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
          )}
          {label}
        </button>
      ))}
      {needsFix &&
        (service.fixInService && (href || isFirstCheck) ? (
          <a
            href={href ?? undefined}
            target="_blank"
            rel="noreferrer"
            className={`${SMALL_BUTTON_CLASS} min-w-0 flex-1 ${
              isFirstCheck ? 'pointer-events-none opacity-50' : ''
            }`}
          >
            <ExternalLink className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
            Open {service.name}
          </a>
        ) : (
          <button
            type="button"
            onClick={() => onOpenSettings(service.id as ServiceId)}
            className={`${SMALL_BUTTON_CLASS} min-w-0 flex-1`}
          >
            Fix in Settings
          </button>
        ))}
    </div>
  );
}

interface ServiceHealthCardProps {
  service: ServiceHealth;
  spanClass: string;
  isAnswering: boolean;
  isFirstCheck: boolean;
  isAdmin: boolean;
  busyAction: SystemAction | null;
  actions: CardAction[];
  onOpenSettings: (service: ServiceId) => void;
}

export function ServiceHealthCard({
  service,
  spanClass,
  isAnswering,
  isFirstCheck,
  isAdmin,
  busyAction,
  actions,
  onOpenSettings,
}: ServiceHealthCardProps) {
  const needsFix = isAdmin && service.status === 'warning';
  const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
  const status = isAnswering ? service.status : 'unknown';
  const detail = isAnswering ? service.detail : 'Not checked';
  const isChecking = isFirstCheck && isAnswering;
  const href = isAdmin ? resolveServiceHref(service.url, hostname) : null;

  return (
    <div
      className={`glass-panel flex flex-col gap-2 rounded-2xl px-3.5 py-3 col-span-12 ${spanClass}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          {href ? (
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              className="group flex h-5 items-center gap-1.5 font-display text-sm font-bold text-white transition-colors hover:text-accent"
            >
              <span className="truncate">{service.name}</span>
              <ExternalLink className="h-3 w-3 shrink-0 text-zinc-500 transition-colors group-hover:text-accent" />
            </a>
          ) : (
            <h3 className="h-5 truncate font-display text-sm font-bold leading-5 text-white">
              {service.name}
            </h3>
          )}
          <p className="truncate text-[11px] text-zinc-500">
            {SERVICE_INFO[service.id as ServiceId].use}
          </p>
        </div>
        <ServiceStatusIcon isChecking={isChecking} status={status} />
      </div>

      {isChecking ? (
        <div className="h-4 w-2/5 animate-pulse rounded bg-white/[0.06]" />
      ) : (
        <p className="line-clamp-2 text-[11px] leading-4 text-zinc-400" title={detail}>
          {detail}
        </p>
      )}

      <ServiceCardActions
        service={service}
        actions={actions}
        needsFix={needsFix}
        href={href}
        isFirstCheck={isFirstCheck}
        busyAction={busyAction}
        onOpenSettings={onOpenSettings}
      />
    </div>
  );
}
