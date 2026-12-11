import type { Metadata } from 'next';
import { Fraunces, Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google';
import { GmpQuotaGuard } from '@/components/GmpQuotaGuard';
import './globals.css';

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
    'AI garden and balcony landscaping designer with photo space analysis, before/after balcony editing, localized plant cost breakdowns, live voice fine-tuning, and nearby nursery mapping.',
  openGraph: {
    title: 'AI Scape — Balcony & Interior Garden Designer',
    description:
      'Design your balcony or interior garden interactively with AI photo visualization, localized plant budgets, voice studio fine-tuning, and real local nursery maps.',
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
        {children}
      </body>
    </html>
  );
}
