'use client'

import { useId, useState } from 'react'
import clsx from 'clsx'
import { CheckIcon } from '@phosphor-icons/react'
import SegmentedControl from '@/components/ui/SegmentedControl'
import TextField from '@/components/ui/TextField'
import Button from '@/components/ui/Button'
import { AMOUNT_PRESETS, FREQUENCIES, LIMITS } from '@/lib/plans'
import { formatAmount, formatUsd } from '@/lib/format'
import styles from './PlanForm.module.scss'

const HOURS_PER_MONTH = 24 * 30

const parse = (value) => {
  const number = Number(String(value).replace(/[^0-9.]/g, ''))
  return Number.isFinite(number) ? number : 0
}

/**
 * The whole plan on one screen, in plain words: what to buy, how much, how often and the most it
 * may spend. Limits sit folded under "Safety limits" with sensible defaults, so a first-time user
 * only has to make three choices.
 * @param {Object} props
 * @param {{symbol: string, name: string}[]} props.tokens
 * @param {object} props.initial Plan values to start from
 * @param {number} props.initialBudgetUsd
 * @param {number} props.hbarUsd
 * @param {number|null} props.balanceHbar The wallet's balance, to warn before asking for more
 * @param {string} props.submitLabel
 * @param {(plan: object, budgetUsd: number) => void} props.onSubmit
 * @param {() => void} [props.onCancel]
 */
export default function PlanForm({ tokens, initial, initialBudgetUsd, hbarUsd, balanceHbar, submitLabel, onSubmit, onCancel }) {
  const id = useId()
  const [selected, setSelected] = useState(initial.tokens)
  const [amount, setAmount] = useState(String(initial.amountUsd))
  const [everyHours, setEveryHours] = useState(initial.everyHours)
  const [budget, setBudget] = useState(String(Math.round(initialBudgetUsd)))
  const [askAbove, setAskAbove] = useState(String(initial.askAboveUsd))
  const [dailyCap, setDailyCap] = useState(String(initial.dailyCapUsd))

  const amountUsd = parse(amount)
  const budgetUsd = parse(budget)
  const budgetHbar = hbarUsd ? budgetUsd / hbarUsd : 0
  const buysPerMonth = HOURS_PER_MONTH / everyHours
  const buysCovered = amountUsd ? Math.floor(budgetUsd / amountUsd) : 0

  const errors = {
    tokens: selected.length ? null : 'Pick at least one token.',
    amount: amountUsd >= LIMITS.minAmountUsd && amountUsd <= LIMITS.maxAmountUsd ? null : `Between ${formatUsd(LIMITS.minAmountUsd)} and ${formatUsd(LIMITS.maxAmountUsd)}.`,
    budget: budgetUsd >= amountUsd ? null : 'Enough for at least one buy.',
    balance: balanceHbar !== null && budgetHbar > balanceHbar ? `Your wallet holds ${formatAmount(balanceHbar)} HBAR. Buys past that will be skipped until you top up.` : null,
  }
  const valid = !errors.tokens && !errors.amount && !errors.budget

  const toggleToken = (symbol) =>
    setSelected((current) => (current.includes(symbol) ? current.filter((item) => item !== symbol) : [...current, symbol]))

  const submit = (event) => {
    event.preventDefault()
    if (!valid) return
    const cap = Math.max(parse(dailyCap), amountUsd)
    onSubmit(
      {
        tokens: selected,
        amountUsd,
        everyHours,
        askAboveUsd: Math.min(Math.max(parse(askAbove), LIMITS.minAmountUsd), cap),
        dailyCapUsd: cap,
        active: true,
      },
      budgetUsd,
    )
  }

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <fieldset className={styles.form__group}>
        <legend className={styles.form__label}>What to buy</legend>
        <div className={styles.tokens}>
          {tokens.map((token) => {
            const on = selected.includes(token.symbol)
            return (
              <label key={token.symbol} className={clsx(styles.token, on && styles['token--on'])}>
                <input type="checkbox" checked={on} onChange={() => toggleToken(token.symbol)} className={styles.token__input} />
                <span className={styles.token__check} aria-hidden="true">
                  {on && <CheckIcon size={12} weight="bold" />}
                </span>
                <span className={styles.token__symbol}>{token.symbol}</span>
                <span className={styles.token__name}>{token.name}</span>
              </label>
            )
          })}
        </div>
        {errors.tokens && <p className={styles.form__error}>{errors.tokens}</p>}
      </fieldset>

      <div className={styles.form__group}>
        <TextField
          label="Amount per buy"
          inputMode="decimal"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          trailing="USD"
          error={errors.amount}
          hint="Dripwise buys up to 3× this on dips and less on spikes."
        />
        <div className={styles.presets} role="group" aria-label="Common amounts">
          {AMOUNT_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              className={clsx(styles.preset, amountUsd === preset && styles['preset--on'])}
              onClick={() => setAmount(String(preset))}
              aria-pressed={amountUsd === preset}
            >
              ${preset}
            </button>
          ))}
        </div>
      </div>

      <div className={styles.form__group}>
        <span className={styles.form__label} id={`${id}-often`}>
          How often
        </span>
        <SegmentedControl
          label="How often"
          options={FREQUENCIES.map((option) => ({ value: String(option.hours), label: option.label }))}
          value={String(everyHours)}
          onChange={(value) => setEveryHours(Number(value))}
        />
      </div>

      <div className={styles.form__group}>
        <TextField
          label="Budget"
          inputMode="decimal"
          value={budget}
          onChange={(event) => setBudget(event.target.value)}
          trailing="USD"
          error={errors.budget}
          hint={
            <>
              The most Dripwise may spend from your wallet, about <span className="num">{formatAmount(budgetHbar)}</span> HBAR. That covers
              about {buysCovered} {buysCovered === 1 ? 'buy' : 'buys'}
              {buysPerMonth >= 1 && buysCovered > 0 ? `, around ${Math.max(1, Math.round((buysCovered / buysPerMonth) * 4))} weeks` : ''}. Your
              HBAR stays in your wallet until each buy.
            </>
          }
        />
        {errors.balance && <p className={styles.form__warn}>{errors.balance}</p>}
      </div>

      <details className={styles.limits}>
        <summary className={styles.limits__summary}>
          Safety limits
          <span className={styles.limits__current}>
            Ask me above {formatUsd(parse(askAbove))} · at most {formatUsd(parse(dailyCap))} a day
          </span>
        </summary>
        <div className={styles.limits__fields}>
          <TextField
            label="Ask me before buys over"
            inputMode="decimal"
            value={askAbove}
            onChange={(event) => setAskAbove(event.target.value)}
            trailing="USD"
            hint="Bigger buys wait for your signature here."
          />
          <TextField
            label="Never spend more than"
            inputMode="decimal"
            value={dailyCap}
            onChange={(event) => setDailyCap(event.target.value)}
            trailing="USD / day"
          />
        </div>
      </details>

      <div className={styles.form__actions}>
        {onCancel && (
          <Button variant="quiet" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" size="lg" disabled={!valid}>
          {submitLabel}
        </Button>
      </div>
    </form>
  )
}
