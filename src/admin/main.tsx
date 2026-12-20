import { createRoot } from 'react-dom/client';
import AdminApp from './AdminApp.tsx';
import '../index.css';

// Admin dashboard must not keep stale service worker caches from the storefront.
if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker
    .getRegistrations()
    .then((regs) => Promise.all(regs.map((r) => r.unregister())))
    .catch(() => {});
}

createRoot(document.getElementById('root')!).render(<AdminApp />);
