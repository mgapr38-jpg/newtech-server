import React, { Component, useEffect, type ErrorInfo, type ReactNode } from 'react';
import { RouterProvider } from '../context/RouterContext';
import { StoreProvider } from '../context/StoreContext';
import { ToastBanner } from '../components/StoreUI';
import { OfflineIndicator } from '../components/PWAComponents';
import AdminPage from './AdminPage';

class AdminErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || 'حدث خطأ غير متوقع في لوحة التحكم' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Admin application error boundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          className="flex min-h-dvh items-center justify-center bg-[#0f0407] p-6 text-center text-white"
          dir="rtl"
        >
          <div className="max-w-md rounded-3xl border border-white/20 bg-white/10 p-6 backdrop-blur-xl">
            <h1 className="font-display text-lg font-extrabold text-white">
              تعذّر عرض لوحة التحكم
            </h1>
            <p className="mt-2 text-[13px] font-medium text-white/75">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 rounded-2xl bg-gradient-to-r from-[#800020] to-[#b91c1c] px-5 py-2.5 text-[13px] font-extrabold text-white"
            >
              إعادة تحميل لوحة التحكم
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function AdminApp() {
  useEffect(() => {
    document.documentElement.lang = 'ar';
    document.documentElement.dir = 'rtl';
    let robots = document.head.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
    if (!robots) {
      robots = document.createElement('meta');
      robots.name = 'robots';
      document.head.appendChild(robots);
    }
    robots.content = 'noindex, nofollow, noarchive';
  }, []);

  return (
    <AdminErrorBoundary>
      <RouterProvider>
        <StoreProvider mode="admin">
          <div className="min-h-dvh w-full max-w-full overflow-x-clip bg-[#0f0407]">
            <OfflineIndicator />
            <AdminPage />
            <ToastBanner />
          </div>
        </StoreProvider>
      </RouterProvider>
    </AdminErrorBoundary>
  );
}
