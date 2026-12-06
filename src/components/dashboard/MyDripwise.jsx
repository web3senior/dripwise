'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowsClockwiseIcon } from '@phosphor-icons/react'
import Button from '@/components/ui/Button'
import { ContentSpinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import { useWallet } from '@/components/wallet/WalletProvider'
import { formatAmount, formatUsd } from '@/lib/format'
import { buildLedger } from '@/lib/ledgerModel'
import { PREVIEW_ACCOUNT } from '@/lib/preview'
import { useAgentActions } from './useAgentActions'
import AgentHome from './AgentHome'
import ApprovalQueue from './ApprovalQueue'
import DecisionFeed from './DecisionFeed'
import Panel from './Panel'
import SetupWizard from './SetupWizard'
import StartFlow from './StartFlow'
import styles from './MyDripwise.module.scss'

const MIRROR_LAG_MS = 6000
// While a buy-now waits for the agent, check back this often so it turns into a buy on its own
const PENDING_POLL_MS = 10_000
const PLAN_FIELDS = ['amountUsd', 'everyHours', 'askAboveUsd', 'dailyCapUsd', 'active']

const samePlan = (a, b) =>
  Boolean(a && b) && PLAN_FIELDS.every((field) => a[field] === b[field]) && [...a.tokens].sort().join() === [...b.tokens].sort().join()

/**
 * The connected user's whole Dripwise, decided by what their wallet already has:
 *   not connected → connect · no plan → set one up · plan → overview, decisions and controls.
 * In the preview (no live agent on this server) a sample wallet walks the same flow and every
 * signature succeeds without sending anything.
 */
export default function MyDripwise({ agent, hbarUsd, demo, note, previewMessages }) {
  const wallet = useWallet()
  const actions = useAgentActions({ agent, demo })
  const flowRef = useRef(null)
  const refreshTimer = useRef(null)
  const [demoConnected, setDemoConnected] = useState(false)
  // Both are tagged with the wallet they belong to, so switching wallets never shows stale data
  const [loaded, setAccount] = useState(null)
  const [failure, setFailure] = useState(null)
  const [flowTitle, setFlowTitle] = useState('')
  // A ref, not state: the checklist calls back from the render it started in
  const afterFlow = useRef(null)

  const accountId = demo ? (demoConnected ? PREVIEW_ACCOUNT : null) : wallet.accountId
  const account = loaded?.accountId === accountId ? loaded : null
  const loadError = failure?.accountId === accountId ? failure.message : null

  const fetchAccount = useCallback(async (id) => {
    const response = await fetch(`/api/account?id=${encodeURIComponent(id)}`, { cache: 'no-store' })
    const data = await response.json()
    if (!response.ok) throw new Error(data.error || 'Could not load your account')
    return data
  }, [])

  const refresh = useCallback(() => {
    if (demo || !accountId) return
    fetchAccount(accountId)
      .then((data) => {
        setAccount(data)
        setFailure(null)
      })
      .catch((error) => setFailure({ accountId, message: error.message }))
  }, [accountId, demo, fetchAccount])

  useEffect(() => {
    if (demo || !accountId) return
    let cancelled = false
    fetchAccount(accountId)
      .then((data) => {
        if (cancelled) return
        setAccount(data)
        setFailure(null)
      })
      .catch((error) => !cancelled && setFailure({ accountId, message: error.message }))
    return () => {
      cancelled = true
    }
  }, [accountId, demo, fetchAccount])

  useEffect(() => () => clearTimeout(refreshTimer.current), [])

  const waiting = !demo && Boolean(account?.pendingBuys?.length)
  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(refresh, PENDING_POLL_MS)
    return () => clearInterval(timer)
  }, [waiting, refresh])

  const connect = async () => {
    if (demo) {
      setAccount({ accountId: PREVIEW_ACCOUNT, plan: null, ledger: buildLedger([]), budgetLeftUsd: 0, balanceUsd: 1000, associated: {} })
      setDemoConnected(true)
      return
    }
    try {
      await wallet.connect()
    } catch (error) {
      toast(error.message || 'Could not connect your wallet', 'error')
    }
  }

  const disconnect = () => (demo ? setDemoConnected(false) : wallet.disconnect())

  /** Run wallet steps in the checklist, then apply what they changed before the mirror catches up */
  const runFlow = (title, steps, apply) => {
    if (!steps.length) {
      toast('Nothing changed', 'info')
      return
    }
    setFlowTitle(title)
    afterFlow.current = apply
    flowRef.current?.start(steps)
  }

  const onFlowDone = () => {
    const apply = afterFlow.current
    if (apply) setAccount((current) => apply(current))
    clearTimeout(refreshTimer.current)
    refreshTimer.current = setTimeout(refresh, MIRROR_LAG_MS)
  }

  // Cancelled while the wallet was still asking: a late approval still goes out, so look again soon
  const onFlowAbort = () => {
    toast('Stopped waiting. If you already approved in your wallet, it shows up here shortly.', 'info')
    clearTimeout(refreshTimer.current)
    refreshTimer.current = setTimeout(refresh, MIRROR_LAG_MS * 2)
  }

  const planSteps = (plan, budgetUsd) => {
    const steps = []
    if (Math.abs(budgetUsd - account.budgetLeftUsd) >= 0.01) {
      steps.push({
        key: 'budget',
        title: `Approve a ${formatUsd(budgetUsd)} budget`,
        hint: `Lets Dripwise spend up to ${formatAmount(budgetUsd)} ${agent.funding.symbol} from your wallet, one buy at a time. You can cancel it any time.`,
        run: () => actions.setBudget(budgetUsd),
      })
    }
    // HBAR needs no association; a token does, so its buys can arrive
    const missing = agent.tokens.filter((token) => !token.native && plan.tokens.includes(token.symbol) && !account.associated[token.symbol])
    if (missing.length) {
      steps.push({
        key: 'tokens',
        title: `Turn on ${missing.map((token) => token.symbol).join(' and ')} in your wallet`,
        hint: 'Hedera wallets accept each token once, so your buys can arrive.',
        run: () => actions.enableTokens(missing.map((token) => token.tokenId)),
      })
    }
    if (!samePlan(plan, account.plan)) {
      steps.push({
        key: 'plan',
        title: 'Save your plan',
        hint: 'A short public note, paid by your wallet (under $0.001), that tells Dripwise what to buy.',
        run: () => actions.savePlan(plan),
      })
    }
    const apply = (current) => ({
      ...current,
      plan: { ...plan, owner: current.accountId, savedAt: current.plan?.savedAt ?? Date.now() },
      budgetLeftUsd: budgetUsd,
      associated: { ...current.associated, ...Object.fromEntries(plan.tokens.map((symbol) => [symbol, true])) },
      // The preview fills in a sample history so the running view has something to show
      ledger: demo && !current.plan ? buildLedger(previewMessages, { hbarUsd }) : current.ledger,
    })
    return { steps, apply }
  }

  const savePlan = (title, plan, budgetUsd) => {
    const { steps, apply } = planSteps(plan, budgetUsd)
    runFlow(title, steps, apply)
  }

  const togglePlan = (active) =>
    runFlow(active ? 'Resume Dripwise' : 'Pause Dripwise', [
      { key: 'plan', title: active ? 'Resume your plan' : 'Pause your plan', hint: 'A short public note, paid by your wallet.', run: () => actions.savePlan({ ...account.plan, active }) },
    ], (current) => ({ ...current, plan: { ...current.plan, active } }))

  const stop = () =>
    runFlow(
      'Stop Dripwise',
      [
        { key: 'budget', title: 'Cancel your budget', hint: 'Dripwise can no longer spend anything from your wallet.', run: () => actions.setBudget(0) },
        { key: 'plan', title: 'Turn off your plan', hint: 'A short public note, paid by your wallet.', run: () => actions.savePlan({ ...account.plan, active: false }) },
      ],
      (current) => ({ ...current, budgetLeftUsd: 0, plan: { ...current.plan, active: false } }),
    )

  const buyNow = ({ token, usd }) =>
    runFlow(
      'Buy now',
      [
        {
          key: 'buy',
          title: `Buy ${formatUsd(usd)} of ${token}`,
          hint: `A short public note, paid by your wallet, that asks Dripwise to buy now from your ${agent.funding.symbol} budget.`,
          run: () => actions.buyNow({ token, usd }),
        },
      ],
      (current) => {
        if (!demo) return { ...current, pendingBuys: [...(current.pendingBuys ?? []), { token, usd, sequence: `local-${Date.now()}`, at: Date.now() }] }
        // The preview has no agent to answer, so the buy lands at once at the sample price
        const price = current.ledger.prices[token]?.at(-1) ?? hbarUsd ?? 0.05
        const amountOut = Math.round((usd / price) * 100) / 100
        const row = { id: `buy-${Date.now()}`, at: Date.now(), token, outcome: 'execute', usd, multiplier: 1, manual: true, reason: `You asked for ${usd} USD of ${token} now.`, amountOut, news: null, sentiment: null }
        const { totals } = current.ledger
        return {
          ...current,
          budgetLeftUsd: Math.max(0, current.budgetLeftUsd - usd),
          ledger: {
            ...current.ledger,
            decisions: [row, ...current.ledger.decisions],
            totals: { ...totals, spentUsd: totals.spentUsd + usd, buys: totals.buys + 1, received: { ...totals.received, [token]: (totals.received[token] ?? 0) + amountOut } },
          },
        }
      },
    )

  let body
  if (!accountId) {
    body = (
      <section className={styles.connect}>
        <svg className={styles.connect__drop} viewBox="0 0 16 20" aria-hidden="true">
          <path d="M8 1.5C8 1.5 2 8.6 2 12.6A6 6 0 0 0 14 12.6C14 8.6 8 1.5 8 1.5Z" />
        </svg>
        <h2 className={styles.connect__title}>Buy crypto, a little at a time</h2>
        <p className={styles.connect__text}>More on dips. Less on spikes. Stop any time.</p>
        <Button size="lg" className={styles.connect__go} onClick={connect} disabled={!demo && (!wallet.configured || wallet.status === 'connecting')}>
          {wallet.status === 'connecting' ? 'Connecting…' : demo ? 'Try it' : 'Connect wallet'}
        </Button>
        {!demo && !wallet.configured && <p className={styles.connect__note}>Wallet connection is not set up on this server yet.</p>}
      </section>
    )
  } else if (loadError) {
    body = (
      <Panel title="Could not load your account">
        <p className={styles.muted}>{loadError}</p>
        <div>
          <Button variant="secondary" onClick={refresh}>
            <ArrowsClockwiseIcon size={16} aria-hidden="true" /> Try again
          </Button>
        </div>
      </Panel>
    )
  } else if (!account) {
    body = <ContentSpinner className={styles.loading} />
  } else if (!account.plan) {
    body = (
      <SetupWizard
        tokens={agent.tokens}
        funding={agent.funding}
        balanceUsd={account.balanceUsd}
        onSubmit={(plan, budgetUsd) => savePlan('Start Dripwise', plan, budgetUsd)}
      />
    )
  } else {
    const { approvals } = account.ledger
    body = (
      <>
        <AgentHome
          plan={account.plan}
          ledger={account.ledger}
          tokens={agent.tokens}
          funding={agent.funding}
          budgetLeftUsd={account.budgetLeftUsd}
          balanceUsd={account.balanceUsd}
          onToggle={togglePlan}
          onSave={(plan, budgetUsd) => savePlan('Update your plan', plan, budgetUsd)}
          onStop={stop}
          onBuyNow={buyNow}
        />
        {approvals.length > 0 && (
          <ApprovalQueue
            key={approvals.map((item) => item.id).join()}
            approvals={approvals}
            baseUsd={account.plan.amountUsd}
            hashscan={agent.hashscan}
            onApprove={actions.approveBuy}
            demo={demo}
          />
        )}
        <DecisionFeed decisions={account.ledger.decisions} pending={account.pendingBuys ?? []} agent={agent} empty="Your first buy shows up here." />
      </>
    )
  }

  return (
    <>
      {note && (!accountId || !demo) && (
        <p className={styles.note} role="note">
          {note}
        </p>
      )}
      {accountId && (
        <div className={styles.wallet}>
          <span className={styles.wallet__dot} aria-hidden="true" />
          <span className="num">{accountId}</span>
          {demo && <span className={styles.wallet__tag}>Preview</span>}
          <Button size="sm" variant="quiet" onClick={disconnect}>
            Disconnect
          </Button>
        </div>
      )}
      {body}
      <StartFlow ref={flowRef} title={flowTitle} onDone={onFlowDone} onAbort={onFlowAbort} />
    </>
  )
}
