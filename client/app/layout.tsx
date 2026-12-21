import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import './globals.css';
import { Providers } from './providers';
import { OverlayProvider } from '../components/OverlayProvider';

const geist = localFont({
  src: [
    { path: '../fonts/geist/Geist-Regular.ttf', weight: '400', style: 'normal' },
    { path: '../fonts/geist/Geist-Medium.ttf', weight: '500', style: 'normal' },
    { path: '../fonts/geist/Geist-SemiBold.ttf', weight: '600', style: 'normal' },
    { path: '../fonts/geist/Geist-Bold.ttf', weight: '700', style: 'normal' },
  ],
  variable: '--font-geist',
  display: 'swap',
});

const jetbrainsMono = localFont({
  src: [
    { path: '../fonts/jetbrains-mono/JetBrainsMono-Regular.ttf', weight: '400', style: 'normal' },
    { path: '../fonts/jetbrains-mono/JetBrainsMono-Medium.ttf', weight: '500', style: 'normal' },
    { path: '../fonts/jetbrains-mono/JetBrainsMono-SemiBold.ttf', weight: '600', style: 'normal' },
    { path: '../fonts/jetbrains-mono/JetBrainsMono-Bold.ttf', weight: '700', style: 'normal' },
  ],
  variable: '--font-jetbrains-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'UQZERA',
  description: 'Encrypted messaging workspace',
  manifest: '/manifest.json',
  icons: {
    icon: '/favicon.ico',
    apple: '/apple-touch-icon.png',
  },
};

export const viewport: Viewport = {
  themeColor: '#0A0D14',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${geist.variable} ${jetbrainsMono.variable}`}>
      <body className={`${geist.className} min-h-screen text-primary font-sans antialiased`}>
        <Providers>
          <OverlayProvider>
            {children}
          </OverlayProvider>
        </Providers>
      </body>
    </html>
  );
}