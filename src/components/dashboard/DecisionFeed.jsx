import clsx from 'clsx'
import EmptyState from '@/components/ui/EmptyState'
import { formatRelative, formatUsd } from '@/lib/format'
import Panel from './Panel'
import styles from './DecisionFeed.module.scss'

const PREVIEW_NOW = Date.UTC(2026, 11, 4, 12)

const sentimentLabel = (score) => {
  if (score <= -0.3) return 'Negative'
  if (score >= 0.3) return 'Positive'
  return 'Neutral'
}

/** Each row mirrors one HCS message: what the agent saw, what it chose and why. */
export default function DecisionFeed({ decisions, className }) {
  return (
    <Panel title="Decisions" aside="Recorded on HCS" className={className}>
      {decisions.length === 0 ? (
        <EmptyState>No decisions yet. The first one lands at the next scheduled buy.</EmptyState>
      ) : (
        <ol className={styles.feed}>
          {decisions.map((decision) => (
            <li key={decision.id} className={styles.feed__item}>
              <div className={styles.feed__meta}>
                <span className={styles.feed__token}>{decision.token}</span>
                <time className={styles.feed__time} dateTime={new Date(decision.at).toISOString()}>
                  {formatRelative(decision.at, PREVIEW_NOW)}
                </time>
              </div>
              <div className={styles.feed__body}>
                <p className={styles.feed__verdict}>
                  <span className={clsx(styles.feed__action, styles[`feed__action--${decision.action}`])}>
                    {decision.action === 'buy' ? 'Bought' : 'Skipped'}
                  </span>
                  {decision.action === 'buy' && (
                    <>
                      <span className="num">{formatUsd(decision.usd)}</span>
                      <span className={styles.feed__mult}>{decision.multiplier}× base</span>
                    </>
                  )}
                </p>
                <p className={styles.feed__reason}>{decision.reason}</p>
                <p className={styles.feed__signal}>
                  News {sentimentLabel(decision.sentiment)} · <span className="num">{decision.sentiment.toFixed(1)}</span>
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  )
}
