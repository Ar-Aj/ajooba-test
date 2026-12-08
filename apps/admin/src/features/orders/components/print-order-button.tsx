'use client';

import { Printer } from 'lucide-react';

export function PrintOrderButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="btn btn-secondary btn-sm print:hidden"
    >
      <Printer className="h-3.5 w-3.5" strokeWidth={1.5} />
      Print invoice
    </button>
  );
}
