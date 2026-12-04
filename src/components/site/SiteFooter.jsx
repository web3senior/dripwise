import Wordmark from './Wordmark'
import styles from './SiteFooter.module.scss'

export default function SiteFooter() {
  return (
    <footer className={styles.footer}>
      <div className={styles.footer__inner}>
        <div className={styles.footer__brand}>
          <Wordmark />
          <p className={styles.footer__note}>An AI agent that DCAs for you, and shows its reasoning.</p>
        </div>
        <p className={styles.footer__legal}>
          Built on Hedera. Not financial advice: Dripwise spends only what you allow and records every decision
          onchain.
        </p>
      </div>
    </footer>
  )
}
