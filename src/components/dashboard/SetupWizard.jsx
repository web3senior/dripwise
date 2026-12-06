'use client'

import { useState } from 'react'
import clsx from 'clsx'
import { ArrowLeftIcon, CheckIcon } from '@phosphor-icons/react'
import { Rise } from 'cube-motion/react'
import SegmentedControl from '@/components/ui/SegmentedControl'
import TextField from '@/components/ui/TextField'
import Button from '@/components/ui/Button'
import { AMOUNT_PRESETS, FREQUENCIES, LIMITS, defaultPlan } from '@/lib/plans'
import { formatAmount, formatUsd } from '@/lib/format'
import { BigAmount, Presets } from './AmountPicker'
import styles from './SetupWizard.module.scss'

const BUDGET_PRESETS = [100, 300, 1000]
const HOURS_PER_WEEK = 168
// Short enough for four segments on a phone-width track
const SHORT = { 6: '6 hrs', 12: '12 hrs', 24: 'Daily', 168: 'Weekly' }

const parse = (value) => {
  const number = Number(String(value).replace(/[^0-9.]/g, ''))
  return Number.isFinite(number) ? number : 0
}

/**
 * First-run setup as three short screens, one question each: how much, what and how often, and
 * the budget. Safety limits keep their defaults unless opened.
 * @param {(plan: object, budgetUsd: number) => void} props.onSubmit
 */
export default function SetupWizard({ tokens, funding, balanceUsd, onSubmit }) {
  const initial = defaultPlan(tokens.map((token) => token.symbol))
  const [step, setStep] = useState(0)
  const [amount, setAmount] = useState(String(initial.amountUsd))
  const [selected, setSelected] = useState(initial.tokens)
  const [everyHours, setEveryHours] = useState(initial.everyHours)
  const [budget, setBudget] = useState('300')
  const [askAbove, setAskAbove] = useState(String(initial.askAboveUsd))
  const [dailyCap, setDailyCap] = useState(String(initial.dailyCapUsd))

  const amountUsd = parse(amount)
  const budgetUsd = parse(budget)
  const buys = amountUsd ? Math.floor(budgetUsd / amountUsd) : 0
  const weeks = Math.max(1, Math.round((buys * everyHours) / HOURS_PER_WEEK))
  const frequency = FREQUENCIES.find((option) => option.hours === everyHours)?.label.toLowerCase()

  const stepValid = [
    amountUsd >= LIMITS.minAmountUsd && amountUsd <= LIMITS.maxAmountUsd,
    selected.length > 0,
    budgetUsd >= amountUsd,
  ]
  const lowBalance = balanceUsd !== null && budgetUsd > balanceUsd

  const toggleToken = (symbol) =>
    setSelected((current) => (current.includes(symbol) ? current.filter((item) => item !== symbol) : [...current, symbol]))

  const next = (event) => {
    event.preventDefault()
    if (!stepValid[step]) return
    if (step < 2) {
      setStep(step + 1)
      return
    }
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
    <form className={styles.wizard} onSubmit={next} noValidate>
      <div className={styles.wizard__bar}>
        <button
          type="button"
          className={styles.wizard__back}
          onClick={() => setStep(step - 1)}
          disabled={step === 0}
          aria-label="Back"
        >
          <ArrowLeftIcon size={18} aria-hidden="true" />
        </button>
        <ol className={styles.dots} aria-label={`Step ${step + 1} of 3`}>
          {[0, 1, 2].map((index) => (
            <li key={index} className={clsx(styles.dots__dot, index <= step && styles['dots__dot--on'])} />
          ))}
        </ol>
        <span className={styles.wizard__spacer} aria-hidden="true" />
      </div>

      <Rise key={step} className={styles.wizard__screen}>
        {step === 0 && (
          <>
            <h2 className={styles.wizard__title}>Each buy</h2>
            <BigAmount value={amount} onChange={setAmount} label="Amount per buy in US dollars" />
            <Presets values={AMOUNT_PRESETS} current={amountUsd} onPick={setAmount} />
            <p className={styles.wizard__hint}>
              {stepValid[0] ? 'More on dips, less on spikes.' : `${formatUsd(LIMITS.minAmountUsd)} to ${formatUsd(LIMITS.maxAmountUsd)}`}
            </p>
          </>
        )}

        {step === 1 && (
          <>
            <h2 className={styles.wizard__title}>Buy</h2>
            <div className={styles.tokens}>
              {tokens.map((token) => {
                const on = selected.includes(token.symbol)
                return (
                  <label key={token.symbol} className={clsx(styles.token, on && styles['token--on'])}>
                    <input type="checkbox" checked={on} onChange={() => toggleToken(token.symbol)} className={styles.token__input} />
                    <span className={styles.token__badge} aria-hidden="true">
                      {token.symbol.slice(0, 1)}
                    </span>
                    <span className={styles.token__text}>
                      <span className={styles.token__symbol}>{token.symbol}</span>
                      <span className={styles.token__name}>{token.name}</span>
                    </span>
                    <span className={styles.token__check} aria-hidden="true">
                      {on && <CheckIcon size={12} weight="bold" />}
                    </span>
                  </label>
                )
              })}
            </div>
            <SegmentedControl
              label="How often"
              fullWidth
              options={FREQUENCIES.map((option) => ({ value: String(option.hours), label: SHORT[option.hours] ?? option.label }))}
              value={String(everyHours)}
              onChange={(value) => setEveryHours(Number(value))}
            />
          </>
        )}

        {step === 2 && (
          <>
            <h2 className={styles.wizard__title}>Budget in {funding.symbol}</h2>
            <BigAmount value={budget} onChange={setBudget} label="Total budget in US dollars" />
            <Presets values={BUDGET_PRESETS} current={budgetUsd} onPick={setBudget} />
            <p className={clsx(styles.wizard__hint, lowBalance && styles['wizard__hint--warn'])}>
              {!stepValid[2]
                ? 'Enough for one buy at least.'
                : lowBalance
                  ? `Your wallet holds ${formatAmount(balanceUsd)} ${funding.symbol}.`
                  : `${formatUsd(amountUsd)} of ${selected.join(' + ')}, ${frequency} · about ${weeks} ${weeks === 1 ? 'week' : 'weeks'}`}
            </p>
            <details className={styles.limits}>
              <summary className={styles.limits__summary}>Limits</summary>
              <div className={styles.limits__fields}>
                <TextField label="Ask me above" inputMode="decimal" value={askAbove} onChange={(event) => setAskAbove(event.target.value)} trailing="USD" />
                <TextField label="Max per day" inputMode="decimal" value={dailyCap} onChange={(event) => setDailyCap(event.target.value)} trailing="USD" />
              </div>
            </details>
          </>
        )}
      </Rise>

      <Button type="submit" size="lg" className={styles.wizard__go} disabled={!stepValid[step]}>
        {step < 2 ? 'Continue' : 'Start'}
      </Button>
    </form>
  )
}
