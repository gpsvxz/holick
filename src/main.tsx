import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { CurrencyProvider } from './context/CurrencyContext.tsx';
import { ImageCacheProvider } from './context/ImageCacheContext.tsx';
import './index.css';

// Register PWA service worker in production; unregister any stale dev service workers
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  if (import.meta.env.PROD) {
    registerSW({ immediate: true });
  } else {
    navigator.serviceWorker.getRegistrations().then((regs) => {
      for (const reg of regs) {
        reg.unregister().catch(() => {});
      }
    });
  }
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <CurrencyProvider>
      <ImageCacheProvider>
        <App />
      </ImageCacheProvider>
    </CurrencyProvider>
  </ErrorBoundary>
);
