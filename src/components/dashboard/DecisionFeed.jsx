import clsx from 'clsx'
import { ArrowUpRightIcon, CaretDownIcon, CheckIcon, HandIcon, HourglassMediumIcon, WarningIcon, XIcon } from '@phosphor-icons/react/dist/ssr'
import EmptyState from '@/components/ui/EmptyState'
import RelativeTime from '@/components/ui/RelativeTime'
import { formatAmount, formatUsd } from '@/lib/format'
import { topicUrl, txUrl } from '@/lib/hashscan'
import NewsList from './NewsList'
import styles from './DecisionFeed.module.scss'

const OUTCOME = {
  execute: (token) => `Bought ${token}`,
  approval: (token) => `${token} · needs your OK`,
  skip: (token) => `Skipped ${token}`,
  failed: (token) => `${token} · failed`,
}

const ICON = { execute: CheckIcon, approval: HandIcon, skip: XIcon, failed: WarningIcon, pending: HourglassMediumIcon }

const sentimentLabel = (score) => {
  if (score <= -0.3) return 'Bad news'
  if (score >= 0.3) return 'Good news'
  return 'Quiet news'
}

function OutcomeIcon({ outcome }) {
  const Icon = ICON[outcome] ?? CheckIcon
  return (
    <span className={clsx(styles.row__badge, styles[`row__badge--${outcome}`])} aria-hidden="true">
      <Icon size={18} weight="bold" />
    </span>
  )
}

/**
 * Activity as an app list: one line per decision (what happened, how much, when). Tapping a row
 * opens why, which is the same record the agent wrote to HCS.
 */
/** A buy-now the agent has not answered yet: no details to open until it does */
function PendingRow({ buy }) {
  return (
    <li className={clsx(styles.row__summary, styles['row__summary--static'])}>
      <OutcomeIcon outcome="pending" />
      <span className={styles.row__main}>
        <span className={styles.row__what}>Buying {buy.token}</span>
        <span className={styles.row__time}>
          Asked <RelativeTime at={buy.at} />
        </span>
      </span>
      <span className={styles.row__side}>
        <span className={clsx('num', styles.row__usd)}>{formatUsd(buy.usd)}</span>
      </span>
    </li>
  )
}

export default function DecisionFeed({ decisions, pending = [], agent, title = 'Activity', empty, className }) {
  const topicLink = topicUrl(agent.hashscan, agent.topicId)

  return (
    <section className={clsx(styles.feed, className)}>
      <h2 className={styles.feed__title}>{title}</h2>
      {decisions.length === 0 && pending.length === 0 ? (
        <EmptyState size="sm">{empty ?? 'Nothing yet.'}</EmptyState>
      ) : (
        <ol className={styles.feed__list}>
          {pending.map((buy) => (
            <PendingRow key={`buy-${buy.sequence}`} buy={buy} />
          ))}
          {decisions.map((decision) => (
            <li key={`${decision.id}-${decision.sequence}`}>
              <details className={styles.row}>
                <summary className={styles.row__summary}>
                  <OutcomeIcon outcome={decision.outcome} />
                  <span className={styles.row__main}>
                    <span className={styles.row__what}>
                      {OUTCOME[decision.outcome]?.(decision.token) ?? `${decision.outcome} ${decision.token}`}
                    </span>
                    <RelativeTime at={decision.at} className={styles.row__time} />
                  </span>
                  <span className={styles.row__side}>
                    {decision.usd > 0 && <span className={clsx('num', styles.row__usd)}>{formatUsd(decision.usd)}</span>}
                    {decision.amountOut > 0 && (
                      <span className={clsx('num', styles.row__units)}>
                        +{formatAmount(decision.amountOut)} {decision.token}
                      </span>
                    )}
                  </span>
                  <CaretDownIcon size={14} className={styles.row__caret} aria-hidden="true" />
                </summary>
                <div className={styles.row__why}>
                  <p>{decision.reason}</p>
                  <p className={styles.row__meta}>
                    {decision.manual ? 'Buy now' : decision.sentiment !== null ? sentimentLabel(decision.sentiment) : 'No news score'}
                    {!decision.manual && decision.multiplier > 0 && ` · ${decision.multiplier}× your amount`}
                    {decision.swapTx && (
                      <>
                        {' · '}
                        <a href={txUrl(agent.hashscan, decision.swapTx)} target="_blank" rel="noreferrer">
                          Receipt
                        </a>
                      </>
                    )}
                  </p>
                  <NewsList news={decision.news} headline={decision.headline} />
                </div>
              </details>
            </li>
          ))}
        </ol>
      )}
      {topicLink && (
        <a href={topicLink} target="_blank" rel="noreferrer" className={styles.feed__record}>
          Full record onchain <ArrowUpRightIcon size={12} aria-hidden="true" />
        </a>
      )}
    </section>
  )
}
