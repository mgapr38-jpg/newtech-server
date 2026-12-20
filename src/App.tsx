import React, { Component, useEffect, type ErrorInfo, type ReactNode } from 'react';
import { Lock } from 'lucide-react';
import { Link, RouterProvider, useLocation } from './context/RouterContext';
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
import { isNewYearCampaignActive } from './lib/newYearOffer';
import { useSeo } from './utils/seo';
import { getConfiguredAdminExternalUrl } from '../shared/appConfig';

const PRIVATE_ROUTE_TITLES: Record<string, string> = {
  '/cart': 'سلة المشتريات | New Tech - نيو تيك',
  '/checkout': 'إتمام الطلب | New Tech - نيو تيك',
  '/orders': 'طلباتي | New Tech - نيو تيك',
  '/favorites': 'المفضلة | New Tech - نيو تيك',
  '/wishlist': 'المفضلة | New Tech - نيو تيك',
  '/account': 'حسابي وتتبع الطلبات | New Tech - نيو تيك',
  '/profile': 'حسابي وتتبع الطلبات | New Tech - نيو تيك',
  '/admin': 'صفحة غير متاحة | New Tech - نيو تيك',
  '/owner': 'صفحة غير متاحة | New Tech - نيو تيك',
};

function PrivateRouteSeo({ pathname }: { pathname: string }) {
  const title = PRIVATE_ROUTE_TITLES[pathname] || 'New Tech - نيو تيك';
  useSeo({
    title,
    description: 'صفحة خاصة بحسابك وطلباتك في متجر New Tech - نيو تيك.',
    canonicalPath: pathname,
    robots: 'noindex, nofollow',
    jsonLd: null,
  });
  return null;
}

/**
 * Rendered when a normal visitor navigates to /admin or /owner on the
 * public Storefront origin. ZERO admin components, auth logic, or mutations
 * are bundled or reachable from the Storefront app.
 */
function AdminAccessSeparatedNotice() {
  const configuredAdminUrl = getConfiguredAdminExternalUrl();
  return (
    <section className="mx-auto flex min-h-[60vh] max-w-lg flex-col items-center justify-center px-5 py-16 text-center">
      <div className="grid h-14 w-14 place-items-center rounded-2xl bg-primary/10 text-primary">
        <Lock size={26} />
      </div>
      <h1 className="font-display mt-4 text-xl font-extrabold text-[#1a1818]">
        منطقة مخصصة للإدارة فقط
      </h1>
      <p className="mt-2 text-[13.5px] font-medium leading-relaxed text-[#7A6C6A]">
        تم فصل لوحة تحكم المتجر في تطبيق مستقل خاص بالمسؤولين ولا يمكن الوصول إليها عبر واجهة المتجر العامة.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <Link
          to="/"
          className="inline-flex h-11 items-center rounded-2xl bg-primary px-6 text-[13px] font-extrabold text-white transition hover:bg-primary-hover"
        >
          العودة إلى المتجر
        </Link>
        {configuredAdminUrl && (
          <a
            href={configuredAdminUrl}
            rel="noopener noreferrer"
            className="inline-flex h-11 items-center rounded-2xl border border-black/10 bg-white px-5 text-[13px] font-bold text-[#1a1818] transition hover:bg-[#FAF3F2]"
          >
            فتح رابط الإدارة المنفصل
          </a>
        )}
      </div>
    </section>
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

function ScrollToTop() {
  const { pathname, search } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [pathname, search]);
  return null;
}

function AppShell() {
  const { pathname } = useLocation();
  const { settings } = useStore();
  const isBlockedAdminPath =
    pathname === '/admin' ||
    pathname.startsWith('/admin/') ||
    pathname === '/owner' ||
    pathname.startsWith('/owner/');
  const isPrivateRoute = Boolean(PRIVATE_ROUTE_TITLES[pathname]) || isBlockedAdminPath;
  const offersActive = isNewYearCampaignActive(settings);

  const renderPage = () => {
    if (isBlockedAdminPath) return <AdminAccessSeparatedNotice />;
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
      <main className="w-full min-w-0 flex-1 pb-20 md:pb-0">
        <ScrollToTop />
        {renderPage()}
      </main>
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
