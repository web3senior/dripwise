import Link from 'next/link'
import clsx from 'clsx'
import styles from './Wordmark.module.scss'

// A single drop over a serif wordmark: the brand is the name, the mark only punctuates it.
export default function Wordmark({ className }) {
  return (
    <Link href="/" className={clsx(styles.wordmark, className)} aria-label="Dripwise home">
      <svg className={styles.wordmark__drop} viewBox="0 0 16 20" aria-hidden="true">
        <path d="M8 1.5C8 1.5 2 8.6 2 12.6A6 6 0 0 0 14 12.6C14 8.6 8 1.5 8 1.5Z" />
      </svg>
      <span className={styles.wordmark__name}>Dripwise</span>
    </Link>
  )
}
