import type { Metadata, Viewport } from 'next';
import { Geist, Geist_Mono, Playfair_Display } from 'next/font/google';
import { Navigation } from '@/components/Navigation';
import './globals.css';

const geist = Geist({ variable: '--font-geist-sans', subsets: ['latin'] });
const geistMono = Geist_Mono({ variable: '--font-geist-mono', subsets: ['latin'] });
const playfair = Playfair_Display({ variable: '--font-playfair', subsets: ['latin'], weight: ['500', '600', '700'] });

export const metadata: Metadata = {
  title: { default: 'PeopleScout · AI people search', template: '%s · PeopleScout' },
  description:
    'Open-source people search engine: describe who you are looking for in plain English and get matching professionals, then generate a cited research brief.',
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#fffbee' },
    { media: '(prefers-color-scheme: dark)', color: '#0b1120' },
  ],
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${geist.variable} ${geistMono.variable} ${playfair.variable} min-h-dvh`}>
        <Navigation />
        {children}
      </body>
    </html>
  );
}
