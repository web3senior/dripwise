'use client'

import { useRef } from 'react'
import NativeDialog from '@/components/ui/NativeDialog'
import ToggleSwitch from '@/components/ui/ToggleSwitch'
import Button from '@/components/ui/Button'
import { FREQUENCIES } from '@/lib/plans'
import { formatAmount, formatUsd } from '@/lib/format'
import { accountUrl } from '@/lib/hashscan'
import PlanForm from './PlanForm'
import Panel from './Panel'
import styles from './PlanCard.module.scss'

/**
 * The user's plan and every control over it: pause, edit (amount, frequency, budget, limits) and
 * stop, which cancels the budget so the agent can no longer spend anything.
 */
export default function PlanCard({ plan, agent, tokens, hbarUsd, allowanceHbar, balanceHbar, busy, onToggle, onSave, onStop }) {
  const editRef = useRef(null)
  const stopRef = useRef(null)
  const frequency = FREQUENCIES.find((option) => option.hours === plan.everyHours)?.label ?? `Every ${plan.everyHours} hours`

  return (
    <Panel title="Your plan" aside={plan.active ? 'Running' : 'Paused'}>
      <p className={styles.summary}>
        Buys about <span className="num">{formatUsd(plan.amountUsd)}</span> of {plan.tokens.join(' and ')}, {frequency.toLowerCase()}.
      </p>

      <div className={styles.row}>
        <span>
          <span className={styles.row__label}>Buying on schedule</span>
          <span className={styles.row__hint}>Pausing stops new buys. Your budget stays approved.</span>
        </span>
        <ToggleSwitch checked={plan.active} onChange={() => onToggle(!plan.active)} disabled={busy} aria-label="Buying on schedule" />
      </div>

      <dl className={styles.facts}>
        <div>
          <dt>Budget left</dt>
          <dd>
            <span className="num">{formatUsd(allowanceHbar * hbarUsd)}</span>
            <span className={styles.facts__sub}>
              <span className="num">{formatAmount(allowanceHbar)}</span> HBAR
            </span>
          </dd>
        </div>
        <div>
          <dt>Ask me above</dt>
          <dd className="num">{formatUsd(plan.askAboveUsd)}</dd>
        </div>
        <div>
          <dt>Daily limit</dt>
          <dd className="num">{formatUsd(plan.dailyCapUsd)}</dd>
        </div>
        <div>
          <dt>Spent by</dt>
          <dd>
            {agent.agentAccountId ? (
              <a href={accountUrl(agent.hashscan, agent.agentAccountId)} target="_blank" rel="noreferrer" className="num">
                Dripwise {agent.agentAccountId}
              </a>
            ) : (
              'Dripwise'
            )}
          </dd>
        </div>
      </dl>

      <div className={styles.actions}>
        <Button variant="secondary" onClick={() => editRef.current?.open()} disabled={busy}>
          Edit plan
        </Button>
        <Button variant="quiet" onClick={() => stopRef.current?.open()} disabled={busy}>
          Stop and cancel budget
        </Button>
      </div>

      <NativeDialog ref={editRef} className={styles.dialog} appear="zoom" lightDismiss>
        <h2 className={styles.dialog__title}>Edit your plan</h2>
        <PlanForm
          tokens={tokens}
          initial={plan}
          initialBudgetUsd={allowanceHbar * hbarUsd}
          hbarUsd={hbarUsd}
          balanceHbar={balanceHbar}
          submitLabel="Save changes"
          onCancel={() => editRef.current?.close()}
          onSubmit={(next, budgetUsd) => {
            editRef.current?.close()
            onSave({ ...next, active: plan.active }, budgetUsd)
          }}
        />
      </NativeDialog>

      <NativeDialog ref={stopRef} className={styles.dialog} appear="zoom" lightDismiss>
        <h2 className={styles.dialog__title}>Stop Dripwise?</h2>
        <p className={styles.dialog__text}>
          This cancels your budget, so Dripwise can no longer spend anything from your wallet, and turns your plan off. Everything you
          bought stays in your wallet. You can start again any time.
        </p>
        <div className={styles.dialog__actions}>
          <Button variant="quiet" onClick={() => stopRef.current?.close()}>
            Keep running
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              stopRef.current?.close()
              onStop()
            }}
          >
            Stop and cancel budget
          </Button>
        </div>
      </NativeDialog>
    </Panel>
  )
}
