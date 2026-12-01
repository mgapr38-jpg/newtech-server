import { useEffect } from 'react';
import type { Category, Product, StoreSettings } from '../types';

export interface SeoConfig {
  title: string;
  description: string;
  canonicalPath?: string;
  image?: string;
  ogType?: 'website' | 'product';
  robots?: string;
  keywords?: string;
  jsonLd?: Record<string, unknown> | Array<Record<string, unknown>> | null;
}

export function getOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return '';
}

export function toAbsoluteUrl(pathOrUrl: string): string {
  const raw = String(pathOrUrl || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw) || raw.startsWith('data:')) return raw;
  const origin = getOrigin();
  const normalized = raw.startsWith('/') ? raw : `/${raw}`;
  return origin ? `${origin}${normalized}` : normalized;
}

export function summarizeText(text: string, maxLen = 155): string {
  const clean = String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trim()}…`;
}

function upsertMeta(attr: 'name' | 'property', key: string, content: string) {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertLink(rel: string, href: string) {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector(`link[rel="${rel}"]`) as HTMLLinkElement | null;
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', rel);
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

function upsertJsonLd(data: Record<string, unknown> | Array<Record<string, unknown>> | null | undefined) {
  if (typeof document === 'undefined') return;
  let script = document.getElementById('newtech-ld-json') as HTMLScriptElement | null;
  if (!data) {
    if (script) script.remove();
    return;
  }
  if (!script) {
    script = document.createElement('script');
    script.id = 'newtech-ld-json';
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(data);
}

export function useSeo(config: SeoConfig) {
  const jsonLdStr = config.jsonLd ? JSON.stringify(config.jsonLd) : '';

  useEffect(() => {
    if (typeof document === 'undefined') return;

    const title = config.title.trim();
    const description = summarizeText(config.description, 160);
    const canonical = toAbsoluteUrl(
      config.canonicalPath ?? `${window.location.pathname}${window.location.search}`,
    );
    const image = toAbsoluteUrl(config.image || '/pwa-512x512.png');
    const ogType = config.ogType || 'website';
    const robots =
      config.robots || 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';

    document.title = title;
    upsertMeta('name', 'description', description);
    upsertMeta('name', 'robots', robots);
    if (config.keywords) {
      upsertMeta('name', 'keywords', config.keywords);
    }

    if (canonical) {
      upsertLink('canonical', canonical);
      upsertMeta('property', 'og:url', canonical);
    }

    upsertMeta('property', 'og:type', ogType);
    upsertMeta('property', 'og:title', title);
    upsertMeta('property', 'og:description', description);
    upsertMeta('property', 'og:site_name', 'New Tech - نيو تيك');
    upsertMeta('property', 'og:locale', 'ar_EG');
    if (image) {
      upsertMeta('property', 'og:image', image);
      upsertMeta('name', 'twitter:image', image);
    }

    upsertMeta('name', 'twitter:card', 'summary_large_image');
    upsertMeta('name', 'twitter:title', title);
    upsertMeta('name', 'twitter:description', description);

    upsertJsonLd(jsonLdStr ? (JSON.parse(jsonLdStr) as Record<string, unknown>) : null);
  }, [
    config.title,
    config.description,
    config.canonicalPath,
    config.image,
    config.ogType,
    config.robots,
    config.keywords,
    jsonLdStr,
  ]);
}

export function buildHomeJsonLd(
  settings: StoreSettings,
  products: Product[],
  categories: Category[],
): Record<string, unknown> {
  const origin = getOrigin();
  const storeName = settings.storeName || 'New Tech';
  const sameAs = settings.facebookUrl ? [settings.facebookUrl] : [];

  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Store',
        '@id': `${origin}/#store`,
        name: `${storeName} - نيو تيك`,
        alternateName: [storeName, 'نيو تيك', 'نيو تك', 'New_Tech'],
        url: origin || '/',
        description:
          settings.heroText ||
          'متجر New Tech (نيو تيك) المتكامل لأنظمة الصوت، سماعات السقف والحائط، الأمبليفايرات الذكية والمايكروفونات في مصر.',
        logo: toAbsoluteUrl(settings.logo || '/pwa-512x512.png'),
        image: toAbsoluteUrl(settings.heroImage || '/pwa-512x512.png'),
        telephone: settings.phone || undefined,
        priceRange: 'EGP',
        address: {
          '@type': 'PostalAddress',
          addressCountry: 'EG',
        },
        sameAs,
      },
      {
        '@type': 'WebSite',
        '@id': `${origin}/#website`,
        url: origin || '/',
        name: `${storeName} - نيو تيك`,
        alternateName: [storeName, 'نيو تيك'],
        inLanguage: 'ar',
        publisher: { '@id': `${origin}/#store` },
        potentialAction: {
          '@type': 'SearchAction',
          target: `${origin}/shop?q={search_term_string}`,
          'query-input': 'required name=search_term_string',
        },
      },
      {
        '@type': 'ItemList',
        name: `أحدث منتجات ${storeName} - نيو تيك`,
        numberOfItems: Math.min(products.length, 24),
        itemListElement: products.slice(0, 24).map((p, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          url: toAbsoluteUrl(`/product/${encodeURIComponent(p.sku)}`),
          name: p.name,
        })),
      },
      {
        '@type': 'ItemList',
        name: `أقسام ${storeName}`,
        numberOfItems: categories.length,
        itemListElement: categories.map((c, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          url: toAbsoluteUrl(`/shop?cat=${encodeURIComponent(c.key)}`),
          name: c.label,
        })),
      },
    ],
  };
}

export function buildShopJsonLd(
  storeName: string,
  pageTitle: string,
  canonicalPath: string,
  products: Product[],
  categoryLabel?: string,
): Record<string, unknown> {
  const origin = getOrigin();
  const breadcrumbs: Array<Record<string, unknown>> = [
    { '@type': 'ListItem', position: 1, name: 'الرئيسية', item: toAbsoluteUrl('/') },
    { '@type': 'ListItem', position: 2, name: 'المتجر', item: toAbsoluteUrl('/shop') },
  ];
  if (categoryLabel) {
    breadcrumbs.push({
      '@type': 'ListItem',
      position: 3,
      name: categoryLabel,
      item: toAbsoluteUrl(canonicalPath),
    });
  }

  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        name: pageTitle,
        url: toAbsoluteUrl(canonicalPath),
        inLanguage: 'ar',
        isPartOf: { '@id': `${origin}/#website` },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: breadcrumbs,
      },
      {
        '@type': 'ItemList',
        name: categoryLabel ? `${categoryLabel} - ${storeName}` : `كل المنتجات - ${storeName}`,
        numberOfItems: Math.min(products.length, 40),
        itemListElement: products.slice(0, 40).map((p, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          url: toAbsoluteUrl(`/product/${encodeURIComponent(p.sku)}`),
          item: {
            '@type': 'Product',
            name: p.name,
            sku: p.sku,
            image: toAbsoluteUrl(p.image || '/pwa-512x512.png'),
            offers: {
              '@type': 'Offer',
              priceCurrency: 'EGP',
              price: Number(p.price) || 0,
              availability: 'https://schema.org/InStock',
              url: toAbsoluteUrl(`/product/${encodeURIComponent(p.sku)}`),
            },
          },
        })),
      },
    ],
  };
}

export function buildProductJsonLd(
  product: Product,
  categoryLabel: string,
  storeName: string,
): Record<string, unknown> {
  const productUrl = toAbsoluteUrl(`/product/${encodeURIComponent(product.sku)}`);
  const rawImages = (Array.isArray(product.images) && product.images.length
    ? product.images
    : [product.image]
  )
    .filter(Boolean)
    .map((src) => toAbsoluteUrl(src));

  const desc =
    summarizeText(product.desc, 300) ||
    summarizeText((product.features || []).join(' · '), 300) ||
    `${product.name} متوفر الآن في متجر ${storeName} (نيو تيك) بضمان سنة وشحن لكل المحافظات.`;

  const ratingVal = Number(product.rating || product.ownerRating || 0);
  const clampedRating = ratingVal > 0 ? Math.min(5, Math.max(1, ratingVal)) : 0;
  const realReviewCount = Math.floor(Number(product.reviewCount || 0));

  const productSchema: Record<string, unknown> = {
    '@type': 'Product',
    name: product.name,
    sku: product.sku,
    mpn: product.sku,
    image: rawImages.length ? rawImages : [toAbsoluteUrl('/pwa-512x512.png')],
    description: desc,
    category: categoryLabel,
    brand: {
      '@type': 'Brand',
      name: product.credit || storeName || 'New Tech',
    },
    offers: {
      '@type': 'Offer',
      url: productUrl,
      priceCurrency: 'EGP',
      price: Number(product.price) || 0,
      availability: 'https://schema.org/InStock',
      itemCondition: 'https://schema.org/NewCondition',
      seller: {
        '@type': 'Organization',
        name: `${storeName} - نيو تيك`,
      },
    },
  };

  if (clampedRating > 0 && realReviewCount > 0) {
    productSchema.aggregateRating = {
      '@type': 'AggregateRating',
      ratingValue: Number(clampedRating.toFixed(1)),
      bestRating: 5,
      worstRating: 1,
      reviewCount: realReviewCount,
    };
  }

  return {
    '@context': 'https://schema.org',
    '@graph': [
      productSchema,
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'الرئيسية', item: toAbsoluteUrl('/') },
          {
            '@type': 'ListItem',
            position: 2,
            name: categoryLabel,
            item: toAbsoluteUrl(`/shop?cat=${encodeURIComponent(product.category)}`),
          },
          { '@type': 'ListItem', position: 3, name: product.name, item: productUrl },
        ],
      },
    ],
  };
}
