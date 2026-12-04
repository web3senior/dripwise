'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowsClockwiseIcon, ShieldCheckIcon, SlidersHorizontalIcon, WalletIcon } from '@phosphor-icons/react'
import Button from '@/components/ui/Button'
import { ContentSpinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import { useWallet } from '@/components/wallet/WalletProvider'
import { defaultPlan } from '@/lib/plans'
import { formatAmount, formatUsd } from '@/lib/format'
import { buildLedger } from '@/lib/ledgerModel'
import { PREVIEW_ACCOUNT } from '@/lib/preview'
import { useAgentActions } from './useAgentActions'
import AgentOverview from './AgentOverview'
import ApprovalQueue from './ApprovalQueue'
import DecisionFeed from './DecisionFeed'
import PlanCard from './PlanCard'
import PlanForm from './PlanForm'
import Panel from './Panel'
import StartFlow from './StartFlow'
import styles from './MyDripwise.module.scss'

const MIRROR_LAG_MS = 6000
const PLAN_FIELDS = ['amountUsd', 'everyHours', 'askAboveUsd', 'dailyCapUsd', 'active']

const samePlan = (a, b) =>
  Boolean(a && b) && PLAN_FIELDS.every((field) => a[field] === b[field]) && [...a.tokens].sort().join() === [...b.tokens].sort().join()

const HOW = [
  { icon: WalletIcon, title: 'Your money stays with you', text: 'You approve a budget. Dripwise pulls only what each buy needs, and the tokens land straight in your wallet.' },
  { icon: SlidersHorizontalIcon, title: 'Smarter than a fixed buy', text: 'It buys more when the price dips, less when it spikes, and skips when the news turns bad.' },
  { icon: ShieldCheckIcon, title: 'You can stop it any time', text: 'Big buys wait for your OK. Pause, edit or cancel your budget from this page.' },
]

/**
 * The connected user's whole Dripwise, decided by what their wallet already has:
 *   not connected → connect · no plan → set one up · plan → overview, decisions and controls.
 * In the preview (no live agent on this server) a sample wallet walks the same flow and every
 * signature succeeds without sending anything.
 */
export default function MyDripwise({ agent, hbarUsd, demo, previewMessages, publicFeed }) {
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

  const connect = async () => {
    if (demo) {
      setAccount({ accountId: PREVIEW_ACCOUNT, plan: null, ledger: buildLedger([]), allowanceHbar: 0, balanceHbar: 20000, associated: {} })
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

  const planSteps = (plan, budgetUsd) => {
    const steps = []
    const budgetHbar = Math.round(budgetUsd / hbarUsd)
    if (Math.abs(budgetHbar - account.allowanceHbar) >= 1) {
      steps.push({
        key: 'budget',
        title: `Approve a ${formatUsd(budgetUsd)} budget`,
        hint: `Lets Dripwise spend up to ${formatAmount(budgetHbar)} HBAR from your wallet. You can cancel it any time.`,
        run: () => actions.setBudget(budgetHbar),
      })
    }
    const missing = agent.tokens.filter((token) => plan.tokens.includes(token.symbol) && !account.associated[token.symbol])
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
      allowanceHbar: budgetHbar,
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
      (current) => ({ ...current, allowanceHbar: 0, plan: { ...current.plan, active: false } }),
    )

  let body
  if (!accountId) {
    body = (
      <>
        <section className={styles.connect}>
          <div className={styles.connect__copy}>
            <h2 className={styles.connect__title}>Start your agent in a minute.</h2>
            <p className={styles.connect__text}>
              Connect a Hedera wallet such as HashPack, pick what to buy and how much, and approve a budget. Dripwise does the rest.
            </p>
            <div className={styles.connect__actions}>
              <Button size="lg" onClick={connect} disabled={!demo && (!wallet.configured || wallet.status === 'connecting')}>
                {wallet.status === 'connecting' ? 'Connecting…' : demo ? 'Try with a sample wallet' : 'Connect wallet'}
              </Button>
              {!demo && !wallet.configured && <p className={styles.connect__note}>Wallet connection is not set up on this server yet.</p>}
            </div>
          </div>
          <ul className={styles.how}>
            {HOW.map(({ icon: Icon, title, text }) => (
              <li key={title} className={styles.how__item}>
                <Icon size={20} aria-hidden="true" className={styles.how__icon} />
                <span>
                  <span className={styles.how__title}>{title}</span>
                  <span className={styles.how__text}>{text}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
        {publicFeed}
      </>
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
      <div className={styles.setup}>
        <Panel title="Set up your agent" className={styles.setup__form}>
          <PlanForm
            tokens={agent.tokens}
            initial={defaultPlan(agent.tokens.map((token) => token.symbol))}
            initialBudgetUsd={300}
            hbarUsd={hbarUsd}
            balanceHbar={account.balanceHbar}
            submitLabel="Start Dripwise"
            onSubmit={(plan, budgetUsd) => savePlan('Start Dripwise', plan, budgetUsd)}
          />
        </Panel>
        <ul className={styles.how}>
          {HOW.map(({ icon: Icon, title, text }) => (
            <li key={title} className={styles.how__item}>
              <Icon size={20} aria-hidden="true" className={styles.how__icon} />
              <span>
                <span className={styles.how__title}>{title}</span>
                <span className={styles.how__text}>{text}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    )
  } else {
    body = (
      <>
        <AgentOverview plan={account.plan} ledger={account.ledger} hbarUsd={hbarUsd} allowanceHbar={account.allowanceHbar} />
        <div className={styles.grid}>
          <DecisionFeed
            decisions={account.ledger.decisions}
            agent={agent}
            title="Your decisions"
            empty="No decisions yet. Your first one lands at the next scheduled buy."
            className={styles.grid__main}
          />
          <div className={styles.grid__side}>
            <ApprovalQueue
              key={account.ledger.approvals.map((item) => item.id).join()}
              approvals={account.ledger.approvals}
              hashscan={agent.hashscan}
              askAboveUsd={account.plan.askAboveUsd}
              onApprove={actions.approveBuy}
              demo={demo}
            />
            <PlanCard
              plan={account.plan}
              agent={agent}
              tokens={agent.tokens}
              hbarUsd={hbarUsd}
              allowanceHbar={account.allowanceHbar}
              balanceHbar={account.balanceHbar}
              onToggle={togglePlan}
              onSave={(plan, budgetUsd) => savePlan('Update your plan', plan, budgetUsd)}
              onStop={stop}
            />
          </div>
        </div>
      </>
    )
  }

  return (
    <>
      {accountId && (
        <div className={styles.wallet}>
          <span className={styles.wallet__dot} aria-hidden="true" />
          <span className="num">{accountId}</span>
          {demo && <span className={styles.wallet__tag}>Sample</span>}
          <Button size="sm" variant="quiet" onClick={disconnect}>
            Disconnect
          </Button>
        </div>
      )}
      {body}
      <StartFlow ref={flowRef} title={flowTitle} onDone={onFlowDone} />
    </>
  )
}
