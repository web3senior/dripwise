import ProgressBar from '@/components/ui/ProgressBar'
import Sparkline from '@/components/ui/Sparkline'
import { formatPercent, formatRelative, formatUsd } from '@/lib/format'
import styles from './AgentOverview.module.scss'

export default function AgentOverview({ agent, performance }) {
  const { budget } = agent
  const gain = performance.value / performance.invested - 1
  const edge = performance.plainAvgPrice / performance.smartAvgPrice - 1

  return (
    <section className={styles.overview} aria-label="Agent overview">
      <div className={styles.stat}>
        <p className={styles.stat__label}>Budget used</p>
        <p className={styles.stat__value}>
          <span className="num">{formatUsd(budget.spent)}</span>
          <span className={styles.stat__of}>
            of <span className="num">{formatUsd(budget.granted)}</span>
          </span>
        </p>
        <ProgressBar value={budget.spent} max={budget.granted} height={4} gradient={false} ariaLabel="Budget used" />
      </div>

      <div className={styles.stat}>
        <p className={styles.stat__label}>Position value</p>
        <p className={styles.stat__value}>
          <span className="num">{formatUsd(performance.value)}</span>
          <span className={gain >= 0 ? styles['stat__delta--up'] : styles['stat__delta--down']}>{formatPercent(gain)}</span>
        </p>
        <Sparkline values={performance.priceSeries} from="var(--text-faint)" to="var(--accent)" className={styles.stat__spark} />
      </div>

      <div className={styles.stat}>
        <p className={styles.stat__label}>Avg buy price vs plain DCA</p>
        <p className={styles.stat__value}>
          <span className="num">{formatUsd(performance.smartAvgPrice)}</span>
          <span className={edge >= 0 ? styles['stat__delta--up'] : styles['stat__delta--down']}>{formatPercent(edge)} better</span>
        </p>
        <p className={styles.stat__note}>
          Plain DCA would have paid <span className="num">{formatUsd(performance.plainAvgPrice)}</span>
        </p>
      </div>

      <div className={styles.stat}>
        <p className={styles.stat__label}>Next buy</p>
        <p className={styles.stat__value}>{formatRelative(agent.nextBuyAt, Date.UTC(2026, 11, 4, 12))}</p>
        <p className={styles.stat__note}>Every {agent.cadenceHours} hours · cap {formatUsd(budget.dailyCap)}/day</p>
      </div>
    </section>
  )
}
