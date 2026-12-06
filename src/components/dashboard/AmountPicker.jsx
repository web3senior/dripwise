import clsx from 'clsx'
import { formatAmount } from '@/lib/format'
import styles from './AmountPicker.module.scss'

/** A dollar figure typed straight into the screen, the way a payments app takes an amount. */
export function BigAmount({ value, onChange, label }) {
  return (
    <label className={styles.amount}>
      <span className={styles.amount__currency}>$</span>
      <input
        className={clsx('num', styles.amount__input)}
        inputMode="decimal"
        value={value}
        onChange={(event) => onChange(event.target.value.replace(/[^0-9.]/g, ''))}
        onFocus={(event) => event.target.select()}
        aria-label={label}
        // Geist Mono is fixed-width, so the box can hug the digits
        style={{ inlineSize: `${Math.max(1, value.length) + 0.25}ch` }}
      />
    </label>
  )
}

export function Presets({ values, current, onPick }) {
  return (
    <div className={styles.presets} role="group" aria-label="Quick amounts">
      {values.map((preset) => (
        <button
          key={preset}
          type="button"
          className={clsx('num', styles.preset, current === preset && styles['preset--on'])}
          aria-pressed={current === preset}
          onClick={() => onPick(String(preset))}
        >
          ${formatAmount(preset)}
        </button>
      ))}
    </div>
  )
}
