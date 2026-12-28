import { lazyView } from '../components/ui/lazyView';

export const WatchView = lazyView(async () => (await import('../features/watch/WatchView')).WatchView);
export const SettingsView = lazyView(async () => (await import('../features/settings/SettingsView')).SettingsView);
export const DiscoverView = lazyView(async () => (await import('../features/discover/DiscoverView')).DiscoverView);
export const DownloadsView = lazyView(async () => (await import('../features/downloads/DownloadsView')).DownloadsView);
export const StorageSection = lazyView(async () => (await import('../features/system/StorageSection')).StorageSection);
export const SystemView = lazyView(async () => (await import('../features/system/SystemView')).SystemView);

export function preloadAppViews(canViewAdmin: boolean) {
  const views = canViewAdmin
    ? [WatchView, SettingsView, DiscoverView, DownloadsView, SystemView, StorageSection]
    : [WatchView, SettingsView];
  void Promise.allSettled(views.map((view) => view.preload()));
}
