import { PageHeader } from '@/components/layout/page-header';
import { ImageReviewQueueScreen } from '@/features/catalog/components/image-review-queue';

/**
 * Image review.
 *
 * An image whose colour cannot be verified from its filename is quarantined: it
 * appears in no storefront gallery, and the colour it names cannot be sold until
 * a photograph is confirmed. That is a deliberate refusal rather than a
 * best-guess — a shopper who buys "maroon" and receives "brown" is a return, a
 * refund and a review, and all three cost more than a human confirming a
 * thumbnail.
 *
 * Every decision here requires a reason and is stored with the operator's name and
 * the time, so a disputed classification can always be traced back.
 */

export const dynamic = 'force-dynamic';

export default function CatalogImagesPage() {
  return (
    <>
      <PageHeader
        eyebrow="Catalog · Photo review"
        title="Photo review"
        description="Photos waiting for colour confirmation before going live on your store. Approve or reject each photo with a short note so customers receive the exact colour they order."
      />

      <div className="page-body">
        <ImageReviewQueueScreen />
      </div>
    </>
  );
}
