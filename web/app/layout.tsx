import type { Metadata, Viewport } from 'next'
import localFont from 'next/font/local'
import './globals.css'

// Fontes no repositório: o build não depende da resposta do Google Fonts.
// Arquivos variáveis, só o subconjunto latin; os pesos são os usados no app.
const fraunces = localFont({
  src: [
    { path: './fonts/Fraunces-latin.woff2',        weight: '600 700', style: 'normal' },
    { path: './fonts/Fraunces-latin-italic.woff2', weight: '300',     style: 'italic' },
  ],
  variable: '--font-fraunces',
  adjustFontFallback: 'Times New Roman',
})

const dmSans = localFont({
  src: './fonts/DMSans-latin.woff2',
  weight: '400 600',
  variable: '--font-dm-sans',
})

export const viewport: Viewport = {
  themeColor: '#F5F0E8',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
}

export const metadata: Metadata = {
  title: { default: 'Nosso DinDin', template: '%s · Nosso DinDin' },
  description: 'Controle financeiro do casal',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Nosso DinDin',
  },
  icons: {
    icon: [
      { url: '/icon.svg', type: 'image/svg+xml' },
      { url: '/icon-192.png', type: 'image/png' },
    ],
    apple: '/apple-touch-icon.png',
  },
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning className={`${fraunces.variable} ${dmSans.variable}`}>
      <body>{children}</body>
    </html>
  )
}
