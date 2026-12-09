import type { Metadata } from 'next';
import type { ResolvedHomepageSection } from '@ajooba/contracts';
import { HeroBannerCarousel } from '@/features/home/components/hero-banner-carousel';
import { FootwearShowroom } from '@/features/home/components/footwear-showroom';
import { selectShowroomProducts } from '@/features/home/data/showroom-products';
import { StoryCallout } from '@/features/home/components/story-callout';
import { TrustBand } from '@/features/home/components/trust-band';
import { HomepageSectionRenderer } from '@/features/home/components/homepage-section';
import { Ajooba3DShowcase } from '@/features/home/components/ajooba-3d-showcase';
import {
  SavingsAvailabilitySection,
  SizeAvailabilitySection,
} from '@/features/home/components/availability-sections';
import { Marquee } from '@/features/home/components/marquee';
import { colourwaysOf } from '@/lib/colour-swatch';
import { fetchCatalogueIndex, fetchHomepage } from '@/lib/api';
import { storefrontEnv } from '@/lib/env';

export const metadata: Metadata = {
  title: 'Ajooba Footwear — Handcrafted Mojris, Juttis, Sandals & Chappals in Mumbai & India',
  description:
    'Discover handcrafted men’s mojris, juttis, wedding footwear, chappals, and sandals by Ajooba Footwear in Bhuleshwar, Mumbai with pan-India Shiprocket delivery.',
  alternates: { canonical: '/' },
  openGraph: {
    title: 'Ajooba Footwear — Handcrafted Mojris & Ethnic Footwear in Mumbai & India',
    description:
      'Shop handcrafted mojris, juttis, sandals, and chappals from Bhuleshwar, Mumbai with pan-India delivery and secure Razorpay UPI or Cash on Delivery.',
    images: [{ url: '/og.png', width: 1200, height: 630 }],
  },
};

/**
 * Which live sections contribute their text to the announcement strip.
 */
function marqueeMessages(sections: ResolvedHomepageSection[]): string[] {
  const messages: string[] = [];

  for (const section of sections) {
    if (section.type === 'deal' && section.heading) {
      messages.push(section.heading);
    } else if (section.type === 'featured' && section.heading) {
      const normalized = section.heading.trim().toLowerCase();
      messages.push(
        normalized === 'the ajooba edit' ||
          normalized === "ajooba's mehbooba" ||
          normalized === 'ajooba’s mehbooba'
          ? 'Ajooba’s Signature Collection · Multi-Shade Buying Studio'
          : section.heading,
      );
    }
  }

  return [...new Set(messages)].slice(0, 4);
}

/**
 * The storefront homepage.
 */
export default async function HomePage() {
  const [sections, productById] = await Promise.all([fetchHomepage(), fetchCatalogueIndex()]);

  const merchandising = sections.filter((section) => section.type !== 'hero');
  const hasFeaturedSection = merchandising.some((section) => section.type === 'featured');
  const allProducts = Object.values(productById);
  const fallbackShowcaseProducts = allProducts
    .filter((product) => colourwaysOf(product).length >= 2)
    .slice(0, 1);

  const siteUrl = new URL(storefrontEnv.NEXT_PUBLIC_SITE_URL).origin;
  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': ['ShoeStore', 'LocalBusiness'],
        '@id': `${siteUrl}/#store`,
        name: 'Ajooba Footwear',
        url: siteUrl,
        logo: `${siteUrl}/images/logo/logo-nobg.png`,
        image: `${siteUrl}/og.png`,
        email: 'info@ajoobafootwear.in',
        priceRange: '₹₹',
        description:
          'Handcrafted men’s mojris, embroidered juttis, traditional chappals, and sandals from Bhuleshwar, Mumbai serving customers across India.',
        address: {
          '@type': 'PostalAddress',
          streetAddress: 'Bhuleshwar',
          addressLocality: 'Mumbai',
          addressRegion: 'Maharashtra',
          postalCode: '400003',
          addressCountry: 'IN',
        },
        areaServed: [
          { '@type': 'City', name: 'Mumbai' },
          { '@type': 'Country', name: 'India' },
        ],
      },
      {
        '@type': 'Organization',
        '@id': `${siteUrl}/#organization`,
        name: 'Ajooba Footwear',
        url: siteUrl,
        logo: `${siteUrl}/images/logo/logo-nobg.png`,
        contactPoint: {
          '@type': 'ContactPoint',
          contactType: 'customer support',
          email: 'info@ajoobafootwear.in',
          areaServed: 'IN',
          availableLanguage: ['English', 'Hindi'],
        },
      },
      {
        '@type': 'WebSite',
        '@id': `${siteUrl}/#website`,
        url: siteUrl,
        name: 'Ajooba Footwear',
        publisher: { '@id': `${siteUrl}/#organization` },
        potentialAction: {
          '@type': 'SearchAction',
          target: {
            '@type': 'EntryPoint',
            urlTemplate: `${siteUrl}/search?q={search_term_string}`,
          },
          'query-input': 'required name=search_term_string',
        },
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        suppressHydrationWarning
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(structuredData).replace(/</g, '\\u003c'),
        }}
      />

      <HeroBannerCarousel />

      <FootwearShowroom products={selectShowroomProducts(allProducts)} />

      {marqueeMessages(merchandising).length > 0 ? (
        <Marquee items={marqueeMessages(merchandising)} />
      ) : null}

      {merchandising.map((section) => (
        <HomepageSectionRenderer key={section.id} section={section} productById={productById} />
      ))}

      {!hasFeaturedSection && fallbackShowcaseProducts.length > 0 ? (
        <Ajooba3DShowcase products={fallbackShowcaseProducts} />
      ) : null}

      {allProducts.length > 0 ? (
        <>
          <SizeAvailabilitySection products={allProducts} />
          <SavingsAvailabilitySection products={allProducts} />
        </>
      ) : null}

      <TrustBand />
      <StoryCallout />
    </>
  );
}
