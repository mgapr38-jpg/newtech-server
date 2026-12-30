import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckSquare, Loader2, RotateCcw, Search, Square, Trash2 } from 'lucide-react';
import { ProductImage } from '../components/StoreUI';
import type { TrashedProduct } from '../types';

interface AdminTrashPanelProps {
  trashedProducts: TrashedProduct[];
  money: (n: number) => string;
  adminFetch: (url: string, init?: RequestInit) => Promise<Response>;
  onRestored: (trashed: TrashedProduct[], cacheVersion: number | undefined, message: string) => void;
  onPermanentDeleted: (trashed: TrashedProduct[], cacheVersion: number | undefined, message: string) => void;
  onError: (message: string) => void;
}

export default function AdminTrashPanel({
  trashedProducts,
  money,
  adminFetch,
  onRestored,
  onPermanentDeleted,
  onError,
}: AdminTrashPanelProps) {
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [confirmStep1Id, setConfirmStep1Id] = useState<string | null>(null);
  const [confirmStep2Id, setConfirmStep2Id] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return trashedProducts.filter((entry) => {
      if (!q) return true;
      return `${entry.product.name} ${entry.product.sku} ${entry.product.category}`
        .toLowerCase()
        .includes(q);
    });
  }, [trashedProducts, search]);

  const allFilteredSelected =
    filtered.length > 0 &&
    filtered.every((entry) => selectedIds.has(entry.product.id || entry.product.sku));

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map((e) => e.product.id || e.product.sku)));
    }
  };

  const handleRestore = async (ids: string[] | 'all') => {
    if (busy) return;
    setBusy(true);
    try {
      const body =
        ids === 'all'
          ? { action: 'restore-all-products' }
          : ids.length === 1
            ? { action: 'restore-product', id: ids[0] }
            : { action: 'restore-products', ids };

      const resp = await adminFetch('/api/admin/publish-catalog', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      const json = (await resp.json().catch(() => null)) as {
        ok?: boolean;
        trashedProducts?: TrashedProduct[];
        cacheVersion?: number;
        error?: string;
      } | null;

      if (!resp.ok || !json?.ok) {
        throw new Error(json?.error || `تعذّر استرجاع المنتج (${resp.status})`);
      }

      setSelectedIds(new Set());
      const msg =
        ids === 'all'
          ? 'تم استرجاع جميع المنتجات من سلة المحذوفات إلى المتجر وAppwrite بنجاح'
          : ids.length > 1
            ? `تم استرجاع ${ids.length} منتجات إلى المتجر وAppwrite بنجاح`
            : 'تم استرجاع المنتج إلى المتجر وAppwrite بنجاح';
      onRestored(Array.isArray(json.trashedProducts) ? json.trashedProducts : [], json.cacheVersion, msg);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'تعذّر استرجاع المنتج');
    } finally {
      setBusy(false);
    }
  };

  const handlePermanentDelete = async (id: string, name: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const resp = await adminFetch('/api/admin/publish-catalog', {
        method: 'POST',
        body: JSON.stringify({ action: 'permanent-delete-product', id }),
      });
      const json = (await resp.json().catch(() => null)) as {
        ok?: boolean;
        trashedProducts?: TrashedProduct[];
        cacheVersion?: number;
        mediaCleanup?: { deleted: number; skippedShared: number; failed: number };
        error?: string;
      } | null;

      if (!resp.ok || !json?.ok) {
        throw new Error(json?.error || `تعذّر الحذف النهائي (${resp.status})`);
      }

      setConfirmStep1Id(null);
      setConfirmStep2Id(null);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      const cleanedInfo =
        json.mediaCleanup && json.mediaCleanup.deleted > 0
          ? ` وحُذفت ${json.mediaCleanup.deleted} صورة غير مستخدمة`
          : '';
      onPermanentDeleted(
        Array.isArray(json.trashedProducts) ? json.trashedProducts : [],
        json.cacheVersion,
        `تم الحذف النهائي للمنتج «${name}» من Appwrite${cleanedInfo}`,
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'تعذّر الحذف النهائي للمنتج');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-black/[0.07] bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display flex items-center gap-2 text-[16px] font-extrabold text-[#1A1818]">
              <Trash2 size={18} className="text-[#E04550]" />
              <span>سلة محذوفات المنتجات ({trashedProducts.length})</span>
            </h2>
            <p className="mt-1 text-[12px] font-medium text-[#7A6C6A]">
              المنتجات المحذوفة هنا تختفي فورًا من المتجر وتُحفظ في السلة للاسترجاع في أي وقت، أو يمكنك حذفها نهائيًا من Appwrite.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedIds.size > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRestore(Array.from(selectedIds))}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-[12.5px] font-extrabold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50"
              >
                {busy ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />}
                <span>استرجاع المحدد ({selectedIds.size})</span>
              </button>
            )}
            {trashedProducts.length > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRestore('all')}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 text-[12.5px] font-extrabold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50"
              >
                <RotateCcw size={14} />
                <span>استرجاع الكل</span>
              </button>
            )}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search size={17} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[#9C8A88]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ابحث داخل سلة المحذوفات..."
              className="w-full rounded-xl border border-black/[0.12] bg-[#FAF3F2] py-2.5 pr-10 pl-3.5 text-[13.5px] font-medium text-[#1A1818] placeholder:text-[#9C8A88] transition focus:border-[#E04550] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#E04550]/15"
            />
          </div>
          {filtered.length > 0 && (
            <button
              type="button"
              onClick={toggleSelectAll}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-black/[0.1] bg-[#FAF3F2] px-3.5 text-[12.5px] font-bold text-[#1A1818] hover:bg-black/[0.05]"
            >
              {allFilteredSelected ? <CheckSquare size={15} className="text-[#E04550]" /> : <Square size={15} />}
              <span>{allFilteredSelected ? 'إلغاء تحديد الكل' : 'تحديد الكل'}</span>
            </button>
          )}
        </div>

        <div className="mt-4 space-y-2.5">
          {filtered.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-black/[0.1] bg-[#FAF3F2]/60 px-4 py-12 text-center">
              <Trash2 size={28} className="mx-auto text-[#C7B7B5]" />
              <p className="mt-2 text-[14px] font-bold text-[#5B5150]">
                {trashedProducts.length === 0
                  ? 'سلة المحذوفات فارغة حاليًا'
                  : 'لا توجد منتجات مطابقة للبحث داخل السلة'}
              </p>
            </div>
          ) : (
            filtered.map((entry) => {
              const p = entry.product;
              const pid = p.id || p.sku;
              const isSelected = selectedIds.has(pid);
              const isStep1 = confirmStep1Id === pid;
              const isStep2 = confirmStep2Id === pid;

              return (
                <div
                  key={pid}
                  className={`rounded-2xl border p-3.5 transition ${
                    isSelected
                      ? 'border-[#E04550]/45 bg-[#FFF5F5]'
                      : 'border-black/[0.08] bg-[#FAF3F2]/40'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelect(pid)}
                      aria-label={`تحديد ${p.name}`}
                      className="h-4 w-4 shrink-0 accent-[#E04550]"
                    />
                    <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-black/[0.06] bg-white">
                      <ProductImage src={p.image} alt={p.name} className="h-full w-full object-contain" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-display text-[14px] font-extrabold text-[#1A1818]">
                        {p.name}
                      </p>
                      <p className="mt-0.5 text-[12px] font-bold text-[#5B5150] tabular-nums">
                        {money(p.price)} · <span dir="ltr" className="font-medium text-[#7A6C6A]">{p.sku}</span>
                      </p>
                      <p className="mt-0.5 text-[11px] font-medium text-[#7A6C6A]">
                        تاريخ النقل للسلة: {new Date(entry.deletedAt).toLocaleString('ar-EG')}
                        {entry.deletedBy ? ` · بواسطة ${entry.deletedBy}` : ''}
                      </p>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRestore([pid])}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 text-[12px] font-extrabold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50"
                      >
                        <RotateCcw size={13} />
                        <span>استرجاع</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setConfirmStep2Id(null);
                          setConfirmStep1Id(isStep1 ? null : pid);
                        }}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 text-[12px] font-extrabold text-red-700 transition hover:bg-red-100 disabled:opacity-50"
                      >
                        <Trash2 size={13} />
                        <span>حذف نهائي</span>
                      </button>
                    </div>
                  </div>

                  {isStep1 && !isStep2 && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12.5px]">
                      <span className="flex items-center gap-1.5 font-bold text-amber-900">
                        <AlertTriangle size={15} className="shrink-0 text-amber-600" />
                        <span>هل تريد حذف «{p.name}» نهائيًا من قاعدة البيانات؟</span>
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmStep2Id(pid)}
                          className="rounded-lg bg-amber-600 px-3 py-1.5 text-[12px] font-extrabold text-white hover:bg-amber-700"
                        >
                          نعم، متابعة
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmStep1Id(null)}
                          className="rounded-lg border border-black/[0.1] bg-white px-3 py-1.5 text-[12px] font-bold text-[#5B5150]"
                        >
                          إلغاء
                        </button>
                      </div>
                    </div>
                  )}

                  {isStep2 && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-300 bg-red-50 px-3.5 py-2.5 text-[12.5px]">
                      <span className="font-extrabold text-red-800">
                        تأكيد أخير: سيُحذف المنتج نهائيًا من Appwrite والصور غير المستخدمة في أي منتج آخر ولا يمكن التراجع.
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handlePermanentDelete(pid, p.name)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-1.5 text-[12px] font-extrabold text-white hover:bg-red-700 disabled:opacity-50"
                        >
                          {busy ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                          <span>تأكيد الحذف النهائي</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setConfirmStep1Id(null);
                            setConfirmStep2Id(null);
                          }}
                          className="rounded-lg border border-black/[0.1] bg-white px-3 py-1.5 text-[12px] font-bold text-[#5B5150]"
                        >
                          تراجع
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </section>
  );
}
