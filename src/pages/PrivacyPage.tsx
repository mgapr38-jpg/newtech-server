import React from 'react';
import { ArrowRight, Lock, Mail, Phone, ShieldCheck } from 'lucide-react';
import { Link } from '../context/RouterContext';
import { useStore } from '../context/StoreContext';
import { useSeo } from '../utils/seo';

export default function PrivacyPage() {
  const { settings } = useStore();
  const supportPhone = settings.supportPhones?.[0]?.number || settings.phone;
  const storeName = settings.storeName || 'New Tech';

  useSeo({
    title: `سياسة الخصوصية والشروط | ${storeName} - نيو تيك`,
    description: `اطلع على سياسة الخصوصية وشروط الاستخدام والضمان وإلغاء الطلبات في متجر ${storeName} (نيو تيك) لتجهيزات الصوت.`,
    canonicalPath: '/privacy',
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: `سياسة الخصوصية والشروط — ${storeName}`,
      inLanguage: 'ar',
    },
  });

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
            <section>
              <h2 className="font-display text-base font-extrabold text-[#1a1818]">
                1. البيانات التي نجمعها
              </h2>
              <p className="mt-1.5">
                عند إتمام طلب أو إنشاء حساب عميل في متجر {settings.storeName}، نجمع فقط البيانات
                اللازمة لتجهيز الطلب وتوصيله ومتابعة حالته، وتشمل: الاسم الكامل، رقم الهاتف،
                المدينة وعنوان التوصيل.
              </p>
            </section>

            <section>
              <h2 className="font-display text-base font-extrabold text-[#1a1818]">
                2. كيفية استخدام البيانات وحمايتها
              </h2>
              <ul className="mt-2 list-disc space-y-1.5 pr-5">
                <li>تأكيد الطلبات وتحديث حالة الشحن والتوصيل وخدمة ما بعد البيع.</li>
                <li>حفظ سلة التسوق وقائمة المفضلة وتسهيل تتبع الطلبات عبر معرف الطلب.</li>
                <li>تخزين البيانات عبر قنوات مشفرة وآمنة دون بيع أو مشاركة بيانات العملاء مع أي أطراف تسويقية خارجية.</li>
              </ul>
            </section>

            <section>
              <h2 className="font-display text-base font-extrabold text-[#1a1818]">
                3. إلغاء الطلبات وحذف البيانات
              </h2>
              <p className="mt-1.5">
                يمكن للعميل إلغاء أي طلب جديد أو قيد التحضير أو حذف سجل الطلب مباشرة من صفحة{' '}
                <Link to="/orders" className="font-bold text-primary hover:underline">
                  طلباتي
                </Link>{' '}
                أو صفحة{' '}
                <Link to="/account" className="font-bold text-primary hover:underline">
                  حسابي
                </Link>
                ، كما يمكنك طلب مسح بياناتك المحفوظة في أي وقت.
              </p>
            </section>

            <section>
              <h2 className="font-display text-base font-extrabold text-[#1a1818]">
                4. شروط الاستخدام والضمان
              </h2>
              <p className="mt-1.5">
                جميع الأسعار المعروضة بالمتجر تشمل تفاصيل المنتج ومواصفاته المعلنة، وتخضع منتجات{' '}
                {settings.storeName} لسياسة الضمان والاستبدال الموضحة في الصفحة الرئيسية وفقًا لفاتورة
                الشراء.
              </p>
            </section>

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
