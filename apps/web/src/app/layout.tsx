import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import type { ReactNode } from 'react';
import { AppShell } from '@/components/AppShell';
import './globals.css';

// IBM Plex (licence OFL, voir fonts/OFL.txt) : fichiers versionnés, aucun appel à Google Fonts.
const plexSans = localFont({
  src: [
    { path: './fonts/plex-sans.woff2', weight: '100 700', style: 'normal' },
    { path: './fonts/plex-sans-italic.woff2', weight: '100 700', style: 'italic' },
  ],
  variable: '--font-plex-sans',
  display: 'swap',
});
const plexMono = localFont({
  src: [
    { path: './fonts/plex-mono-400.woff2', weight: '400', style: 'normal' },
    { path: './fonts/plex-mono-500.woff2', weight: '500 700', style: 'normal' },
  ],
  variable: '--font-plex-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'MonJeuHack',
  description: 'Labs et tickets de cybersécurité, en local.',
};

export const viewport: Viewport = { themeColor: '#121517' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fr" className={`${plexSans.variable} ${plexMono.variable}`}>
      <body className="font-sans antialiased">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
