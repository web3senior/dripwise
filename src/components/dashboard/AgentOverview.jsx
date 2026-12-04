import ProgressBar from '@/components/ui/ProgressBar'
import Sparkline from '@/components/ui/Sparkline'
import RelativeTime from '@/components/ui/RelativeTime'
import { FREQUENCIES } from '@/lib/plans'
import { formatAmount, formatUsd } from '@/lib/format'
import styles from './AgentOverview.module.scss'

const HOUR = 3600 * 1000

/** One user's agent at a glance: budget, what they own now, what it cost, when it buys next. */
export default function AgentOverview({ plan, ledger, hbarUsd, allowanceHbar }) {
  const { totals } = ledger
  const leftUsd = allowanceHbar * hbarUsd
  const grantedUsd = totals.spentUsd + leftUsd
  const series = ledger.prices[plan.tokens[0]] ?? []
  const received = Object.entries(totals.received)
  const frequency = FREQUENCIES.find((option) => option.hours === plan.everyHours)?.label ?? `Every ${plan.everyHours} hours`
  const nextAt = (ledger.lastDecisionAt ?? plan.savedAt ?? 0) + plan.everyHours * HOUR

  return (
    <section className={styles.overview} aria-label="Your agent at a glance">
      <div className={styles.stat}>
        <p className={styles.stat__label}>Budget used</p>
        <p className={styles.stat__value}>
          <span className="num">{formatUsd(totals.spentUsd)}</span>
          <span className={styles.stat__of}>
            of <span className="num">{formatUsd(grantedUsd)}</span>
          </span>
        </p>
        <ProgressBar value={totals.spentUsd} max={grantedUsd || 1} height={4} gradient={false} ariaLabel="Budget used" />
        <p className={styles.stat__note}>
          <span className="num">{formatUsd(leftUsd)}</span> left · <span className="num">{formatAmount(allowanceHbar)}</span> HBAR
        </p>
      </div>

      <div className={styles.stat}>
        <p className={styles.stat__label}>You own</p>
        <p className={styles.stat__value}>
          {received.length ? (
            received.map(([symbol, units]) => (
              <span key={symbol}>
                <span className="num">{formatAmount(units)}</span> <span className={styles.stat__unit}>{symbol}</span>
              </span>
            ))
          ) : (
            <span className="num">0</span>
          )}
        </p>
        {series.length > 1 && <Sparkline values={series} from="var(--text-faint)" to="var(--accent)" className={styles.stat__spark} />}
        <p className={styles.stat__note}>
          {totals.buys} {totals.buys === 1 ? 'buy' : 'buys'} · {totals.skips} {totals.skips === 1 ? 'skip' : 'skips'}
        </p>
      </div>

      <div className={styles.stat}>
        <p className={styles.stat__label}>Cost to run</p>
        <p className={styles.stat__value}>
          <span className="num">{formatUsd(totals.costsUsd)}</span>
        </p>
        <p className={styles.stat__note}>AI and network fees, paid by Dripwise</p>
      </div>

      <div className={styles.stat}>
        <p className={styles.stat__label}>Next buy</p>
        <p className={styles.stat__value}>{plan.active ? <RelativeTime at={nextAt} future /> : 'Paused'}</p>
        <p className={styles.stat__note}>
          {frequency} · about <span className="num">{formatUsd(plan.amountUsd)}</span>
        </p>
      </div>
    </section>
  )
}
