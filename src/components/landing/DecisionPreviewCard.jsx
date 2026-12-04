import Sparkline from '@/components/ui/Sparkline'
import { exampleDecision } from '@/lib/preview'
import { formatUsd } from '@/lib/format'
import styles from './DecisionPreviewCard.module.scss'

const SIZES = [
  { label: 'Skip', value: 0 },
  { label: '0.5×', value: 0.5 },
  { label: '1×', value: 1 },
  { label: '1.5×', value: 1.5 },
  { label: '2×', value: 2 },
]

// The hero's illustration: one example decision, drawn from the same preview data the
// dashboard uses and labelled as an example.
export default function DecisionPreviewCard() {
  const decision = exampleDecision
  const prices = decision.prices

  return (
    <figure className={styles.card}>
      <header className={styles.card__head}>
        <span className={styles.card__token}>{decision.token}</span>
        <span className={styles.card__tag}>Example decision</span>
      </header>

      <div className={styles.card__price}>
        <span className="num">{formatUsd(prices.at(-1))}</span>
        <span className={styles.card__delta}>{(decision.deviation * 100).toFixed(1)}% vs recent mean</span>
      </div>
      <Sparkline values={prices} from="var(--text-faint)" to="var(--accent)" className={styles.card__spark} />

      <dl className={styles.card__signals}>
        <div>
          <dt>Volatility</dt>
          <dd>Low</dd>
        </div>
        <div>
          <dt>News</dt>
          <dd>Neutral · +0.2</dd>
        </div>
        <div>
          <dt>Budget left</dt>
          <dd className="num">{formatUsd(decision.budgetLeftUsd)}</dd>
        </div>
      </dl>

      <div className={styles.card__scale} role="img" aria-label={`Size chosen: ${decision.multiplier}× base`}>
        {SIZES.map((size) => (
          <span key={size.label} className={size.value === decision.multiplier ? styles['card__step--active'] : styles.card__step}>
            {size.label}
          </span>
        ))}
      </div>

      <figcaption className={styles.card__reason}>
        <span className={styles.card__verdict}>
          Buy <span className="num">{formatUsd(decision.usd)}</span>
        </span>
        {decision.reason}
      </figcaption>
    </figure>
  )
}
