'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import ToggleSwitch from '@/components/ui/ToggleSwitch'
import CopyButton from '@/components/ui/CopyButton'
import Button from '@/components/ui/Button'
import { toast } from '@/components/NextToast'
import { useWallet } from '@/components/wallet/WalletProvider'
import { formatAmount, formatUsd } from '@/lib/format'
import { accountUrl } from '@/lib/hashscan'
import Panel from './Panel'
import styles from './OwnerPanel.module.scss'

const shortId = (id) => id ?? 'Not set'

/**
 * Everything the owner controls, all signed in their own wallet: the allowance (grant, change,
 * revoke), token association so buys can land, and pause, which is a message on a control topic
 * only the owner's key can write to.
 */
export default function OwnerPanel({ agent, paused: initialPaused, allowanceLeftHbar, hbarUsd, preview }) {
  const wallet = useWallet()
  const router = useRouter()
  const [paused, setPaused] = useState(initialPaused)
  const [amount, setAmount] = useState('500')
  const [busy, setBusy] = useState(null)

  const isOwner = wallet.accountId && wallet.accountId === agent.ownerAccountId

  const run = async (label, build) => {
    if (preview) {
      toast('Preview only: configure the agent to act onchain', 'info')
      return false
    }
    setBusy(label)
    try {
      if (!wallet.accountId) await wallet.connect()
      const sdk = await import('@hiero-ledger/sdk')
      await wallet.execute(build(sdk))
      router.refresh()
      return true
    } catch (error) {
      toast(error.message || `${label} failed`, 'error')
      return false
    } finally {
      setBusy(null)
    }
  }

  const grant = (hbar) =>
    run(hbar === 0 ? 'Revoke' : 'Grant', ({ AccountAllowanceApproveTransaction, Hbar }) =>
      new AccountAllowanceApproveTransaction().approveHbarAllowance(wallet.accountId, agent.agentAccountId, new Hbar(hbar)),
    ).then((ok) => ok && toast(hbar === 0 ? 'Allowance revoked. The agent can no longer spend.' : `Allowance set to ${formatAmount(hbar)} HBAR`, 'success'))

  const associate = () =>
    run('Associate', ({ TokenAssociateTransaction }) =>
      new TokenAssociateTransaction().setAccountId(wallet.accountId).setTokenIds(agent.tokens.map((token) => token.tokenId)),
    ).then((ok) => ok && toast('Tokens associated. Buys can land in your account.', 'success'))

  const togglePause = async (event) => {
    const next = event.target.checked === false
    const ok = await run('Pause', ({ TopicMessageSubmitTransaction }) =>
      new TopicMessageSubmitTransaction().setTopicId(agent.controlTopicId).setMessage(JSON.stringify({ paused: next, at: Date.now() })),
    )
    if (ok) {
      setPaused(next)
      toast(next ? 'Paused. No new buys until you resume.' : 'Resumed.', 'success')
    }
  }

  return (
    <Panel title="Agent" aside={paused ? 'Paused' : 'Running'}>
      <div className={styles.wallet}>
        {wallet.accountId ? (
          <>
            <span>
              <span className={styles.wallet__label}>Wallet</span>
              <span className="num">{wallet.accountId}</span>
              {!isOwner && !preview && <span className={styles.wallet__warn}>Not the owner account</span>}
            </span>
            <Button size="sm" variant="quiet" onClick={wallet.disconnect}>
              Disconnect
            </Button>
          </>
        ) : (
          <>
            <span className={styles.wallet__label}>Connect the owner wallet to manage the agent.</span>
            <Button size="sm" onClick={() => wallet.connect().catch((error) => toast(error.message, 'error'))} disabled={!wallet.configured || wallet.status === 'connecting'}>
              {wallet.status === 'connecting' ? 'Connecting…' : 'Connect'}
            </Button>
          </>
        )}
      </div>

      <div className={styles.row}>
        <span>
          <span className={styles.row__label}>Buying on schedule</span>
          <span className={styles.row__hint}>Pausing stops new buys. Nothing already settled changes.</span>
        </span>
        <ToggleSwitch checked={!paused} onChange={togglePause} disabled={Boolean(busy) || !agent.controlTopicId} aria-label="Buying on schedule" />
      </div>

      <form
        className={styles.allowance}
        onSubmit={(event) => {
          event.preventDefault()
          const hbar = Number(amount)
          if (Number.isFinite(hbar) && hbar > 0) grant(hbar)
        }}
      >
        <label className={styles.allowance__label} htmlFor="allowance">
          Allowance <span className={styles.allowance__hint}>HBAR the agent may spend, about {formatUsd((Number(amount) || 0) * hbarUsd)}</span>
        </label>
        <div className={styles.allowance__row}>
          <input id="allowance" className={styles.allowance__input} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
          <Button size="sm" type="submit" disabled={Boolean(busy)}>
            {busy === 'Grant' ? 'Signing…' : 'Set'}
          </Button>
        </div>
        <div className={styles.allowance__actions}>
          <Button size="sm" variant="quiet" onClick={associate} disabled={Boolean(busy)}>
            Associate tokens
          </Button>
          <Button size="sm" variant="quiet" onClick={() => grant(0)} disabled={Boolean(busy)}>
            Revoke allowance
          </Button>
        </div>
      </form>

      <dl className={styles.facts}>
        <div>
          <dt>Allowance left</dt>
          <dd>
            <span className="num">{formatAmount(allowanceLeftHbar)}</span> HBAR
          </dd>
        </div>
        <div>
          <dt>Agent account</dt>
          <dd>
            {agent.agentAccountId ? (
              <a href={accountUrl(agent.hashscan, agent.agentAccountId)} target="_blank" rel="noreferrer" className="num">
                {agent.agentAccountId}
              </a>
            ) : (
              shortId(null)
            )}
            {agent.agentAccountId && <CopyButton value={agent.agentAccountId} title="Copy account ID" />}
          </dd>
        </div>
        <div>
          <dt>Daily cap</dt>
          <dd className="num">{formatUsd(agent.dailyCapUsd)}</dd>
        </div>
        <div>
          <dt>Ask me above</dt>
          <dd className="num">{formatUsd(agent.approvalOverUsd)}</dd>
        </div>
        <div>
          <dt>Plan</dt>
          <dd>{agent.tokens.map((token) => token.symbol).join(' · ')}</dd>
        </div>
      </dl>
    </Panel>
  )
}
