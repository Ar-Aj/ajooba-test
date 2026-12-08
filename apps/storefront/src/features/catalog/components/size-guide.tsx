'use client';

import { useState } from 'react';
import { ChevronDown, Ruler } from 'lucide-react';
import { cn } from '@/lib/cn';

const SIZE_ROWS = [
  { uk: 6, eu: 40, cm: '25.1' },
  { uk: 7, eu: 41, cm: '25.9' },
  { uk: 8, eu: 42, cm: '26.7' },
  { uk: 9, eu: 43, cm: '27.6' },
  { uk: 10, eu: 44, cm: '28.4' },
  { uk: 11, eu: 45, cm: '29.2' },
  { uk: 12, eu: 46, cm: '30.0' },
] as const;

export function SizeGuide() {
  const [open, setOpen] = useState(false);

  return (
    <section aria-label="Footwear size guide" className="mt-10 border-t border-ink-200/70 pt-6">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 py-2 text-left"
      >
        <span className="flex items-center gap-2.5">
          <Ruler className="h-4 w-4 text-gold-700" strokeWidth={1.6} aria-hidden="true" />
          <span className="step-md font-medium text-ink-900">UK / India Footwear Size Guide</span>
        </span>
        <ChevronDown
          className={cn('h-4 w-4 text-ink-500 transition-transform duration-200', open && 'rotate-180')}
          strokeWidth={1.6}
        />
      </button>

      {open ? (
        <div className="mt-4 overflow-hidden rounded-xl border border-ink-200/70 bg-white">
          <div className="border-b border-ink-200/60 bg-cream-50/70 px-4 py-3 text-sm text-ink-600">
            Measure from the back of your heel to the tip of your longest toe while standing. If you
            are between sizes or have wide feet, choosing one size up gives a comfortable ethnic
            mojri/jutti fit.
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-ink-200/60 text-xs uppercase tracking-wider text-ink-500">
                  <th className="px-4 py-2.5 font-semibold">UK / India Size</th>
                  <th className="px-4 py-2.5 font-semibold">EU Size</th>
                  <th className="px-4 py-2.5 font-semibold">Foot Length (cm)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-200/50 tabular-nums text-ink-800">
                {SIZE_ROWS.map((row) => (
                  <tr key={row.uk}>
                    <td className="px-4 py-2.5 font-medium">UK {row.uk}</td>
                    <td className="px-4 py-2.5">{row.eu}</td>
                    <td className="px-4 py-2.5">{row.cm} cm</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </section>
  );
}
