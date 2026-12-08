import type { Metadata } from 'next';
import Link from 'next/link';
import { Breadcrumbs } from '@/components/ui/breadcrumbs';

export const metadata: Metadata = {
  title: 'Frequently Asked Questions & Footwear Sizing Guide',
  description:
    'Answers on Ajooba Footwear handcrafted mojris, juttis, chappals, UK/India shoe sizing, Bhuleshwar Mumbai showroom, pan-India Shiprocket delivery, COD, and returns.',
  alternates: { canonical: '/faq' },
};

const FAQS = [
  {
    question: 'Where is Ajooba Footwear located in Mumbai?',
    answer:
      'Ajooba Footwear is based in Bhuleshwar, Mumbai (Maharashtra 400003), crafting men’s ethnic mojris, juttis, traditional chappals, and sandals shipped pan-India.',
  },
  {
    question: 'What types of footwear does Ajooba Footwear make?',
    answer:
      'We specialize in handcrafted ethnic and festive men’s footwear including embroidered wedding mojris, classic juttis, handcrafted sandals, and everyday chappals across UK/India sizes 6 to 12.',
  },
  {
    question: 'How do I choose the right UK / India footwear size?',
    answer:
      'Check the UK / India Footwear Size Guide on any product page (UK 6 = 25.1 cm / EU 40 up to UK 12 = 30.0 cm / EU 46). Measure from heel to longest toe while standing; if you are between sizes or have wide feet, select one size up for embroidered mojris and juttis.',
  },
  {
    question: 'Do you deliver across India and offer Cash on Delivery (COD)?',
    answer:
      'Yes. We deliver across Mumbai and serviceable pin codes throughout India via Shiprocket. Both Prepaid (Razorpay UPI, cards, net banking) and Cash on Delivery (for eligible pin codes) are quoted with live delivery fees at checkout.',
  },
  {
    question: 'Can I exchange a size or return an order?',
    answer:
      'Yes. Eligible unworn items can be requested for size exchange or return from your Account Orders / Returns / Exchanges pages within our return window. Refunds for paid online orders go back to your original UPI or payment source.',
  },
  {
    question: 'How can I contact Ajooba Footwear for order help or bulk wedding orders?',
    answer:
      'Write to us anytime at info@ajoobafootwear.in or visit our Contact page with your order number or design code.',
  },
] as const;

export default function FaqPage() {
  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: FAQS.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.answer,
      },
    })),
  };

  return (
    <div className="container-page py-10 md:py-16">
      <script
        type="application/ld+json"
        suppressHydrationWarning
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(faqJsonLd).replace(/</g, '\\u003c'),
        }}
      />

      <Breadcrumbs
        className="mb-6"
        items={[{ label: 'Home', href: '/' }, { label: 'FAQ & Sizing' }]}
      />

      <div className="max-w-3xl">
        <p className="label-cap mb-2 text-gold-700">Customer Care · Mumbai &amp; India</p>
        <h1 className="step-xl text-ink-900">Frequently asked questions</h1>
        <p className="step-md mt-3 text-ink-600">
          Sizing, pan-India delivery, payments, and returns for Ajooba Footwear.
        </p>

        <dl className="mt-10 divide-y divide-ink-200/70 border-y border-ink-200/70">
          {FAQS.map((item) => (
            <div key={item.question} className="py-6">
              <dt className="step-md font-medium text-ink-900">{item.question}</dt>
              <dd className="step-sm mt-2 leading-relaxed text-ink-600">{item.answer}</dd>
            </div>
          ))}
        </dl>

        <div className="mt-8 flex flex-wrap gap-4">
          <Link href="/products" className="btn btn-primary btn-sm">
            Explore collection
          </Link>
          <Link href="/contact" className="btn btn-secondary btn-sm">
            Contact support
          </Link>
        </div>
      </div>
    </div>
  );
}
