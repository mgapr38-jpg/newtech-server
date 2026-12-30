import React, { Component, Suspense, lazy, useEffect, type ErrorInfo, type ReactNode } from 'react';
import { RouterProvider, useLocation, useRouter } from './context/RouterContext';
import { StoreProvider, useStore } from './context/StoreContext';
import {
  AccountModal,
  CategoriesDrawer,
  FloatingSocialButtons,
  Header,
  MobileBottomNav,
  ShareProductModal,
  ToastBanner,
} from './components/StoreUI';
import NewYearOffersPage from './pages/NewYearOffersPage';
import ShopPage from './pages/ShopPage';
import ProductDetailPage from './pages/ProductDetailPage';
import CartPage from './pages/CartPage';
import CheckoutPage from './pages/CheckoutPage';
import OrdersPage from './pages/OrdersPage';
import AccountPage from './pages/AccountPage';
import FavoritesPage from './pages/FavoritesPage';
import PrivacyPage from './pages/PrivacyPage';
import { OfflineIndicator } from './components/PWAComponents';
import StoreFooter from './components/StoreFooter';
import { isNewYearCampaignActive } from './lib/newYearOffer';
import { resolveFooterConfig } from '../shared/footerConfig';
import { useSeo } from './utils/seo';

const AdminPage = lazy(() => import('./admin/AdminPage'));

const PRIVATE_ROUTE_TITLES: Record<string, string> = {
  '/cart': 'سلة المشتريات | New Tech - نيو تيك',
  '/checkout': 'إتمام الطلب | New Tech - نيو تيك',
  '/orders': 'طلباتي | New Tech - نيو تيك',
  '/favorites': 'المفضلة | New Tech - نيو تيك',
  '/wishlist': 'المفضلة | New Tech - نيو تيك',
  '/account': 'حسابي وتتبع الطلبات | New Tech - نيو تيك',
  '/profile': 'حسابي وتتبع الطلبات | New Tech - نيو تيك',
  '/admin': 'لوحة تحكم New Tech - الإدارة',
  '/owner': 'لوحة تحكم New Tech - الإدارة',
};

function PrivateRouteSeo({ pathname }: { pathname: string }) {
  const title = PRIVATE_ROUTE_TITLES[pathname] || 'لوحة تحكم New Tech - الإدارة';
  useSeo({
    title,
    description: 'صفحة خاصة بحسابك أو إدارة متجر New Tech - نيو تيك.',
    canonicalPath: pathname,
    robots: 'noindex, nofollow, noarchive',
    jsonLd: null,
  });
  return null;
}

function AdminLoadingFallback() {
  return (
    <div
      dir="rtl"
      className="flex min-h-dvh items-center justify-center bg-[#FAF3F2] px-4 text-center text-[#1A1818]"
    >
      <div className="rounded-3xl border border-black/[0.08] bg-white px-8 py-6 shadow-sm">
        <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-black/15 border-t-[#E04550]" />
        <p className="mt-3 text-[13px] font-bold text-[#5B5150]">جارٍ تحميل لوحة التحكم...</p>
      </div>
    </div>
  );
}

class ErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean; message: string }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || 'حدث خطأ غير متوقع' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Application error boundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="warm-wash flex min-h-dvh items-center justify-center p-6 text-center" dir="rtl">
          <div className="max-w-md rounded-3xl border border-black/[0.08] bg-white p-6 shadow-xl">
            <h1 className="font-display text-lg font-extrabold text-[#1a1818]">تعذّر عرض الصفحة</h1>
            <p className="mt-2 text-[13px] font-medium text-[#8C7A78]">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 rounded-2xl bg-primary px-5 py-2.5 text-[13px] font-extrabold text-white"
            >
              إعادة تحميل الصفحة
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function ScrollManager() {
  const { pathname, search, action, entryKey, navId, restoreScrollOnNav, skipScrollTopOnNav, getSavedScroll } =
    useRouter();

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const urlKey = `${pathname}${search}`;

    if (action === 'POP' || restoreScrollOnNav) {
      const targetY = getSavedScroll(entryKey, urlKey);
      if (targetY !== null && targetY > 0) {
        let attempts = 0;
        let rafId = 0;
        let timerId = 0;
        const maxAttempts = 20;

        const tryRestore = () => {
          attempts += 1;
          window.scrollTo({ top: targetY, behavior: 'auto' });
          const docHeight = document.documentElement.scrollHeight;
          const reached = Math.abs(window.scrollY - targetY) <= 4;
          const tallEnough = docHeight >= targetY + Math.min(window.innerHeight * 0.3, 200);
          if ((reached && tallEnough) || attempts >= maxAttempts) {
            return;
          }
          if (attempts < 6) {
            rafId = window.requestAnimationFrame(tryRestore);
          } else {
            timerId = window.setTimeout(tryRestore, 60);
          }
        };

        rafId = window.requestAnimationFrame(tryRestore);
        return () => {
          window.cancelAnimationFrame(rafId);
          window.clearTimeout(timerId);
        };
      }
      if (action === 'POP') {
        return;
      }
    }

    if (action === 'PUSH' && !skipScrollTopOnNav) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [pathname, search, action, entryKey, navId, restoreScrollOnNav, skipScrollTopOnNav, getSavedScroll]);

  return null;
}

function AppShell() {
  const { pathname } = useLocation();
  const { settings } = useStore();
  const isAdminRoute =
    pathname === '/admin' ||
    pathname.startsWith('/admin/') ||
    pathname === '/owner' ||
    pathname.startsWith('/owner/');
  const isPrivateRoute = Boolean(PRIVATE_ROUTE_TITLES[pathname]) || isAdminRoute;
  const offersActive = isNewYearCampaignActive(settings);
  const footerEnabled = resolveFooterConfig(settings.footerConfig, settings).enabled;
  const showFooter = footerEnabled && pathname === '/';

  if (isAdminRoute) {
    return (
      <div className="min-h-dvh w-full max-w-full overflow-x-clip bg-[#FAF3F2]">
        <PrivateRouteSeo pathname={pathname} />
        <OfflineIndicator />
        <ScrollManager />
        <Suspense fallback={<AdminLoadingFallback />}>
          <AdminPage />
        </Suspense>
        <ToastBanner />
      </div>
    );
  }

  const renderPage = () => {
    if (pathname === '/shop') return <ShopPage />;
    if (pathname.startsWith('/product/')) {
      const sku = pathname.slice('/product/'.length);
      return <ProductDetailPage sku={sku} />;
    }
    if (pathname === '/cart') return <CartPage />;
    if (pathname === '/checkout') return <CheckoutPage />;
    if (pathname === '/orders') return <OrdersPage />;
    if (pathname === '/favorites' || pathname === '/wishlist') return <FavoritesPage />;
    if (pathname === '/account' || pathname === '/profile') return <AccountPage />;
    if (pathname === '/privacy' || pathname === '/terms') return <PrivacyPage />;
    return offersActive ? <NewYearOffersPage /> : <ShopPage />;
  };

  return (
    <div className="flex min-h-dvh w-full max-w-full flex-col overflow-x-clip bg-white">
      {isPrivateRoute && <PrivateRouteSeo pathname={pathname} />}
      <OfflineIndicator />
      <Header />
      <main className={`w-full min-w-0 flex-1 ${showFooter ? 'pb-4 md:pb-0' : 'pb-20 md:pb-0'}`}>
        <ScrollManager />
        {renderPage()}
      </main>
      {showFooter && <StoreFooter />}
      <FloatingSocialButtons />
      <MobileBottomNav />
      <CategoriesDrawer />
      <AccountModal />
      <ShareProductModal />
      <ToastBanner />
    </div>
  );
}

export default function App() {
  useEffect(() => {
    document.documentElement.lang = 'ar';
    document.documentElement.dir = 'rtl';
  }, []);

  return (
    <ErrorBoundary>
      <RouterProvider>
        <StoreProvider mode="store">
          <AppShell />
        </StoreProvider>
      </RouterProvider>
    </ErrorBoundary>
  );
}
