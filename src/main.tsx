import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { initInstantPwaUpdater } from './lib/pwaUpdater';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

initInstantPwaUpdater();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
