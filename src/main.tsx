import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Register SAMAY PWA Service Worker for offline asset & state caching
try {
  registerSW({
    immediate: true,
    onOfflineReady() {
      // Offline cache ready silently
    },
  });
} catch {
  // Ignore SW registration failure in unsupported browsers
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
