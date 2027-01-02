import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { ConnectAniListScreen } from './features/anilist/ConnectAniListScreen';
import { SyncplayPopoutView } from './features/watch/SyncplayPopoutView';
import { isSyncplayPopoutWindow } from './utils/syncplayPopout';
import { registerServiceWorker } from './utils/pwa';

function pickScreen() {
  if (isSyncplayPopoutWindow()) return <SyncplayPopoutView />;
  if (window.location.pathname === '/connect-anilist') return <ConnectAniListScreen />;
  return <App />;
}

if ('scrollRestoration' in window.history) {
  window.history.scrollRestoration = 'manual';
}

registerServiceWorker();

createRoot(document.getElementById('root')!).render(<StrictMode>{pickScreen()}</StrictMode>);
