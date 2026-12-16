import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { SyncplayPopoutView } from './features/watch/SyncplayPopoutView';
import { isSyncplayPopoutWindow } from './utils/syncplayPopout';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isSyncplayPopoutWindow() ? <SyncplayPopoutView /> : <App />}
  </StrictMode>
);
