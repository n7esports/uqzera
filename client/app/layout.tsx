import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import localFont from "next/font/local";
import "./globals.css";
import { Providers } from "./providers";
import { OverlayProvider } from "../components/OverlayProvider";

const geist = localFont({
  src: [
    { path: "../fonts/geist/Geist-Regular.ttf", weight: "400", style: "normal" },
    { path: "../fonts/geist/Geist-Medium.ttf", weight: "500", style: "normal" },
    { path: "../fonts/geist/Geist-SemiBold.ttf", weight: "600", style: "normal" },
    { path: "../fonts/geist/Geist-Bold.ttf", weight: "700", style: "normal" },
  ],
  variable: "--font-geist",
  display: "swap",
});

const jetbrainsMono = localFont({
  src: [
    { path: "../fonts/jetbrains-mono/JetBrainsMono-Regular.ttf", weight: "400", style: "normal" },
    { path: "../fonts/jetbrains-mono/JetBrainsMono-Medium.ttf", weight: "500", style: "normal" },
    { path: "../fonts/jetbrains-mono/JetBrainsMono-SemiBold.ttf", weight: "600", style: "normal" },
    { path: "../fonts/jetbrains-mono/JetBrainsMono-Bold.ttf", weight: "700", style: "normal" },
  ],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const dynamic = "force-dynamic";

export const metadataBase = new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://uqzera.vercel.app");

export const metadata: Metadata = {
  title: "UQZERA",
  description: "Encrypted messaging workspace",
  manifest: "/manifest.json",
  icons: {
    icon: "/favicon.ico",
    apple: "/apple-touch-icon.png",
  },
  ...(process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION && {
    verification: {
      google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION,
    },
  }),
};

export const viewport: Viewport = {
  themeColor: '#08090C',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
};

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('uqzera-theme');if(t!=='light'&&t!=='dark'){var s=localStorage.getItem('uqzera-settings');if(s){var p=JSON.parse(s);var st=p&&p.state&&p.state.theme;if(st==='light'||st==='dark')t=st;}}if(t!=='light'&&t!=='dark')t='dark';var d=document.documentElement;d.setAttribute('data-theme',t);d.classList.toggle('dark',t==='dark');d.classList.toggle('light',t==='light');}catch(e){document.documentElement.setAttribute('data-theme','dark');}})();`;

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const headerList = await headers();
  const nonce = headerList.get('x-nonce') ?? undefined;
  return (
    <html
      lang="en"
      data-theme="dark"
      suppressHydrationWarning
      className={`${geist.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className={`${geist.className} h-[var(--app-height,100dvh)] overflow-hidden bg-[var(--canvas)] text-[var(--text-primary)] font-sans antialiased`}>
        <Providers>
          <OverlayProvider>
            {children}
          </OverlayProvider>
        </Providers>
      </body>
    </html>
  );
}