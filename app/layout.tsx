import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource-variable/sora';
import './globals.css';
import { CartProvider } from '@/components/cart';
import { env } from '@/env';

export const metadata: Metadata = {
  metadataBase: new URL(env.appUrl),
  title: { default: `${env.appName}: custom 3D printing, made to measure`, template: `%s · ${env.appName}` },
  description:
    'Custom 3D printing without the guesswork. Replacement parts modelled from your photos and real measurements, fun things in the colour and size you want. Every model is reviewed by a maker, and you approve the design and price before anything prints.',
  applicationName: env.appName,
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // Lets the header and the phone's tab bar run under the notch and home indicator.
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f7f8fc' },
    { media: '(prefers-color-scheme: dark)', color: '#070a14' },
  ],
};

// Runs before anything is painted, so the page never flashes in the wrong mode.
// The choice is saved by the light/dark button; with no choice, the device's setting is used.
const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem('printr-theme');if(t==='dark'||(t===null&&matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark')}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <a
          href="#main"
          className="sr-only z-[60] rounded-full bg-carbon px-4 py-3 font-bold text-paper focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
        >
          Skip to content
        </a>
        <CartProvider>{children}</CartProvider>
      </body>
    </html>
  );
}
