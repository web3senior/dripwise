import clsx from 'clsx'
import { ArrowUpRightIcon } from '@phosphor-icons/react/dist/ssr'
import EmptyState from '@/components/ui/EmptyState'
import RelativeTime from '@/components/ui/RelativeTime'
import { formatAmount, formatUsd } from '@/lib/format'
import { topicUrl, txUrl } from '@/lib/hashscan'
import Panel from './Panel'
import styles from './DecisionFeed.module.scss'

const OUTCOME = {
  execute: 'Bought',
  approval: 'Asked you',
  skip: 'Skipped',
  failed: 'Failed',
}

/** 0.0.4815162 → 0.0.48…162, enough to tell users apart without listing them */
const maskAccount = (id) => (id.length > 9 ? `${id.slice(0, 6)}…${id.slice(-3)}` : id)

const sentimentLabel = (score) => {
  if (score <= -0.3) return 'negative'
  if (score >= 0.3) return 'positive'
  return 'neutral'
}

/** Each row is one HCS message: what the agent saw, what it chose and why. */
export default function DecisionFeed({ decisions, agent, title = 'Decisions', showOwner = false, empty, className }) {
  const topicLink = topicUrl(agent.hashscan, agent.topicId)
  const auditLink = topicUrl(agent.hashscan, agent.auditTopicId)

  return (
    <Panel
      title={title}
      aside={
        topicLink ? (
          <span className={styles.feed__links}>
            <a href={topicLink} target="_blank" rel="noreferrer" className={styles.feed__link}>
              HCS topic {agent.topicId} <ArrowUpRightIcon size={12} aria-hidden="true" />
            </a>
            {auditLink && (
              <a href={auditLink} target="_blank" rel="noreferrer" className={styles.feed__link}>
                Agent Kit audit trail <ArrowUpRightIcon size={12} aria-hidden="true" />
              </a>
            )}
          </span>
        ) : (
          'Recorded on HCS'
        )
      }
      className={className}
    >
      {decisions.length === 0 ? (
        <EmptyState>{empty ?? 'No decisions yet. The first one lands at the next scheduled buy.'}</EmptyState>
      ) : (
        <ol className={styles.feed}>
          {decisions.map((decision) => (
            <li key={`${decision.id}-${decision.sequence}`} className={styles.feed__item}>
              <div className={styles.feed__meta}>
                <span className={styles.feed__token}>{decision.token}</span>
                <RelativeTime at={decision.at} className={styles.feed__time} />
                {showOwner && decision.owner && <span className={styles.feed__time}>{maskAccount(decision.owner)}</span>}
              </div>
              <div className={styles.feed__body}>
                <p className={styles.feed__verdict}>
                  <span className={clsx(styles.feed__action, styles[`feed__action--${decision.outcome}`])}>
                    {OUTCOME[decision.outcome] ?? decision.outcome}
                  </span>
                  {decision.usd > 0 && <span className="num">{formatUsd(decision.usd)}</span>}
                  {decision.multiplier > 0 && <span className={styles.feed__mult}>{decision.multiplier}× your amount</span>}
                  {decision.amountOut && (
                    <span className={styles.feed__mult}>
                      → <span className="num">{formatAmount(decision.amountOut)}</span> {decision.token}
                    </span>
                  )}
                </p>
                <p className={styles.feed__reason}>{decision.reason}</p>
                <p className={styles.feed__signal}>
                  {decision.sentiment !== null ? (
                    <>
                      News {sentimentLabel(decision.sentiment)} · <span className="num">{decision.sentiment.toFixed(2)}</span>
                      {decision.sentimentReason && ` · ${decision.sentimentReason}`}
                    </>
                  ) : (
                    'No news score'
                  )}
                  {decision.swapTx && (
                    <>
                      {' · '}
                      <a href={txUrl(agent.hashscan, decision.swapTx)} target="_blank" rel="noreferrer" className={styles.feed__link}>
                        Swap on HashScan
                      </a>
                    </>
                  )}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  )
}
