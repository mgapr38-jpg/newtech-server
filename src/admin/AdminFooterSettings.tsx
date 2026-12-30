import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Clock,
  Eye,
  EyeOff,
  Link2,
  Loader2,
  MapPin,
  PanelBottom,
  Phone,
  Plus,
  RotateCcw,
  Save,
  Share2,
  Store,
  Trash2,
} from 'lucide-react';
import {
  DEFAULT_FOOTER_IMPORTANT_LINKS,
  FOOTER_SECTION_LABELS,
  FOOTER_SOCIAL_PLATFORM_LABELS,
  resolveFooterConfig,
  type FooterConfig,
  type FooterDayHours,
  type FooterImportantLink,
  type FooterSectionKey,
  type FooterSocialLink,
  type FooterSocialPlatform,
} from '../../shared/footerConfig';
import type { StoreSettings } from '../types';

const INPUT_CLS =
  'w-full rounded-xl border border-black/[0.12] bg-white px-3.5 py-2 text-[13.5px] font-medium text-[#1A1818] placeholder:text-[#9C8A88] transition focus:border-[#E04550] focus:outline-none focus:ring-2 focus:ring-[#E04550]/15';

const LABEL_CLS = 'mb-1 block text-[12px] font-bold text-[#5B5150]';

const CARD_CLS = 'rounded-2xl border border-black/[0.07] bg-white p-4 shadow-sm sm:p-5';

const SOCIAL_PLATFORMS = Object.keys(FOOTER_SOCIAL_PLATFORM_LABELS) as FooterSocialPlatform[];

interface AdminFooterSettingsProps {
  settings: StoreSettings;
  adminFetch: (url: string, init?: RequestInit) => Promise<Response>;
  onSettingsSaved: (
    nextSettings: StoreSettings,
    cacheVersion: number | undefined,
    message: string,
  ) => void;
  onError: (message: string) => void;
}

function TogglePill({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      role="switch"
      aria-checked={checked}
      className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-[12px] font-bold transition ${
        checked
          ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100'
          : 'bg-black/[0.05] text-[#6B5E5C] ring-1 ring-black/[0.08] hover:bg-black/[0.08]'
      }`}
    >
      {checked ? <Eye size={14} /> : <EyeOff size={14} />}
      <span>{label}</span>
    </button>
  );
}

export default function AdminFooterSettings({
  settings,
  adminFetch,
  onSettingsSaved,
  onError,
}: AdminFooterSettingsProps) {
  const [draft, setDraft] = useState<FooterConfig>(() =>
    resolveFooterConfig(settings.footerConfig, settings),
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(resolveFooterConfig(settings.footerConfig, settings));
  }, [settings]);

  const update = <K extends keyof FooterConfig>(key: K, value: FooterConfig[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const toggleSectionVisible = (key: FooterSectionKey) => {
    setDraft((prev) => ({
      ...prev,
      visibleSections: {
        ...prev.visibleSections,
        [key]: !prev.visibleSections[key],
      },
    }));
  };

  const moveSection = (idx: number, dir: -1 | 1) => {
    setDraft((prev) => {
      const next = [...prev.sectionOrder];
      const target = idx + dir;
      if (target < 0 || target >= next.length) return prev;
      [next[idx], next[target]] = [next[target], next[idx]];
      return { ...prev, sectionOrder: next };
    });
  };

  const updateSocial = (id: string, patch: Partial<FooterSocialLink>) => {
    setDraft((prev) => ({
      ...prev,
      socialLinks: prev.socialLinks.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    }));
  };

  const addSocial = () => {
    const id = `social-${Date.now().toString(36)}`;
    setDraft((prev) => ({
      ...prev,
      socialLinks: [
        ...prev.socialLinks,
        {
          id,
          platform: 'instagram',
          label: FOOTER_SOCIAL_PLATFORM_LABELS.instagram,
          url: '',
          enabled: true,
        },
      ],
    }));
  };

  const removeSocial = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      socialLinks: prev.socialLinks.filter((item) => item.id !== id),
    }));
  };

  const updateDay = (day: FooterDayHours['day'], patch: Partial<FooterDayHours>) => {
    setDraft((prev) => ({
      ...prev,
      hours: prev.hours.map((h) => (h.day === day ? { ...h, ...patch } : h)),
    }));
  };

  const updateLink = (id: string, patch: Partial<FooterImportantLink>) => {
    setDraft((prev) => ({
      ...prev,
      importantLinks: prev.importantLinks.map((item) =>
        item.id === id ? { ...item, ...patch } : item,
      ),
    }));
  };

  const addLink = () => {
    setDraft((prev) => ({
      ...prev,
      importantLinks: [
        ...prev.importantLinks,
        {
          id: `link-${Date.now().toString(36)}`,
          label: 'رابط جديد',
          to: '/privacy#custom',
          enabled: true,
          content: '',
        },
      ],
    }));
  };

  const removeLink = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      importantLinks: prev.importantLinks.filter((item) => item.id !== id),
    }));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await adminFetch('/api/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ footerConfig: draft }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        settings?: StoreSettings;
        cacheVersion?: number;
        error?: string;
        persistedToAppwrite?: boolean;
        syncWarning?: string;
      };
      if (!res.ok) {
        onError(data.error || `تعذر حفظ إعدادات التذييل (رمز ${res.status})`);
        return;
      }
      if (!data.settings) {
        onError('لم يُرجع الخادم الإعدادات المحدّثة. يرجى التحقق من حالة الحفظ.');
        return;
      }
      const msg = data.syncWarning
        ? `تم حفظ إعدادات التذييل في Appwrite مع تنبيه مزامنة: ${data.syncWarning}`
        : 'تم حفظ إعدادات التذييل وتحديث المتجر بنجاح';
      onSettingsSaved(data.settings, data.cacheVersion, msg);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'تعذر الاتصال بالخادم لحفظ إعدادات التذييل');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="space-y-4">
      {/* Header & Save Bar */}
      <div className={`${CARD_CLS} flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between`}>
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#E04550]/10 text-[#E04550]">
            <PanelBottom size={20} />
          </span>
          <div>
            <h2 className="font-display text-[17px] font-extrabold text-[#1A1818]">
              إعدادات تذييل المتجر (Footer)
            </h2>
            <p className="text-[12.5px] font-medium text-[#7A6C6A]">
              تحكم كامل في ظهور التذييل في الصفحة الرئيسية وترتيب الأقسام وبيانات التواصل وساعات العمل.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <TogglePill
            checked={draft.enabled}
            onChange={(next) => update('enabled', next)}
            label={draft.enabled ? 'التذييل مفعّل' : 'التذييل مخفي'}
          />
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#E04550] px-4 text-[13px] font-extrabold text-white shadow-md shadow-[#E04550]/25 transition hover:bg-[#C93A45] disabled:opacity-60"
          >
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            <span>{saving ? 'جارٍ الحفظ...' : 'حفظ إعدادات التذييل'}</span>
          </button>
        </div>
      </div>

      {/* Section Order & Visibility */}
      <div className={CARD_CLS}>
        <h3 className="font-display text-[15px] font-extrabold text-[#1A1818]">
          ترتيب وإظهار الأقسام
        </h3>
        <p className="mt-0.5 text-[12px] font-medium text-[#7A6C6A]">
          يمكنك إظهار أو إخفاء كل قسم وتغيير ترتيبه داخل التذييل.
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {draft.sectionOrder.map((key, idx) => (
            <div
              key={key}
              className="flex items-center justify-between gap-2 rounded-xl border border-black/[0.08] bg-[#FAF3F2]/60 px-3 py-2"
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-white text-[11.5px] font-extrabold text-[#7A6C6A] ring-1 ring-black/[0.06] tabular-nums">
                  {idx + 1}
                </span>
                <span className="truncate text-[13px] font-bold text-[#1A1818]">
                  {FOOTER_SECTION_LABELS[key]}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => moveSection(idx, -1)}
                  disabled={idx === 0}
                  title="تحريك للأعلى"
                  className="grid h-7 w-7 place-items-center rounded-lg border border-black/[0.08] bg-white text-[#5B5150] hover:bg-black/[0.04] disabled:opacity-35"
                >
                  <ArrowUp size={13} />
                </button>
                <button
                  type="button"
                  onClick={() => moveSection(idx, 1)}
                  disabled={idx === draft.sectionOrder.length - 1}
                  title="تحريك للأسفل"
                  className="grid h-7 w-7 place-items-center rounded-lg border border-black/[0.08] bg-white text-[#5B5150] hover:bg-black/[0.04] disabled:opacity-35"
                >
                  <ArrowDown size={13} />
                </button>
                <button
                  type="button"
                  onClick={() => toggleSectionVisible(key)}
                  title={draft.visibleSections[key] ? 'إخفاء القسم' : 'إظهار القسم'}
                  className={`grid h-7 w-7 place-items-center rounded-lg border transition ${
                    draft.visibleSections[key]
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      : 'border-black/[0.08] bg-white text-[#9C8A88]'
                  }`}
                >
                  {draft.visibleSections[key] ? <Eye size={13} /> : <EyeOff size={13} />}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* About & Contact */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className={CARD_CLS}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="font-display flex items-center gap-2 text-[15px] font-extrabold text-[#1A1818]">
              <Store size={17} className="text-[#E04550]" />
              <span>عن المتجر</span>
            </h3>
            <TogglePill
              checked={draft.visibleSections.about}
              onChange={() => toggleSectionVisible('about')}
              label={draft.visibleSections.about ? 'ظاهر' : 'مخفي'}
            />
          </div>
          <div className="space-y-3">
            <div>
              <label className={LABEL_CLS}>عنوان القسم</label>
              <input
                value={draft.aboutTitle}
                onChange={(e) => update('aboutTitle', e.target.value)}
                className={INPUT_CLS}
                placeholder="عن المتجر"
              />
            </div>
            <div>
              <label className={LABEL_CLS}>النبذة التعريفية</label>
              <textarea
                rows={4}
                value={draft.aboutText}
                onChange={(e) => update('aboutText', e.target.value)}
                className={INPUT_CLS}
                placeholder="اكتب نبذة مختصرة عن متجر New Tech ومنتجاته..."
              />
            </div>
          </div>
        </div>

        <div className={CARD_CLS}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="font-display flex items-center gap-2 text-[15px] font-extrabold text-[#1A1818]">
              <Phone size={17} className="text-[#E04550]" />
              <span>تواصل معنا</span>
            </h3>
            <TogglePill
              checked={draft.visibleSections.contact}
              onChange={() => toggleSectionVisible('contact')}
              label={draft.visibleSections.contact ? 'ظاهر' : 'مخفي'}
            />
          </div>
          <div className="space-y-3">
            <div>
              <label className={LABEL_CLS}>عنوان القسم</label>
              <input
                value={draft.showContactTitle}
                onChange={(e) => update('showContactTitle', e.target.value)}
                className={INPUT_CLS}
                placeholder="تواصل معنا"
              />
            </div>
            <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
              <div>
                <label className={LABEL_CLS}>رقم الهاتف (للاتصال المباشر)</label>
                <input
                  dir="ltr"
                  value={draft.phone}
                  onChange={(e) => update('phone', e.target.value)}
                  className={INPUT_CLS}
                  placeholder="01XXXXXXXXX"
                />
              </div>
              <TogglePill
                checked={draft.showPhone}
                onChange={(next) => update('showPhone', next)}
                label={draft.showPhone ? 'إظهار الهاتف' : 'إخفاء الهاتف'}
              />
            </div>
            <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
              <div>
                <label className={LABEL_CLS}>رقم واتساب</label>
                <input
                  dir="ltr"
                  value={draft.whatsapp}
                  onChange={(e) => update('whatsapp', e.target.value)}
                  className={INPUT_CLS}
                  placeholder="201XXXXXXXXX"
                />
              </div>
              <TogglePill
                checked={draft.showWhatsapp}
                onChange={(next) => update('showWhatsapp', next)}
                label={draft.showWhatsapp ? 'إظهار واتساب' : 'إخفاء واتساب'}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>رسالة واتساب التلقائية</label>
              <input
                value={draft.whatsappMessage}
                onChange={(e) => update('whatsappMessage', e.target.value)}
                className={INPUT_CLS}
                placeholder="مرحبًا، أرغب في الاستفسار عن..."
              />
            </div>
          </div>
        </div>
      </div>

      {/* Address & Social */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className={CARD_CLS}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="font-display flex items-center gap-2 text-[15px] font-extrabold text-[#1A1818]">
              <MapPin size={17} className="text-[#E04550]" />
              <span>العنوان والخرائط</span>
            </h3>
            <TogglePill
              checked={draft.visibleSections.address}
              onChange={() => toggleSectionVisible('address')}
              label={draft.visibleSections.address ? 'ظاهر' : 'مخفي'}
            />
          </div>
          <div className="space-y-3">
            <div>
              <label className={LABEL_CLS}>عنوان القسم</label>
              <input
                value={draft.addressTitle}
                onChange={(e) => update('addressTitle', e.target.value)}
                className={INPUT_CLS}
                placeholder="العنوان"
              />
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="text-[12px] font-bold text-[#5B5150]">العنوان بالتفصيل</label>
                <TogglePill
                  checked={draft.showAddress}
                  onChange={(next) => update('showAddress', next)}
                  label={draft.showAddress ? 'إظهار العنوان' : 'مخفي'}
                />
              </div>
              <textarea
                rows={2}
                value={draft.address}
                onChange={(e) => update('address', e.target.value)}
                className={INPUT_CLS}
                placeholder="مثال: القاهرة – وسط البلد – شارع ..."
              />
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="text-[12px] font-bold text-[#5B5150]">رابط Google Maps</label>
                <TogglePill
                  checked={draft.showMapsLink}
                  onChange={(next) => update('showMapsLink', next)}
                  label={draft.showMapsLink ? 'إظهار الخريطة' : 'مخفي'}
                />
              </div>
              <input
                dir="ltr"
                value={draft.mapsUrl}
                onChange={(e) => update('mapsUrl', e.target.value)}
                className={INPUT_CLS}
                placeholder="https://maps.google.com/..."
              />
            </div>
          </div>
        </div>

        <div className={CARD_CLS}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display flex items-center gap-2 text-[15px] font-extrabold text-[#1A1818]">
              <Share2 size={17} className="text-[#E04550]" />
              <span>تابعنا (روابط التواصل)</span>
            </h3>
            <div className="flex items-center gap-2">
              <TogglePill
                checked={draft.visibleSections.social}
                onChange={() => toggleSectionVisible('social')}
                label={draft.visibleSections.social ? 'ظاهر' : 'مخفي'}
              />
              <button
                type="button"
                onClick={addSocial}
                className="inline-flex h-8 items-center gap-1 rounded-xl bg-[#E04550]/10 px-2.5 text-[12px] font-bold text-[#E04550] hover:bg-[#E04550] hover:text-white"
              >
                <Plus size={14} />
                <span>إضافة</span>
              </button>
            </div>
          </div>
          <div className="mb-3">
            <label className={LABEL_CLS}>عنوان القسم</label>
            <input
              value={draft.socialTitle}
              onChange={(e) => update('socialTitle', e.target.value)}
              className={INPUT_CLS}
              placeholder="تابعنا"
            />
          </div>
          <div className="space-y-2.5">
            {draft.socialLinks.map((item) => (
              <div
                key={item.id}
                className="grid gap-2 rounded-xl border border-black/[0.08] bg-[#FAF3F2]/50 p-2.5 sm:grid-cols-[120px_1fr_auto]"
              >
                <select
                  value={item.platform}
                  onChange={(e) => {
                    const p = e.target.value as FooterSocialPlatform;
                    updateSocial(item.id, {
                      platform: p,
                      label: FOOTER_SOCIAL_PLATFORM_LABELS[p],
                    });
                  }}
                  className="rounded-xl border border-black/[0.12] bg-white px-2.5 py-2 text-[12.5px] font-bold text-[#1A1818]"
                >
                  {SOCIAL_PLATFORMS.map((p) => (
                    <option key={p} value={p}>
                      {FOOTER_SOCIAL_PLATFORM_LABELS[p]}
                    </option>
                  ))}
                </select>
                <input
                  dir="ltr"
                  value={item.url}
                  onChange={(e) => updateSocial(item.id, { url: e.target.value })}
                  className="rounded-xl border border-black/[0.12] bg-white px-3 py-2 text-[12.5px] font-medium text-[#1A1818] placeholder:text-[#9C8A88]"
                  placeholder="https://..."
                />
                <div className="flex items-center justify-end gap-1">
                  <button
                    type="button"
                    onClick={() => updateSocial(item.id, { enabled: !item.enabled })}
                    title={item.enabled ? 'إخفاء الرابط' : 'تفعيل الرابط'}
                    className={`grid h-9 w-9 place-items-center rounded-xl border ${
                      item.enabled
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : 'border-black/[0.08] bg-white text-[#9C8A88]'
                    }`}
                  >
                    {item.enabled ? <Eye size={14} /> : <EyeOff size={14} />}
                  </button>
                  <button
                    type="button"
                    onClick={() => removeSocial(item.id)}
                    title="حذف الرابط"
                    className="grid h-9 w-9 place-items-center rounded-xl border border-red-200 bg-red-50 text-red-600 hover:bg-red-100"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Working Hours */}
      <div className={CARD_CLS}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display flex items-center gap-2 text-[15px] font-extrabold text-[#1A1818]">
            <Clock size={17} className="text-[#E04550]" />
            <span>ساعات العمل (السبت – الجمعة)</span>
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <TogglePill
              checked={draft.showLiveStatus}
              onChange={(next) => update('showLiveStatus', next)}
              label={draft.showLiveStatus ? 'مؤشر مفتوح/مغلق مفعّل' : 'بدون مؤشر مباشر'}
            />
            <TogglePill
              checked={draft.visibleSections.hours}
              onChange={() => toggleSectionVisible('hours')}
              label={draft.visibleSections.hours ? 'ظاهر' : 'مخفي'}
            />
          </div>
        </div>

        <div className="mb-3 grid gap-3 sm:grid-cols-2">
          <div>
            <label className={LABEL_CLS}>عنوان القسم</label>
            <input
              value={draft.hoursTitle}
              onChange={(e) => update('hoursTitle', e.target.value)}
              className={INPUT_CLS}
              placeholder="ساعات العمل"
            />
          </div>
          <div>
            <label className={LABEL_CLS}>المنطقة الزمنية</label>
            <input
              dir="ltr"
              value={draft.timezone}
              onChange={(e) => update('timezone', e.target.value)}
              className={INPUT_CLS}
              placeholder="Africa/Cairo"
            />
          </div>
        </div>

        <div className="grid gap-2 md:grid-cols-2">
          {draft.hours.map((d) => (
            <div
              key={d.day}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-black/[0.08] bg-[#FAF3F2]/50 px-3 py-2"
            >
              <span className="w-16 text-[13px] font-extrabold text-[#1A1818]">{d.label}</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {!d.closed && (
                  <>
                    <input
                      type="time"
                      dir="ltr"
                      value={d.open}
                      onChange={(e) => updateDay(d.day, { open: e.target.value })}
                      className="rounded-lg border border-black/[0.12] bg-white px-2 py-1 text-[12.5px] font-bold text-[#1A1818]"
                    />
                    <span className="text-[11.5px] font-bold text-[#7A6C6A]">إلى</span>
                    <input
                      type="time"
                      dir="ltr"
                      value={d.close}
                      onChange={(e) => updateDay(d.day, { close: e.target.value })}
                      className="rounded-lg border border-black/[0.12] bg-white px-2 py-1 text-[12.5px] font-bold text-[#1A1818]"
                    />
                  </>
                )}
                <button
                  type="button"
                  onClick={() => updateDay(d.day, { closed: !d.closed })}
                  className={`rounded-lg px-2.5 py-1 text-[11.5px] font-bold transition ${
                    d.closed
                      ? 'bg-rose-100 text-rose-700 ring-1 ring-rose-200'
                      : 'bg-white text-[#5B5150] ring-1 ring-black/[0.08]'
                  }`}
                >
                  {d.closed ? 'إجازة' : 'مفتوح'}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Important Links & Copyright */}
      <div className="space-y-4">
        <div className={CARD_CLS}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display flex items-center gap-2 text-[15px] font-extrabold text-[#1A1818]">
                <Link2 size={17} className="text-[#E04550]" />
                <span>روابط مهمة ومحتواها</span>
              </h3>
              <p className="mt-0.5 text-[12px] font-medium text-[#7A6C6A]">
                عدّل اسم الرابط ومساره والنص المعروض بداخله (سياسة الخصوصية، الشحن والتوصيل، الاستبدال والاسترجاع، الشروط والأحكام).
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <TogglePill
                checked={draft.visibleSections.links}
                onChange={() => toggleSectionVisible('links')}
                label={draft.visibleSections.links ? 'ظاهر' : 'مخفي'}
              />
              <button
                type="button"
                onClick={() =>
                  update(
                    'importantLinks',
                    DEFAULT_FOOTER_IMPORTANT_LINKS.map((l) => ({ ...l })),
                  )
                }
                title="استعادة الروابط الأساسية"
                className="grid h-8 w-8 place-items-center rounded-xl border border-black/[0.08] bg-white text-[#5B5150] hover:bg-black/[0.04]"
              >
                <RotateCcw size={13} />
              </button>
              <button
                type="button"
                onClick={addLink}
                className="inline-flex h-8 items-center gap-1 rounded-xl bg-[#E04550]/10 px-2.5 text-[12px] font-bold text-[#E04550] hover:bg-[#E04550] hover:text-white"
              >
                <Plus size={14} />
                <span>إضافة</span>
              </button>
            </div>
          </div>

          <div className="mb-4 max-w-md">
            <label className={LABEL_CLS}>عنوان القسم</label>
            <input
              value={draft.linksTitle}
              onChange={(e) => update('linksTitle', e.target.value)}
              className={INPUT_CLS}
              placeholder="روابط مهمة"
            />
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {draft.importantLinks.map((item) => (
              <div
                key={item.id}
                className="space-y-2.5 rounded-2xl border border-black/[0.08] bg-[#FAF3F2]/55 p-3.5"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={item.label}
                    onChange={(e) => updateLink(item.id, { label: e.target.value })}
                    className="min-w-[140px] flex-1 rounded-xl border border-black/[0.12] bg-white px-3 py-1.5 text-[13px] font-extrabold text-[#1A1818]"
                    placeholder="اسم الرابط"
                  />
                  <input
                    dir="ltr"
                    value={item.to}
                    onChange={(e) => updateLink(item.id, { to: e.target.value })}
                    className="w-40 rounded-xl border border-black/[0.12] bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#5B5150]"
                    placeholder="/privacy#shipping"
                  />
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => updateLink(item.id, { enabled: !item.enabled })}
                      title={item.enabled ? 'إخفاء الرابط' : 'إظهار الرابط'}
                      className={`grid h-8 w-8 place-items-center rounded-xl border ${
                        item.enabled
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          : 'border-black/[0.08] bg-white text-[#9C8A88]'
                      }`}
                    >
                      {item.enabled ? <Eye size={13} /> : <EyeOff size={13} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeLink(item.id)}
                      title="حذف الرابط"
                      className="grid h-8 w-8 place-items-center rounded-xl border border-red-200 bg-red-50 text-red-600"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">
                    النص المعروض داخل الصفحة (استخدم {'{storeName}'} لاسم المتجر اختياريًا)
                  </label>
                  <textarea
                    rows={4}
                    value={item.content ?? ''}
                    onChange={(e) => updateLink(item.id, { content: e.target.value })}
                    className="w-full rounded-xl border border-black/[0.12] bg-white px-3 py-2 text-[12.5px] font-medium leading-relaxed text-[#1A1818] placeholder:text-[#9C8A88] transition focus:border-[#E04550] focus:outline-none focus:ring-2 focus:ring-[#E04550]/15"
                    placeholder="اكتب محتوى هذه السياسة أو الفقرة هنا..."
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className={CARD_CLS}>
          <h3 className="font-display mb-3 text-[15px] font-extrabold text-[#1A1818]">
            حقوق النشر والملاحظة السفلية
          </h3>
          <div className="space-y-3">
            <div>
              <label className={LABEL_CLS}>
                نص حقوق النشر (استخدم {'{year}'} للسنة التلقائية و {'{storeName}'} لاسم المتجر)
              </label>
              <input
                value={draft.copyrightText}
                onChange={(e) => update('copyrightText', e.target.value)}
                className={INPUT_CLS}
                placeholder="© {year} {storeName} — جميع الحقوق محفوظة"
              />
            </div>
            <div>
              <label className={LABEL_CLS}>ملاحظة سفلية إضافية (اختياري)</label>
              <input
                value={draft.bottomNote}
                onChange={(e) => update('bottomNote', e.target.value)}
                className={INPUT_CLS}
                placeholder="مثال: جميع المنتجات أصلية وبضمان رسمي"
              />
            </div>
          </div>

          <div className="mt-5 flex justify-end">
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving}
              className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#E04550] px-5 text-[13.5px] font-extrabold text-white shadow-md shadow-[#E04550]/25 transition hover:bg-[#C93A45] disabled:opacity-60"
            >
              {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
              <span>{saving ? 'جارٍ الحفظ...' : 'حفظ إعدادات التذييل'}</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
