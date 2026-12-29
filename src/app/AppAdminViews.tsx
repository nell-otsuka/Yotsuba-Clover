import type { ServiceId } from '../api/settingsApi';
import type { AppController } from '../hooks/useAppController';
import type { Download, MediaItem, UserAccount } from '../types';
import type { AppRoute } from '../utils/routes';
import { DiscoverView, DownloadsView, StorageSection, SystemView } from './appLazyViews';

function renderDiscoverRoute(
  ctrl: AppController,
  currentUser: UserAccount,
  route: Extract<AppRoute, { kind: 'discover' }>
) {
  const { data, nav, router, watch, itemActions } = ctrl;
  return (
    <DiscoverView
      query={route.query}
      onQueryChange={(query) => router.replaceRoute({ kind: 'discover', query })}
      isAdmin={data.accounts.isAdmin}
      items={data.items}
      downloads={data.downloads.downloads}
      aniListConnected={data.features.anilist && currentUser.anilistConnected}
      onOpenItem={nav.openItem}
      onWatchItem={(it) => watch.watchTitle(it)}
      onDownload={(it) => void itemActions.openReleases(it)}
      onToggleInCatalog={data.library.toggleInCatalog}
      notify={ctrl.notify}
    />
  );
}

function renderDownloadsRoute(ctrl: AppController) {
  const { data, nav, watch, itemActions } = ctrl;
  const { isAdmin } = data.accounts;
  return (
    <DownloadsView
      items={data.items}
      isAdmin={isAdmin}
      actions={itemActions.downloadActions}
      feed={{
        downloads: data.downloads.downloads,
        recent: data.downloads.recent,
        speedMBs: data.downloads.speedMBs,
        unreachable: data.downloads.unreachable,
        isLoaded: data.downloads.isLoaded,
        isServerAnswering: data.downloads.isServerAnswering,
      }}
      vpn={{
        isDown: data.system.isVpnDown,
        isReconnecting: data.system.busyAction === 'vpn',
        onReconnect:
          isAdmin && data.system.canSwitchVpn ? itemActions.askToReconnectVpn : undefined,
      }}
      navigation={{
        onOpenDownload: (d: Download) => nav.openItem(itemActions.findItem(d)),
        onOpenItem: nav.openItem,
        onWatchItem: (it: MediaItem) => watch.watchTitle(it),
        onGoToDiscover: () => nav.openTab('discover'),
        onOpenReleases: (item: MediaItem, season?: number) =>
          void itemActions.openReleases(item, season),
      }}
    />
  );
}

function renderSystemRoute(
  ctrl: AppController,
  route: Extract<AppRoute, { kind: 'system' }>
) {
  const { data, nav, router, itemActions } = ctrl;
  const { isAdmin } = data.accounts;
  return (
    <SystemView
      tab={route.tab ?? 'services'}
      onSelectTab={(tab: 'services' | 'storage') =>
        router.pushRoute(tab === 'storage' ? { kind: 'system', tab } : { kind: 'system' })
      }
      storage={
        <StorageSection
          isAdmin={isAdmin}
          freeSpaceGB={data.system.freeSpaceGB}
          totalSpaceGB={data.system.totalSpaceGB}
          isSpaceLoading={!data.system.isLoaded}
          items={data.items}
          onOpenReleases={(item) => void itemActions.openReleases(item)}
          onDeleteTitle={itemActions.askDeleteTitle}
          onOpenItem={nav.openItem}
        />
      }
      isAdmin={isAdmin}
      status={{
        services: data.system.services,
        expectedServices: data.system.expectedServices,
        isAnswering: data.system.isAnswering,
        health: data.system.health,
        isDiskNearlyFull: ctrl.isDiskNearlyFull,
        canSwitchVpn: data.system.canSwitchVpn,
        seasonsMatch: data.system.seasonsMatch,
        busyAction: data.system.busyAction,
      }}
      actions={{
        onReconnectVpn: itemActions.askToReconnectVpn,
        onScanJellyfin: data.system.scanJellyfin,
        onSyncProwlarr: data.system.syncProwlarr,
        onMatchSeasons: data.system.matchSeasons,
        onOpenSettings: (service: ServiceId) => nav.openSettingsAt('services', service),
      }}
    />
  );
}

interface AdminViewsProps {
  controller: AppController;
  currentUser: UserAccount;
  route: AppRoute;
}

/** Renders admin-only routed views (Discover, Downloads, System). */
export function AdminViews({ controller, currentUser, route }: AdminViewsProps) {
  if (route.kind === 'discover') return renderDiscoverRoute(controller, currentUser, route);
  if (route.kind === 'downloads') return renderDownloadsRoute(controller);
  if (route.kind === 'system') return renderSystemRoute(controller, route);
  return null;
}
