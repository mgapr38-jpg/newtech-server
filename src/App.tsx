import React, { Component, useEffect, type ErrorInfo, type ReactNode } from 'react';
import { RouterProvider, useLocation } from './context/RouterContext';
import { StoreProvider } from './context/StoreContext';
import {
  AccountModal,
  CategoriesDrawer,
  FloatingCategoriesButton,
  FloatingSocialButtons,
  Header,
  MobileBottomNav,
  ShareProductModal,
  ToastBanner,
} from './components/StoreUI';
import HomePage from './pages/HomePage';
import ShopPage from './pages/ShopPage';
import ProductDetailPage from './pages/ProductDetailPage';
import CartPage from './pages/CartPage';
import CheckoutPage from './pages/CheckoutPage';
import OrdersPage from './pages/OrdersPage';
import AccountPage from './pages/AccountPage';
import FavoritesPage from './pages/FavoritesPage';
import PrivacyPage from './pages/PrivacyPage';
import AdminPage from './pages/AdminPage';
import { OfflineIndicator } from './components/PWAComponents';
import { useSeo } from './utils/seo';

const PRIVATE_ROUTE_TITLES: Record<string, string> = {
  '/cart': 'سلة المشتريات | New Tech - نيو تيك',
  '/checkout': 'إتمام الطلب | New Tech - نيو تيك',
  '/orders': 'طلباتي | New Tech - نيو تيك',
  '/favorites': 'المفضلة | New Tech - نيو تيك',
  '/wishlist': 'المفضلة | New Tech - نيو تيك',
  '/account': 'حسابي وتتبع الطلبات | New Tech - نيو تيك',
  '/profile': 'حسابي وتتبع الطلبات | New Tech - نيو تيك',
  '/admin': 'لوحة التحكم | New Tech - نيو تيك',
  '/owner': 'لوحة التحكم | New Tech - نيو تيك',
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
  const isAdmin = pathname === '/admin' || pathname === '/owner';
  const isPrivateRoute = Boolean(PRIVATE_ROUTE_TITLES[pathname]);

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
    if (isAdmin) return <AdminPage />;
    return <HomePage />;
  };

  return (
    <div className="flex min-h-dvh w-full max-w-full flex-col overflow-x-clip bg-white">
      {isPrivateRoute && <PrivateRouteSeo pathname={pathname} />}
      <OfflineIndicator />
      {!isAdmin && <Header />}
      <main className={`w-full min-w-0 flex-1 ${isAdmin ? '' : 'pb-20 md:pb-0'}`}>
        <ScrollToTop />
        {renderPage()}
      </main>
      {!isAdmin && <FloatingCategoriesButton />}
      {!isAdmin && <FloatingSocialButtons />}
      {!isAdmin && <MobileBottomNav />}
      {!isAdmin && <CategoriesDrawer />}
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
        <StoreProvider>
          <AppShell />
        </StoreProvider>
      </RouterProvider>
    </ErrorBoundary>
  );
}
