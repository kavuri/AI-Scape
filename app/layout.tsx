import type { Metadata, Viewport } from 'next';
import { Fraunces, Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google';
import { GmpQuotaGuard } from '@/components/GmpQuotaGuard';
import { FirestoreErrorBoundary } from '@/components/FirestoreErrorBoundary';
import './globals.css';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#F6F4EE',
};

const fraunces = Fraunces({
  subsets: ['latin'],
  variable: '--font-fraunces',
  display: 'swap',
  weight: ['400', '500', '600', '700'],
});

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  variable: '--font-plus-jakarta',
  display: 'swap',
  weight: ['400', '500', '600', '700'],
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
  weight: ['400', '500', '600'],
});

export const metadata: Metadata = {
  title: 'AI Scape — Balcony & Interior Garden Designer',
  description:
    'AI garden and balcony landscaping designer with space photo visualization, 9 pictorial layout options, before/after editing, and localized plant and scaping cost breakdowns.',
  openGraph: {
    title: 'AI Scape — Balcony & Interior Garden Designer',
    description:
      'Upload a photo of your balcony or indoor space to explore 9 pictorial landscaping layouts with localized plant, planter, and installation cost breakdowns.',
    type: 'website',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${fraunces.variable} ${plusJakarta.variable} ${jetbrainsMono.variable}`}
    >
      <body
        suppressHydrationWarning
        className="min-h-screen bg-[#F6F4EE] text-[#181C18] antialiased selection:bg-[#1B3B2B]/15 selection:text-[#1B3B2B]"
      >
        <GmpQuotaGuard />
        <FirestoreErrorBoundary>{children}</FirestoreErrorBoundary>
      </body>
    </html>
  );
}
