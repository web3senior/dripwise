'use client'

import { useState } from 'react'
import clsx from 'clsx'
import SegmentedControl from '@/components/ui/SegmentedControl'
import Button from '@/components/ui/Button'
import { LIMITS } from '@/lib/plans'
import { formatUsd } from '@/lib/format'
import { BigAmount, Presets } from './AmountPicker'
import styles from './BuyNowForm.module.scss'

const PRESETS = [10, 25, 50, 100]

const parse = (value) => {
  const number = Number(String(value).replace(/[^0-9.]/g, ''))
  return Number.isFinite(number) ? number : 0
}

/**
 * A one-off buy on top of the schedule: how much and of what. It is paid from the budget the
 * user already approved, so the only signature is the request itself.
 * @param {(buy: {token: string, usd: number}) => void} props.onSubmit
 */
export default function BuyNowForm({ tokens, budgetLeftUsd, onSubmit, onCancel }) {
  const [amount, setAmount] = useState('25')
  const [token, setToken] = useState(tokens[0])
  const usd = parse(amount)
  const overBudget = usd > budgetLeftUsd
  const valid = usd >= LIMITS.minAmountUsd && usd <= LIMITS.maxAmountUsd && !overBudget

  let hint = `From your budget · ${formatUsd(budgetLeftUsd)} left`
  if (budgetLeftUsd < LIMITS.minAmountUsd) hint = 'Your budget is used up. Add more with Edit.'
  else if (overBudget) hint = `Only ${formatUsd(budgetLeftUsd)} left in your budget.`
  else if (usd < LIMITS.minAmountUsd || usd > LIMITS.maxAmountUsd) hint = `${formatUsd(LIMITS.minAmountUsd)} to ${formatUsd(LIMITS.maxAmountUsd)}`

  return (
    <form
      className={styles.form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        if (valid) onSubmit({ token, usd })
      }}
    >
      <BigAmount value={amount} onChange={setAmount} label="Amount to buy now in US dollars" />
      <Presets values={PRESETS} current={usd} onPick={setAmount} />
      {tokens.length > 1 && (
        <SegmentedControl label="Token" fullWidth options={tokens.map((symbol) => ({ value: symbol, label: symbol }))} value={token} onChange={setToken} />
      )}
      <p className={clsx(styles.form__hint, !valid && styles['form__hint--warn'])}>{hint}</p>
      <div className={styles.form__actions}>
        <Button type="button" variant="secondary" size="lg" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="lg" disabled={!valid}>
          Buy {token}
        </Button>
      </div>
    </form>
  )
}
