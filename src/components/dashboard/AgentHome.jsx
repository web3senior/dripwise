'use client'

import { useRef } from 'react'
import clsx from 'clsx'
import { LightningIcon, PauseIcon, PencilSimpleIcon, PlayIcon, StopIcon } from '@phosphor-icons/react'
import NativeDialog from '@/components/ui/NativeDialog'
import ProgressBar from '@/components/ui/ProgressBar'
import RelativeTime from '@/components/ui/RelativeTime'
import Button from '@/components/ui/Button'
import { formatAmount, formatUsd } from '@/lib/format'
import BuyNowForm from './BuyNowForm'
import PlanForm from './PlanForm'
import styles from './AgentHome.module.scss'

const HOUR = 3600 * 1000

function Action({ icon: Icon, label, tone, onClick }) {
  return (
    <button type="button" className={clsx(styles.action, tone && styles[`action--${tone}`])} onClick={onClick}>
      <span className={styles.action__icon}>
        <Icon size={22} weight="fill" aria-hidden="true" />
      </span>
      {label}
    </button>
  )
}

/**
 * The running agent as an app home screen: its state, one big number, the budget left and three
 * actions. Everything else (the reasons behind each buy) lives in the activity list below.
 */
export default function AgentHome({ plan, ledger, tokens, funding, budgetLeftUsd, balanceUsd, onToggle, onSave, onStop, onBuyNow }) {
  const buyRef = useRef(null)
  const editRef = useRef(null)
  const stopRef = useRef(null)
  const { totals } = ledger
  const leftUsd = budgetLeftUsd
  const grantedUsd = totals.spentUsd + leftUsd
  const held = Object.entries(totals.received)
  const nextAt = (ledger.lastDecisionAt ?? plan.savedAt ?? 0) + plan.everyHours * HOUR

  return (
    <section className={styles.home} aria-label="Your agent">
      <p className={clsx(styles.status, !plan.active && styles['status--paused'])}>
        <span className={styles.status__dot} aria-hidden="true" />
        {plan.active ? (
          <span>
            Next buy <RelativeTime at={nextAt} future />
          </span>
        ) : (
          'Paused'
        )}
      </p>

      <div className={styles.hero}>
        <p className={clsx('num', styles.hero__value)}>{formatUsd(totals.spentUsd)}</p>
        <p className={styles.hero__label}>
          {held.length
            ? held.map(([symbol, units], index) => (
                <span key={symbol}>
                  {index > 0 && ' · '}
                  <span className="num">{formatAmount(units)}</span> {symbol}
                </span>
              ))
            : `Buying ${plan.tokens.join(' + ')}`}
        </p>
      </div>

      <div className={styles.budget}>
        <ProgressBar value={totals.spentUsd} max={grantedUsd || 1} height={6} gradient={false} ariaLabel="Budget used" />
        <p className={styles.budget__text}>
          <span>
            <span className="num">{formatUsd(leftUsd)}</span> left
          </span>
          <span>
            <span className="num">{formatUsd(plan.amountUsd)}</span> per buy
          </span>
        </p>
      </div>

      <div className={styles.actions}>
        <Action icon={LightningIcon} label="Buy now" tone="buy" onClick={() => buyRef.current?.open()} />
        {plan.active ? (
          <Action icon={PauseIcon} label="Pause" onClick={() => onToggle(false)} />
        ) : (
          <Action icon={PlayIcon} label="Resume" onClick={() => onToggle(true)} />
        )}
        <Action icon={PencilSimpleIcon} label="Edit" onClick={() => editRef.current?.open()} />
        <Action icon={StopIcon} label="Stop" tone="stop" onClick={() => stopRef.current?.open()} />
      </div>

      <NativeDialog ref={buyRef} className={styles.dialog} appear="zoom" lightDismiss>
        <h2 className={styles.dialog__title}>Buy now</h2>
        <BuyNowForm
          tokens={plan.tokens}
          budgetLeftUsd={leftUsd}
          onCancel={() => buyRef.current?.close()}
          onSubmit={(buy) => {
            buyRef.current?.close()
            onBuyNow(buy)
          }}
        />
      </NativeDialog>

      <NativeDialog ref={editRef} className={styles.dialog} appear="zoom" lightDismiss>
        <h2 className={styles.dialog__title}>Edit plan</h2>
        <PlanForm
          tokens={tokens}
          initial={plan}
          initialBudgetUsd={leftUsd}
          funding={funding}
          balanceUsd={balanceUsd}
          submitLabel="Save"
          onCancel={() => editRef.current?.close()}
          onSubmit={(next, budgetUsd) => {
            editRef.current?.close()
            onSave({ ...next, active: plan.active }, budgetUsd)
          }}
        />
      </NativeDialog>

      <NativeDialog ref={stopRef} className={styles.dialog} appear="zoom" lightDismiss>
        <h2 className={styles.dialog__title}>Stop Dripwise?</h2>
        <p className={styles.dialog__text}>Your {funding.symbol} budget is cancelled. What you bought stays in your wallet.</p>
        <div className={styles.dialog__actions}>
          <Button variant="secondary" size="lg" onClick={() => stopRef.current?.close()}>
            Keep going
          </Button>
          <Button
            variant="danger"
            size="lg"
            onClick={() => {
              stopRef.current?.close()
              onStop()
            }}
          >
            Stop
          </Button>
        </div>
      </NativeDialog>
    </section>
  )
}
