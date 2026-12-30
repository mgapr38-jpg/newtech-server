import React, { useEffect, useMemo } from 'react';
import { ArrowRight, Lock, Mail, Phone, ShieldCheck } from 'lucide-react';
import { Link } from '../context/RouterContext';
import { useStore } from '../context/StoreContext';
import { DEFAULT_FOOTER_LINK_CONTENTS, resolveFooterConfig } from '../../shared/footerConfig';
import { useSeo } from '../utils/seo';

export default function PrivacyPage() {
  const { settings } = useStore();
  const supportPhone = settings.supportPhones?.[0]?.number || settings.phone;
  const storeName = settings.storeName || 'New Tech';

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const scrollToHash = () => {
      const id = window.location.hash.replace(/^#/, '');
      if (!id) return;
      const el = document.getElementById(id);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    };
    const timer = window.setTimeout(scrollToHash, 80);
    window.addEventListener('hashchange', scrollToHash);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('hashchange', scrollToHash);
    };
  }, []);

  useSeo({
    title: `سياسة الخصوصية والشروط | ${storeName} - نيو تيك`,
    description: `اطلع على سياسة الخصوصية وشروط الاستخدام والشحن والاستبدال والضمان في متجر ${storeName} (نيو تيك) لتجهيزات الصوت.`,
    canonicalPath: '/privacy',
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: `سياسة الخصوصية والشروط — ${storeName}`,
      inLanguage: 'ar',
    },
  });

  const footerConfig = useMemo(
    () => resolveFooterConfig(settings.footerConfig, settings),
    [settings],
  );

  const policySections = useMemo(() => {
    const coreDefs: Array<{
      id: 'privacy' | 'shipping' | 'returns' | 'terms';
      defaultTitle: string;
    }> = [
      { id: 'privacy', defaultTitle: 'سياسة الخصوصية' },
      { id: 'shipping', defaultTitle: 'سياسة الشحن والتوصيل' },
      { id: 'returns', defaultTitle: 'سياسة الاستبدال والاسترجاع' },
      { id: 'terms', defaultTitle: 'الشروط والأحكام' },
    ];

    const usedIds = new Set<string>();
    const sections: Array<{ id: string; title: string; text: string }> = coreDefs.map((def) => {
      const matched = footerConfig.importantLinks.find(
        (l) => l.id === def.id || l.to.endsWith(`#${def.id}`),
      );
      usedIds.add(def.id);
      if (matched) usedIds.add(matched.id);
      const rawText = (matched?.content || '').trim() || DEFAULT_FOOTER_LINK_CONTENTS[def.id];
      return {
        id: def.id,
        title: (matched?.label || '').trim() || def.defaultTitle,
        text: rawText.replace(/\{storeName\}/g, storeName).replace(/\{store\}/g, storeName),
      };
    });

    for (const item of footerConfig.importantLinks) {
      if (!item.enabled || usedIds.has(item.id)) continue;
      const hashMatch = /^\/(?:privacy|terms)#([a-zA-Z0-9_-]+)$/.exec(item.to.trim());
      const content = (item.content || '').trim();
      if (!hashMatch && !content) continue;
      const secId = hashMatch ? hashMatch[1] : item.id;
      if (usedIds.has(secId) || !content) continue;
      usedIds.add(secId);
      sections.push({
        id: secId,
        title: item.label.trim() || 'معلومة',
        text: content.replace(/\{storeName\}/g, storeName).replace(/\{store\}/g, storeName),
      });
    }

    return sections;
  }, [footerConfig.importantLinks, storeName]);

  return (
    <div className="warm-wash min-h-[calc(100dvh-4rem)]">
      <div className="mx-auto w-full max-w-4xl px-4 py-6 md:px-8 md:py-10">
        <div className="rounded-3xl border border-black/[0.06] bg-white p-6 md:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/[0.06] pb-5">
            <div className="flex items-center gap-3">
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary">
                <ShieldCheck size={24} />
              </span>
              <div>
                <h1 className="font-display text-xl font-extrabold text-[#1a1818] md:text-2xl">
                  سياسة الخصوصية والشروط — {settings.storeName}
                </h1>
                <p className="mt-0.5 text-[12px] font-medium text-[#9C8A88]">
                  آخر تحديث: {new Date().getFullYear()} · متوافق مع متطلبات النشر والتطبيقات
                </p>
              </div>
            </div>

            <Link
              to="/"
              className="inline-flex h-10 items-center gap-1.5 rounded-2xl border border-black/10 px-4 text-[12.5px] font-bold text-[#5B5150] hover:bg-black/[0.03]"
            >
              <ArrowRight size={15} />
              <span>العودة للمتجر</span>
            </Link>
          </div>

          <div className="mt-6 space-y-6 text-[13.5px] font-medium leading-relaxed text-[#5B5150]">
            {policySections.map((sec, idx) => (
              <section key={sec.id} id={sec.id} className="scroll-mt-24">
                <h2 className="font-display text-base font-extrabold text-[#1a1818]">
                  {idx + 1}. {sec.title}
                </h2>
                <p className="mt-2 whitespace-pre-line">{sec.text}</p>
                {sec.id === 'returns' && (
                  <p className="mt-2 text-[12.5px]">
                    روابط سريعة:{' '}
                    <Link to="/orders" className="font-bold text-primary hover:underline">
                      طلباتي
                    </Link>
                    {' · '}
                    <Link to="/account" className="font-bold text-primary hover:underline">
                      حسابي
                    </Link>
                  </p>
                )}
              </section>
            ))}

            <section className="rounded-2xl border border-black/[0.06] bg-[#FBF6F5] p-4">
              <h2 className="font-display flex items-center gap-2 text-sm font-extrabold text-[#1a1818]">
                <Lock size={15} className="text-primary" />
                <span>التواصل بخصوص الخصوصية أو الدعم</span>
              </h2>
              <div className="mt-2.5 flex flex-wrap items-center gap-4 text-[12.5px] font-bold text-[#5B5150]">
                {supportPhone && (
                  <span className="inline-flex items-center gap-1.5">
                    <Phone size={14} className="text-primary" />
                    <span dir="ltr">{supportPhone}</span>
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5">
                  <Mail size={14} className="text-primary" />
                  <span>خدمة العملاء متاحة يوميًا عبر الواتساب والهاتف</span>
                </span>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
