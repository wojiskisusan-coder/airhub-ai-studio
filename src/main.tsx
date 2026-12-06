import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { initInstantPwaUpdater } from './lib/pwaUpdater';
import { installAudioUnlockListeners } from './lib/ringtoneEngine';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

initInstantPwaUpdater();
installAudioUnlockListeners();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
