import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Database,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Wifi,
  WifiOff,
} from 'lucide-react';

interface BillingStatsPayload {
  billingStartDay: number;
  cycleStartIso: string;
  cycleEndIso: string;
  daysTotal: number;
  daysElapsed: number;
  daysRemaining: number;
  elapsedPct: number;
  remainingPct: number;
  config: {
    billingStartDay: number;
    bandwidthLimitGb: number;
    readsLimit: number;
    baselineBandwidthGb: number;
    baselineReads: number;
  };
  bandwidth: {
    usedBytes: number;
    limitBytes: number;
    remainingBytes: number;
    usedPct: number;
    remainingPct: number;
    trackedBytes: number;
  };
  reads: {
    used: number;
    limit: number;
    remaining: number;
    usedPct: number;
    remainingPct: number;
    tracked: number;
  };
  updatedAt: string;
}

interface AppwriteStatsPayload {
  ok: boolean;
  generatedAt: string;
  billing: BillingStatsPayload;
  connection: {
    configured: boolean;
    endpoint: string;
    databaseId: string;
    mediaBucketId: string;
    sharedBackupBucket: boolean;
    catalogSource: 'appwrite-live' | 'appwrite-cache' | 'offline-fallback';
    quotaExceeded: boolean;
    versionSynced: boolean;
    versionSyncDirty: boolean;
    versionSyncLastError: string | null;
    startupBootstrapStatus: string;
    cacheVersion: number;
    lastCacheReason: string;
  };
  reads: {
    startedAt: string;
    uptimeSeconds: number;
    versionChecks: number;
    fullCatalogScans: number;
    fullCatalogDocsRead: number;
    versionStamps: number;
    versionStampFailures: number;
    paymentMethodReads: number;
    versionCheckIntervalMs: number;
    catalogTtlMs: number;
    quotaBackoffMs: number;
    catalogSyncedAt: string | null;
    catalogVersionCheckedAt: string | null;
    lastFullSyncIso: string | null;
    remoteUpdatedAt: string | null;
    lastErrorAt: string | null;
    lastErrorMessage: string | null;
  };
  bandwidth: {
    catalog: {
      requests200: number;
      requests304: number;
      payloadBytes: number;
      bytesServed: number;
      bytesSaved304: number;
      hitRate304: number;
    };
    media: {
      localHits: number;
      local304: number;
      localBytesServed: number;
      appwriteHits: number;
      appwrite304: number;
      appwriteBytesPulled: number;
      proxyErrors: number;
    };
  };
  footprint: {
    productsCount: number;
    categoriesCount: number;
    ordersCount: number;
    outOfStockCount: number;
    storeDbBytes: number;
    verifiedManifestCount: number;
    verifiedManifestBytes: number;
    images: {
      appwrite: number;
      local: number;
      proxy: number;
      other: number;
    };
  };
}

interface HealthCheckResult {
  connected?: boolean;
  ok?: boolean;
  errors?: string[];
}

interface AdminAppwriteStatsProps {
  adminFetch: (url: string, init?: RequestInit) => Promise<Response>;
  onError: (message: string) => void;
}

const CARD_CLS = 'rounded-2xl border border-black/[0.07] bg-white p-4 shadow-sm sm:p-5';
const INPUT_CLS =
  'w-full rounded-xl border border-black/[0.12] bg-white px-3 py-2 text-[13px] font-bold text-[#1A1818] transition focus:border-[#E04550] focus:outline-none focus:ring-2 focus:ring-[#E04550]/15 tabular-nums';

function formatBytes(bytes: number): string {
  const safe = Math.max(0, Number(bytes) || 0);
  if (safe < 1024) return `${safe} B`;
  const kb = safe / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(mb >= 100 ? 1 : 2)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  if (days > 0) return `${days} يوم ${hours} س`;
  if (hours > 0) return `${hours} س ${mins} د`;
  if (mins > 0) return `${mins} دقيقة`;
  return `${s} ثانية`;
}

function formatTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('ar-EG', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    day: 'numeric',
    month: 'short',
  });
}

function formatDateShort(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' });
}

function formatPct(pct: number): string {
  const clamped = Math.min(100, Math.max(0, Number(pct) || 0));
  if (clamped === 0) return '0%';
  if (clamped < 1) return `${clamped.toFixed(2)}%`;
  if (clamped < 10 && clamped % 1 !== 0) return `${clamped.toFixed(1)}%`;
  return `${Math.round(clamped)}%`;
}

function UsageRing({
  title,
  percent,
  color,
  trackColor = 'rgba(26,24,24,0.08)',
  centerSub,
  footerLine1,
  footerLine2,
}: {
  title: string;
  percent: number;
  color: string;
  trackColor?: string;
  centerSub: string;
  footerLine1: string;
  footerLine2: string;
}) {
  const clamped = Math.min(100, Math.max(0, Number(percent) || 0));
  const size = 112;
  const stroke = 10;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (clamped / 100) * circumference;

  return (
    <div className="flex flex-col items-center rounded-2xl border border-black/[0.06] bg-[#FBF6F5] px-3 py-4 text-center">
      <div className="relative flex h-[112px] w-[112px] items-center justify-center">
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={trackColor}
            strokeWidth={stroke}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            className="transition-all duration-500 ease-out"
          />
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-2">
          <span className="text-[19px] font-extrabold leading-none text-[#1A1818] tabular-nums">
            {formatPct(clamped)}
          </span>
          <span className="mt-1 text-[10.5px] font-bold text-[#7A6C6A]">{centerSub}</span>
        </div>
      </div>

      <p className="mt-2.5 text-[13px] font-extrabold text-[#1A1818]">{title}</p>
      <p className="mt-0.5 text-[11.5px] font-bold text-[#5B5150] tabular-nums">{footerLine1}</p>
      <p className="mt-0.5 text-[11px] font-medium text-[#7A6C6A] tabular-nums">{footerLine2}</p>
    </div>
  );
}

function usageColor(usedPct: number): string {
  if (usedPct >= 90) return '#E04550';
  if (usedPct >= 70) return '#F59E0B';
  return '#10B981';
}

function StatRow({ label, value, tone }: { label: string; value: React.ReactNode; tone?: 'ok' | 'warn' | 'err' }) {
  const colorClass =
    tone === 'ok'
      ? 'text-emerald-700'
      : tone === 'warn'
        ? 'text-amber-700'
        : tone === 'err'
          ? 'text-red-700'
          : 'text-[#1A1818]';
  return (
    <div className="flex items-center justify-between gap-3 border-b border-black/[0.05] py-2.5 text-[13px] last:border-b-0">
      <span className="font-semibold text-[#5B5150]">{label}</span>
      <span className={`font-extrabold tabular-nums ${colorClass}`}>{value}</span>
    </div>
  );
}

export default function AdminAppwriteStats({ adminFetch, onError }: AdminAppwriteStatsProps) {
  const [stats, setStats] = useState<AppwriteStatsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [healthResult, setHealthResult] = useState<{ ok: boolean; text: string } | null>(null);

  const [showBillingEdit, setShowBillingEdit] = useState(false);
  const [savingBilling, setSavingBilling] = useState(false);
  const [billingFeedback, setBillingFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [billingStartDay, setBillingStartDay] = useState('17');
  const [bandwidthLimitGb, setBandwidthLimitGb] = useState('10');
  const [readsLimit, setReadsLimit] = useState('750000');
  const [baselineBandwidthGb, setBaselineBandwidthGb] = useState('0');
  const [baselineReads, setBaselineReads] = useState('0');

  const syncFormFromBilling = (b: BillingStatsPayload) => {
    setBillingStartDay(String(b.config.billingStartDay));
    setBandwidthLimitGb(String(b.config.bandwidthLimitGb));
    setReadsLimit(String(b.config.readsLimit));
    setBaselineBandwidthGb(String(b.config.baselineBandwidthGb));
    setBaselineReads(String(b.config.baselineReads));
  };

  const loadStats = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const resp = await adminFetch('/api/admin/appwrite-stats');
        const json = (await resp.json().catch(() => null)) as
          | (AppwriteStatsPayload & { error?: string })
          | null;
        if (!resp.ok || !json?.ok) {
          throw new Error(json?.error || `فشل تحميل بيانات Appwrite (${resp.status})`);
        }
        setStats(json);
        if (!silent && json.billing) syncFormFromBilling(json.billing);
      } catch (err) {
        onError(err instanceof Error ? err.message : 'تعذّر تحميل بيانات Appwrite');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [adminFetch, onError],
  );

  useEffect(() => {
    void loadStats(false);
  }, [loadStats]);

  const handleSaveBillingConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBilling(true);
    setBillingFeedback(null);
    try {
      const resp = await adminFetch('/api/admin/appwrite-stats/billing-config', {
        method: 'PUT',
        body: JSON.stringify({
          billingStartDay: Number(billingStartDay),
          bandwidthLimitGb: Number(bandwidthLimitGb),
          readsLimit: Number(readsLimit),
          baselineBandwidthGb: Number(baselineBandwidthGb),
          baselineReads: Number(baselineReads),
        }),
      });
      const json = (await resp.json().catch(() => null)) as {
        ok?: boolean;
        billing?: BillingStatsPayload;
        error?: string;
      } | null;
      if (!resp.ok || !json?.ok || !json.billing) {
        throw new Error(json?.error || `فشل حفظ إعدادات الفوترة (${resp.status})`);
      }
      setStats((prev) => (prev ? { ...prev, billing: json.billing! } : prev));
      syncFormFromBilling(json.billing);
      setBillingFeedback({ ok: true, text: 'تم حفظ إعدادات دورة الفوترة والحدود بنجاح.' });
      setShowBillingEdit(false);
    } catch (err) {
      setBillingFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'تعذّر حفظ إعدادات الفوترة',
      });
    } finally {
      setSavingBilling(false);
    }
  };

  const handleHealthCheck = async () => {
    setCheckingHealth(true);
    setHealthResult(null);
    try {
      const resp = await adminFetch('/api/appwrite/health');
      const json = (await resp.json().catch(() => null)) as HealthCheckResult | null;
      if (!resp.ok) {
        throw new Error(`تعذّر فحص الاتصال (${resp.status})`);
      }
      const isOk = Boolean(json?.connected ?? json?.ok);
      if (isOk) {
        setHealthResult({ ok: true, text: 'الاتصال بـ Appwrite Cloud يعمل بشكل طبيعي.' });
      } else {
        const firstErr = Array.isArray(json?.errors) && json.errors[0] ? String(json.errors[0]) : 'غير متصل';
        setHealthResult({ ok: false, text: firstErr });
      }
      void loadStats(true);
    } catch (err) {
      setHealthResult({
        ok: false,
        text: err instanceof Error ? err.message : 'فشل فحص الاتصال بـ Appwrite',
      });
    } finally {
      setCheckingHealth(false);
    }
  };

  if (loading && !stats) {
    return (
      <div className={`${CARD_CLS} flex items-center justify-center gap-2.5 py-14`}>
        <Loader2 size={20} className="animate-spin text-[#E04550]" />
        <span className="text-[13.5px] font-bold text-[#5B5150]">جارٍ تحميل تحليل Appwrite...</span>
      </div>
    );
  }

  if (!stats) {
    return (
      <div className={`${CARD_CLS} flex flex-col items-center gap-3 py-12 text-center`}>
        <AlertCircle size={26} className="text-red-500" />
        <p className="text-[14px] font-bold text-[#1A1818]">تعذّر عرض البيانات حاليًا</p>
        <button
          type="button"
          onClick={() => void loadStats(false)}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#E04550] px-4 text-[13px] font-extrabold text-white transition hover:bg-[#C93641]"
        >
          <RefreshCw size={14} />
          إعادة المحاولة
        </button>
      </div>
    );
  }

  const { billing, connection, reads, bandwidth, footprint } = stats;
  const totalCatalogReqs = bandwidth.catalog.requests200 + bandwidth.catalog.requests304;
  const ratio304 = totalCatalogReqs > 0 ? Math.round((bandwidth.catalog.requests304 / totalCatalogReqs) * 100) : 0;
  const ratio200 = totalCatalogReqs > 0 ? 100 - ratio304 : 0;

  const totalImages =
    footprint.images.appwrite + footprint.images.local + footprint.images.proxy + footprint.images.other;
  const pctAppwriteImg = totalImages > 0 ? Math.round((footprint.images.appwrite / totalImages) * 100) : 0;
  const pctLocalImg = totalImages > 0 ? Math.round((footprint.images.local / totalImages) * 100) : 0;
  const pctProxyImg = totalImages > 0 ? Math.round((footprint.images.proxy / totalImages) * 100) : 0;

  const sourceBadge = connection.quotaExceeded
    ? { label: 'تجاوز الحصة — وضع الكاش', cls: 'bg-red-50 text-red-700 ring-red-200', icon: WifiOff }
    : connection.catalogSource === 'appwrite-live'
      ? { label: 'متصل (Live)', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200', icon: Wifi }
      : connection.catalogSource === 'appwrite-cache'
        ? { label: 'يعمل من الكاش المزامن', cls: 'bg-amber-50 text-amber-700 ring-amber-200', icon: Database }
        : { label: 'نسخة احتياطية محلية', cls: 'bg-black/[0.05] text-[#5B5150] ring-black/[0.08]', icon: WifiOff };
  const BadgeIcon = sourceBadge.icon;

  return (
    <section className="space-y-4">
      {/* Top Summary Header */}
      <div className={`${CARD_CLS} flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between`}>
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E04550]/10 text-[#E04550]">
            <Activity size={20} />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[16px] font-extrabold text-[#1A1818]">تحليل Appwrite</h2>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11.5px] font-bold ring-1 ${sourceBadge.cls}`}
              >
                <BadgeIcon size={12} />
                {sourceBadge.label}
              </span>
            </div>
            <p className="mt-0.5 text-[12px] font-medium text-[#7A6C6A]">
              ملخص مباشر للقراءات والباندويث منذ تشغيل السيرفر ({formatDuration(reads.uptimeSeconds)}) · آخر قراءة للوحة{' '}
              {formatTime(stats.generatedAt)}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => void handleHealthCheck()}
            disabled={checkingHealth}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-black/[0.1] bg-white px-3 text-[12.5px] font-bold text-[#1A1818] transition hover:bg-[#FAF3F2] disabled:opacity-60"
          >
            {checkingHealth ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />}
            فحص الاتصال
          </button>
          <button
            type="button"
            onClick={() => void loadStats(true)}
            disabled={refreshing}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#E04550] px-3.5 text-[12.5px] font-extrabold text-white transition hover:bg-[#C93641] disabled:opacity-60"
          >
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
            تحديث
          </button>
        </div>
      </div>

      {healthResult && (
        <div
          role={healthResult.ok ? 'status' : 'alert'}
          className={`flex items-center gap-2 rounded-2xl border px-4 py-2.5 text-[13px] font-bold ${
            healthResult.ok
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          {healthResult.ok ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
          <span>{healthResult.text}</span>
        </div>
      )}

      {/* Monthly Billing Cycle Circles */}
      <div className={CARD_CLS}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarClock size={18} className="text-[#E04550]" />
            <div>
              <h3 className="text-[14.5px] font-extrabold text-[#1A1818]">نسبة الاستهلاك الشهري ودورة الفوترة</h3>
              <p className="text-[11.5px] font-medium text-[#7A6C6A]">
                الدورة الحالية: من {formatDateShort(billing.cycleStartIso)} إلى {formatDateShort(billing.cycleEndIso)} (يوم{' '}
                {billing.billingStartDay} من كل شهر)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              if (!showBillingEdit) syncFormFromBilling(billing);
              setShowBillingEdit((v) => !v);
            }}
            className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-black/[0.1] bg-white px-3 text-[12px] font-bold text-[#5B5150] transition hover:bg-[#FAF3F2] hover:text-[#1A1818]"
          >
            <SlidersHorizontal size={13} />
            <span>{showBillingEdit ? 'إخفاء الإعدادات' : 'إعدادات الفوترة'}</span>
          </button>
        </div>

        {billingFeedback && (
          <div
            role={billingFeedback.ok ? 'status' : 'alert'}
            className={`mb-3 flex items-center gap-2 rounded-xl border px-3 py-2 text-[12px] font-bold ${
              billingFeedback.ok
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-red-200 bg-red-50 text-red-700'
            }`}
          >
            {billingFeedback.ok ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
            <span>{billingFeedback.text}</span>
          </div>
        )}

        {showBillingEdit && (
          <form
            onSubmit={handleSaveBillingConfig}
            className="mb-4 grid grid-cols-1 gap-3 rounded-2xl border border-black/[0.06] bg-[#FBF6F5] p-3.5 sm:grid-cols-2 lg:grid-cols-5"
          >
            <label className="block">
              <span className="mb-1 block text-[11px] font-bold text-[#5B5150]">يوم بداية الفوترة (1–28)</span>
              <input
                type="number"
                min={1}
                max={28}
                step={1}
                value={billingStartDay}
                onChange={(e) => setBillingStartDay(e.target.value)}
                className={INPUT_CLS}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-bold text-[#5B5150]">حد الباندويث الشهري (GB)</span>
              <input
                type="number"
                min={0.1}
                step="any"
                value={bandwidthLimitGb}
                onChange={(e) => setBandwidthLimitGb(e.target.value)}
                className={INPUT_CLS}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-bold text-[#5B5150]">حد القراءات الشهري</span>
              <input
                type="number"
                min={100}
                step={100}
                value={readsLimit}
                onChange={(e) => setReadsLimit(e.target.value)}
                className={INPUT_CLS}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-bold text-[#5B5150]">مستهلك مسبقًا (GB) اختياري</span>
              <input
                type="number"
                min={0}
                step="any"
                value={baselineBandwidthGb}
                onChange={(e) => setBaselineBandwidthGb(e.target.value)}
                className={INPUT_CLS}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-bold text-[#5B5150]">قراءات مسبقة اختياري</span>
              <input
                type="number"
                min={0}
                step={1}
                value={baselineReads}
                onChange={(e) => setBaselineReads(e.target.value)}
                className={INPUT_CLS}
              />
            </label>
            <div className="flex items-center justify-end gap-2 sm:col-span-2 lg:col-span-5">
              <button
                type="submit"
                disabled={savingBilling}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#E04550] px-4 text-[12.5px] font-extrabold text-white transition hover:bg-[#C93641] disabled:opacity-60"
              >
                {savingBilling ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                حفظ الإعدادات
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <UsageRing
            title="الاستهلاك الشهري (الباندويث)"
            percent={billing.bandwidth.usedPct}
            color={usageColor(billing.bandwidth.usedPct)}
            centerSub="مستهلك"
            footerLine1={`${formatBytes(billing.bandwidth.usedBytes)} / ${billing.config.bandwidthLimitGb} GB`}
            footerLine2={`المتبقي: ${formatPct(billing.bandwidth.remainingPct)} (${formatBytes(billing.bandwidth.remainingBytes)})`}
          />
          <UsageRing
            title="المتبقي من الشهر"
            percent={billing.remainingPct}
            color="#3B82F6"
            centerSub="متبقي"
            footerLine1={`${billing.daysRemaining} يوم متبقي من ${billing.daysTotal}`}
            footerLine2={`مضى: ${billing.daysElapsed} يوم (${formatPct(billing.elapsedPct)})`}
          />
          <UsageRing
            title="استهلاك القراءات الشهري"
            percent={billing.reads.usedPct}
            color={usageColor(billing.reads.usedPct)}
            centerSub="مستهلك"
            footerLine1={`${billing.reads.used.toLocaleString('en-US')} / ${billing.reads.limit.toLocaleString('en-US')}`}
            footerLine2={`المتبقي: ${formatPct(billing.reads.remainingPct)} (${billing.reads.remaining.toLocaleString('en-US')})`}
          />
          <UsageRing
            title="نسبة توفير الكاش (304)"
            percent={bandwidth.catalog.hitRate304}
            color="#10B981"
            centerSub="توفير"
            footerLine1={`${bandwidth.catalog.requests304} طلب موفّر · ${bandwidth.catalog.requests200} تحميل`}
            footerLine2={`وفّر ${formatBytes(bandwidth.catalog.bytesSaved304)}`}
          />
        </div>

        {billing.config.baselineBandwidthGb === 0 && billing.config.baselineReads === 0 && (
          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/90 px-3.5 py-2.5 text-[12px] font-semibold text-amber-900">
            <span>
              تم ضبط بداية الدورة على يوم <strong>{billing.billingStartDay}</strong> من كل شهر. لأن Appwrite لا يتيح قراءة الاستهلاك التاريخي من يوم 17/12 عبر مفتاح API، يُسجّل العداد القراءات الفعلية للمستندات منذ تشغيل السيرفر فقط. لمطابقة حسابك بالضبط أدخل أرقام صفحة <span dir="ltr" className="font-extrabold">Usage</span> من Appwrite Console كرصيد مبدئي.
            </span>
            <button
              type="button"
              onClick={() => {
                syncFormFromBilling(billing);
                setShowBillingEdit(true);
              }}
              className="inline-flex h-8 shrink-0 items-center rounded-lg bg-amber-600 px-3 text-[11.5px] font-extrabold text-white transition hover:bg-amber-700"
            >
              إدخال أرقام Console
            </button>
          </div>
        )}
      </div>

      {/* 4 Concise KPI Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className={CARD_CLS}>
          <p className="text-[12px] font-bold text-[#7A6C6A]">المستندات المقروءة (فعلية)</p>
          <p className="mt-1 text-[24px] font-extrabold leading-tight text-[#1A1818] tabular-nums">
            {(reads.fullCatalogDocsRead + reads.versionChecks + reads.paymentMethodReads).toLocaleString('en-US')}
          </p>
          <p className="mt-1 text-[11.5px] font-medium text-[#7A6C6A]">
            مزامنات كاملة: <span className="font-bold text-[#1A1818] tabular-nums">{reads.fullCatalogScans}</span> · فحص: <span className="font-bold text-[#1A1818] tabular-nums">{reads.versionChecks}</span>
          </p>
        </div>

        <div className={CARD_CLS}>
          <p className="text-[12px] font-bold text-[#7A6C6A]">كفاءة الكاش (304)</p>
          <p className="mt-1 text-[24px] font-extrabold leading-tight text-emerald-700 tabular-nums">
            {bandwidth.catalog.hitRate304}%
          </p>
          <p className="mt-1 text-[11.5px] font-medium text-[#7A6C6A]">
            <span className="font-bold text-[#1A1818] tabular-nums">{bandwidth.catalog.requests304}</span> توفير ·{' '}
            <span className="font-bold text-[#1A1818] tabular-nums">{bandwidth.catalog.requests200}</span> تحميل
          </p>
        </div>

        <div className={CARD_CLS}>
          <p className="text-[12px] font-bold text-[#7A6C6A]">باندويث الكتالوج</p>
          <p className="mt-1 text-[24px] font-extrabold leading-tight text-[#1A1818] tabular-nums">
            {formatBytes(bandwidth.catalog.bytesServed)}
          </p>
          <p className="mt-1 text-[11.5px] font-medium text-emerald-700">
            تم توفير <span className="font-bold tabular-nums">{formatBytes(bandwidth.catalog.bytesSaved304)}</span>
          </p>
        </div>

        <div className={CARD_CLS}>
          <p className="text-[12px] font-bold text-[#7A6C6A]">باندويث الصور (Proxy)</p>
          <p className="mt-1 text-[24px] font-extrabold leading-tight text-[#1A1818] tabular-nums">
            {formatBytes(bandwidth.media.appwriteBytesPulled)}
          </p>
          <p className="mt-1 text-[11.5px] font-medium text-[#7A6C6A]">
            محلي موفّر:{' '}
            <span className="font-bold text-emerald-700 tabular-nums">
              {formatBytes(bandwidth.media.localBytesServed)}
            </span>
          </p>
        </div>
      </div>

      {/* 2-Column Detailed Breakdown */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Reads & Sync */}
        <div className={CARD_CLS}>
          <div className="mb-2 flex items-center gap-2">
            <Database size={17} className="text-[#E04550]" />
            <h3 className="text-[14.5px] font-extrabold text-[#1A1818]">القراءات والمزامنة</h3>
          </div>
          <StatRow label="قاعدة البيانات" value={connection.databaseId || '—'} />
          <StatRow
            label="مزامنة الإصدار (updatedAt)"
            value={connection.versionSynced ? 'متزامنة' : 'تحتاج مزامنة'}
            tone={connection.versionSynced ? 'ok' : 'warn'}
          />
          <StatRow
            label="فحوصات الإصدار (قراءة واحدة/فحص)"
            value={reads.versionChecks.toLocaleString('en-US')}
          />
          <StatRow
            label="قراءات طرق الدفع"
            value={reads.paymentMethodReads.toLocaleString('en-US')}
          />
          <StatRow
            label="تحديثات رقم الإصدار (كتابة)"
            value={
              reads.versionStampFailures > 0
                ? `${reads.versionStamps} (فشل: ${reads.versionStampFailures})`
                : reads.versionStamps.toLocaleString('en-US')
            }
            tone={reads.versionStampFailures > 0 ? 'warn' : undefined}
          />
          <StatRow
            label="فترة الفحص / TTL الكتالوج"
            value={`${Math.round(reads.versionCheckIntervalMs / 1000)} ث / ${Math.round(reads.catalogTtlMs / 60000)} د`}
          />
          <StatRow label="آخر مزامنة كاملة" value={formatTime(reads.lastFullSyncIso)} />
          <StatRow label="آخر فحص إصدار" value={formatTime(reads.catalogVersionCheckedAt)} />
        </div>

        {/* Bandwidth & Footprint */}
        <div className={CARD_CLS}>
          <div className="mb-2 flex items-center gap-2">
            <HardDrive size={17} className="text-[#E04550]" />
            <h3 className="text-[14.5px] font-extrabold text-[#1A1818]">الباندويث وحجم البيانات</h3>
          </div>
          <StatRow label="حجم استجابة الكتالوج الواحدة" value={formatBytes(bandwidth.catalog.payloadBytes)} />
          <StatRow label="حجم الكاش المحلي (store-db.json)" value={formatBytes(footprint.storeDbBytes)} />
          <StatRow
            label="طلبات صور من Appwrite (Proxy)"
            value={`${bandwidth.media.appwriteHits} (${bandwidth.media.appwrite304} 304)`}
          />
          <StatRow
            label="طلبات صور محلية موفّرة"
            value={`${bandwidth.media.localHits} (${bandwidth.media.local304} 304)`}
          />
          <StatRow
            label="أخطاء Proxy الصور"
            value={bandwidth.media.proxyErrors}
            tone={bandwidth.media.proxyErrors > 0 ? 'err' : undefined}
          />
          <StatRow
            label="ملفات Manifest المحلية المؤكدة"
            value={`${footprint.verifiedManifestCount} (${formatBytes(footprint.verifiedManifestBytes)})`}
          />
          <StatRow
            label="المحتوى المخزن"
            value={`${footprint.productsCount} منتج · ${footprint.categoriesCount} قسم · ${footprint.ordersCount} طلب`}
          />
          <StatRow label="مخزن الصور (Bucket)" value={connection.mediaBucketId || '—'} />
        </div>
      </div>

      {/* Compact Visual Proportions */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className={CARD_CLS}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-[13.5px] font-extrabold text-[#1A1818]">نسبة توفير طلبات الكتالوج</h3>
            <span className="text-[12px] font-bold text-[#7A6C6A] tabular-nums">
              {totalCatalogReqs} طلب إجمالي
            </span>
          </div>
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-black/[0.06]">
            {totalCatalogReqs > 0 ? (
              <>
                <div
                  className="h-full bg-emerald-500 transition-all"
                  style={{ width: `${ratio304}%` }}
                  title={`304 Cache Hit: ${ratio304}%`}
                />
                <div
                  className="h-full bg-[#E04550] transition-all"
                  style={{ width: `${ratio200}%` }}
                  title={`200 Full Payload: ${ratio200}%`}
                />
              </>
            ) : null}
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-4 text-[12px] font-bold text-[#5B5150]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
              كاش 304 ({ratio304}%)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#E04550]" />
              تحميل كامل 200 ({ratio200}%)
            </span>
          </div>
        </div>

        <div className={CARD_CLS}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <ImageIcon size={15} className="text-[#E04550]" />
              <h3 className="text-[13.5px] font-extrabold text-[#1A1818]">مصدر صور المنتجات</h3>
            </div>
            <span className="text-[12px] font-bold text-[#7A6C6A] tabular-nums">{totalImages} صورة رئيسية</span>
          </div>
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-black/[0.06]">
            {totalImages > 0 && (
              <>
                <div
                  className="h-full bg-[#E04550] transition-all"
                  style={{ width: `${pctAppwriteImg}%` }}
                  title={`Appwrite Storage: ${footprint.images.appwrite}`}
                />
                <div
                  className="h-full bg-emerald-500 transition-all"
                  style={{ width: `${pctLocalImg}%` }}
                  title={`محلي: ${footprint.images.local}`}
                />
                <div
                  className="h-full bg-amber-500 transition-all"
                  style={{ width: `${pctProxyImg}%` }}
                  title={`Proxy: ${footprint.images.proxy}`}
                />
              </>
            )}
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-4 text-[12px] font-bold text-[#5B5150]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#E04550]" />
              Appwrite ({footprint.images.appwrite})
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
              محلي ({footprint.images.local})
            </span>
            {footprint.images.proxy > 0 && (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                Proxy ({footprint.images.proxy})
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Last Error Banner if present */}
      {(connection.versionSyncLastError || reads.lastErrorMessage) && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[12.5px] font-semibold text-amber-900">
          <p className="font-extrabold">آخر تنبيه مزامنة ({formatTime(reads.lastErrorAt)}):</p>
          <p className="mt-1 break-words text-[12px]" dir="ltr">
            {connection.versionSyncLastError || reads.lastErrorMessage}
          </p>
        </div>
      )}

      <p className="px-1 text-[11.5px] font-medium text-[#7A6C6A]">
        يتم حفظ عدادات الاستهلاك الشهري محليًا على السيرفر لدورة الفوترة الحالية بدون استهلاك قراءات إضافية من Appwrite. يمكنك ضبط يوم بداية الفوترة أو إدخال الرصيد المبدئي من لوحة Appwrite Cloud لتطابق الدوائر حسابك بدقة.
      </p>
    </section>
  );
}
