import { Geist, Geist_Mono, Instrument_Serif } from 'next/font/google'
import clsx from 'clsx'
import NextToast from '@/components/NextToast'
import './globals.scss'

const geist = Geist({ variable: '--font-geist', subsets: ['latin'] })
const geistMono = Geist_Mono({ variable: '--font-geist-mono', subsets: ['latin'] })
const instrumentSerif = Instrument_Serif({
  variable: '--font-instrument-serif',
  subsets: ['latin'],
  weight: '400',
  style: ['normal', 'italic'],
})

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://dripwise.trade'

export const metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: 'Dripwise: an AI agent that DCAs for you',
    template: '%s · Dripwise',
  },
  description:
    'Dripwise buys the tokens you choose on a schedule, sizing every buy from price, volatility and the news, inside a budget you can revoke at any time. Every decision is recorded onchain.',
  openGraph: { siteName: 'Dripwise', type: 'website', url: siteUrl },
}

export const viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f6f4ef' },
    { media: '(prefers-color-scheme: dark)', color: '#0d0d0c' },
  ],
}

// Runs before first paint so a stored override never flashes the system scheme. Kept tiny on
// purpose: the toggle itself loads with the rest of the JS.
const themeScript = `try{var s=localStorage.getItem('color-scheme');if(s==='light'||s==='dark')document.querySelector('meta[name="color-scheme"]').content=s}catch(e){}`

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={clsx(geist.variable, geistMono.variable, instrumentSerif.variable)} suppressHydrationWarning>
      <head>
        <meta name="color-scheme" content="light dark" suppressHydrationWarning />
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        {children}
        <NextToast />
      </body>
    </html>
  )
}
