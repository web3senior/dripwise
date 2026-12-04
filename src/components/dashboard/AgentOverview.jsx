import ProgressBar from '@/components/ui/ProgressBar'
import Sparkline from '@/components/ui/Sparkline'
import RelativeTime from '@/components/ui/RelativeTime'
import { formatAmount, formatUsd } from '@/lib/format'
import styles from './AgentOverview.module.scss'

const HOUR = 3600 * 1000

export default function AgentOverview({ data }) {
  const { agent, ledger, hbarUsd, allowanceLeftHbar } = data
  const { totals } = ledger
  const allowanceLeftUsd = allowanceLeftHbar * hbarUsd
  const grantedUsd = totals.spentUsd + allowanceLeftUsd
  const firstToken = agent.tokens[0]?.symbol
  const series = ledger.prices[firstToken] ?? []
  const received = Object.entries(totals.received)

  return (
    <section className={styles.overview} aria-label="Agent overview">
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
          <span className="num">{formatAmount(allowanceLeftHbar)}</span> HBAR allowance left
        </p>
      </div>

      <div className={styles.stat}>
        <p className={styles.stat__label}>Bought</p>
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
        <p className={styles.stat__note}>
          AI <span className="num">{formatUsd(totals.aiUsd)}</span> · network fees <span className="num">{formatAmount(totals.feesHbar)}</span> HBAR
        </p>
      </div>

      <div className={styles.stat}>
        <p className={styles.stat__label}>Next buy</p>
        <p className={styles.stat__value}>
          {ledger.lastDecisionAt ? <RelativeTime at={ledger.lastDecisionAt + agent.cadenceHours * HOUR} future /> : 'At the first cycle'}
        </p>
        <p className={styles.stat__note}>
          Every {agent.cadenceHours} hours · cap {formatUsd(agent.dailyCapUsd)}/day
        </p>
      </div>
    </section>
  )
}
