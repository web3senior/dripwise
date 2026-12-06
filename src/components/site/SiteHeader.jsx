import Link from 'next/link'
import clsx from 'clsx'
import Button from '@/components/ui/Button'
import ThemeToggle from '@/components/ThemeToggle'
import Wordmark from './Wordmark'
import styles from './SiteHeader.module.scss'

const LINKS = [
  { href: '/#how', label: 'How it works' },
  { href: '/#guardrails', label: 'Guardrails' },
  { href: '/#ledger', label: 'Ledger' },
  { href: '/#backtest', label: 'Backtest' },
]

/** @param {'marketing'|'app'} [variant='marketing'] The app variant is just the wordmark and theme toggle, as wide as the app column. */
export default function SiteHeader({ variant = 'marketing' }) {
  return (
    <header className={clsx(styles.header, styles[`header--${variant}`])}>
      <div className={styles.header__inner}>
        <Wordmark />
        {variant === 'marketing' && (
          <nav className={styles.header__nav} aria-label="Primary">
            {LINKS.map((link) => (
              <Link key={link.href} href={link.href} className={styles.header__link}>
                {link.label}
              </Link>
            ))}
          </nav>
        )}
        <div className={styles.header__actions}>
          <ThemeToggle />
          {variant === 'marketing' && (
            <Button href="/dashboard" size="sm">
              Open app
            </Button>
          )}
        </div>
      </div>
    </header>
  )
}
