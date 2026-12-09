import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { SiteHeader } from '@/components/layout/header';
import { ToastProvider } from '@/components/ui/toast';
import { CommerceProvider } from '@/lib/commerce-context';

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
}));

describe('SiteHeader mobile navigation bar', () => {
  it('omits the Home link beside the logo in the top header bar', () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <CommerceProvider>
          <SiteHeader
            categories={[
              {
                slug: 'mojri-jutti',
                displayName: 'Mojri & Jutti',
                description: 'Handcrafted ethnic mojris.',
                position: 1,
                parentSlug: null,
                isVisible: true,
                status: 'active',
                sourceSubcategory: 'Mojri & Jutti',
                productCount: 12,
                children: [],
                createdAt: '2026-01-01T00:00:00.000Z',
                updatedAt: '2026-01-01T00:00:00.000Z',
              },
            ]}
          />
        </CommerceProvider>
      </ToastProvider>,
    );

    const tabletNavMatch = html.match(/<div class="hidden shrink-0 items-center sm:flex sm:gap-4 lg:hidden">([\s\S]*?)<\/div>/);
    expect(tabletNavMatch?.[1] ?? '').not.toContain('>Home<');
    expect(tabletNavMatch?.[1] ?? '').toContain('>Shop all<');
    expect(html).toContain('aria-label="Open navigation"');
    expect(html).toContain('aria-label="Ajooba Footwear — go to homepage"');
  });
});
