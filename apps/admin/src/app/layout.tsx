import type { Metadata, Viewport } from 'next';
import { Inter, Newsreader } from 'next/font/google';
import { adminEnv } from '@/lib/env';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-inter',
  display: 'swap',
});

const newsreader = Newsreader({
  subsets: ['latin'],
  weight: ['400'],
  style: ['normal', 'italic'],
  variable: '--font-newsreader',
  display: 'swap',
});

/**
 * Root layout for the admin panel.
 */

export const metadata: Metadata = {
  metadataBase: new URL(adminEnv.NEXT_PUBLIC_SITE_URL),
  title: {
    default: 'Ajooba Footwear — Admin',
    template: '%s | Ajooba Admin',
  },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
  themeColor: '#ffffff',
  colorScheme: 'light',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-IN" className={`${inter.variable} ${newsreader.variable}`}>
      <body className="min-h-dvh bg-background text-foreground antialiased">{children}</body>
    </html>
  );
}
