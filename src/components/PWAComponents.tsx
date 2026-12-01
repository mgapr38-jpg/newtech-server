import React, { useEffect, useState } from 'react';
import { Download, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { createPortal } from 'react-dom';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const onBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const onAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    install,
  };
}

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        aria-label="تثبيت التطبيق"
        title="تثبيت التطبيق على جهازك"
        className={
          compact
            ? 'inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-2xl border border-primary/25 bg-primary/5 px-3 text-[12px] font-extrabold text-primary transition hover:bg-primary hover:text-white'
            : 'inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-2xl bg-primary px-4 text-[13px] font-extrabold text-white shadow-[0_12px_24px_-14px_rgba(224,69,80,0.85)] transition hover:bg-primary-hover'
        }
      >
        <Download size={15} />
        <span>تثبيت التطبيق</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          aria-label="تثبيت التطبيق على آيفون"
          className={
            compact
              ? 'inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-2xl border border-primary/25 bg-primary/5 px-3 text-[12px] font-extrabold text-primary transition hover:bg-primary/10'
              : 'inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-2xl border border-primary/25 bg-white px-4 text-[13px] font-extrabold text-primary transition hover:bg-primary/5'
          }
        >
          <Smartphone size={15} />
          <span>تثبيت التطبيق</span>
        </button>

        {showIOSGuide &&
          createPortal(
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
              onClick={(e) => {
                if (e.target === e.currentTarget) setShowIOSGuide(false);
              }}
            >
              <div className="w-full max-w-sm rounded-3xl border border-black/[0.08] bg-white p-6 shadow-2xl">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-base font-extrabold text-[#1a1818]">
                    تثبيت التطبيق على آيفون / آيباد
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowIOSGuide(false)}
                    className="grid h-8 w-8 place-items-center rounded-xl text-[#9C8A88] hover:bg-black/[0.04]"
                  >
                    <X size={16} />
                  </button>
                </div>
                <ol className="mt-4 space-y-2.5 text-[13px] font-medium text-[#5B5150]">
                  <li className="flex items-center gap-2">
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary/10 text-[11px] font-extrabold text-primary">
                      1
                    </span>
                    <span className="flex items-center gap-1">
                      اضغط على زر المشاركة <Share size={14} className="text-primary" /> في أسفل المتصفح.
                    </span>
                  </li>
                  <li className="flex items-center gap-2">
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary/10 text-[11px] font-extrabold text-primary">
                      2
                    </span>
                    <span>مرّر للأسفل واختر «إضافة إلى الشاشة الرئيسية».</span>
                  </li>
                </ol>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="mt-5 w-full rounded-2xl bg-primary py-2.5 text-[13px] font-extrabold text-white"
                >
                  حسناً
                </button>
              </div>
            </div>,
            document.body,
          )}
      </>
    );
  }

  return null;
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return isOnline;
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 top-2 z-[60] flex justify-center px-4">
      <div className="inline-flex items-center gap-2 rounded-full bg-amber-600 px-3.5 py-1.5 text-[11.5px] font-extrabold text-white shadow-lg">
        <WifiOff size={14} />
        <span>انقطع الإنترنت — التعديلات تُحفظ وتتم مزامنتها تلقائيًا فور عودة الاتصال</span>
      </div>
    </div>
  );
}
