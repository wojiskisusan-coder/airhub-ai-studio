import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { initInstantPwaUpdater } from './lib/pwaUpdater';
import { installAudioUnlockListeners } from './lib/ringtoneEngine';
import { applyBanglaFontMode, loadBanglaFontMode } from './lib/chatThemes';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

initInstantPwaUpdater();
installAudioUnlockListeners();
applyBanglaFontMode(loadBanglaFontMode());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
