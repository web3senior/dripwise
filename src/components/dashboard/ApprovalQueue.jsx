'use client'

import { useRef, useState } from 'react'
import NativeDialog from '@/components/ui/NativeDialog'
import Button from '@/components/ui/Button'
import { toast } from '@/components/NextToast'
import { formatUsd } from '@/lib/format'
import { scheduleUrl } from '@/lib/hashscan'
import NewsList from './NewsList'
import styles from './ApprovalQueue.module.scss'

// Thresholds match the sizing rules in agent/core/policy.js
const headline = ({ token, deviation, sentiment }) => {
  if (deviation !== null && deviation <= -0.1) return `Big dip on ${token}`
  if (deviation !== null && deviation <= -0.05) return `Dip on ${token}`
  if (sentiment !== null && sentiment >= 0.5) return `Good news on ${token}`
  return `Bigger buy of ${token}`
}

/**
 * Buys over the user's ask-first limit wait here as Hedera scheduled transactions. Approving adds
 * their signature, which executes it; the agent swaps on its next cycle. Declining needs nothing:
 * an unsigned schedule expires on its own after 24 hours. Shown as a one-line banner per buy;
 * the reasons wait in the review dialog.
 * @param {(scheduleId: string) => Promise<unknown>} props.onApprove signs in the user's wallet
 */
export default function ApprovalQueue({ approvals: initial, baseUsd, hashscan, onApprove, demo }) {
  const [approvals, setApprovals] = useState(initial)
  const [pending, setPending] = useState(null)
  const [busy, setBusy] = useState(false)
  const dialogRef = useRef(null)

  const openReview = (approval) => {
    setPending(approval)
    dialogRef.current?.open()
  }

  const approve = async () => {
    if (!pending) return
    setBusy(true)
    try {
      await onApprove(pending.scheduleId)
      setApprovals((list) => list.filter((item) => item.id !== pending.id))
      toast(`Approved. Dripwise buys ${formatUsd(pending.usd)} of ${pending.token} on its next run.`, 'success')
      dialogRef.current?.close()
    } catch (error) {
      toast(error.message || 'Your wallet did not sign', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {approvals.length > 0 && (
        <ul className={styles.queue} aria-label="Needs your OK">
          {approvals.map((approval) => (
            <li key={approval.id} className={styles.queue__item}>
              <p className={styles.queue__text}>
                <span className={styles.queue__title}>{headline(approval)}</span>
                <span className={styles.queue__ask}>
                  Buy <span className="num">{formatUsd(approval.usd)}</span>
                  {baseUsd && approval.usd > baseUsd && (
                    <>
                      {' '}
                      instead of <span className="num">{formatUsd(baseUsd)}</span>
                    </>
                  )}
                  ?
                </span>
              </p>
              <Button size="sm" onClick={() => openReview(approval)}>
                Review
              </Button>
            </li>
          ))}
        </ul>
      )}

      <NativeDialog ref={dialogRef} className={styles.dialog} appear="zoom" lightDismiss onExited={() => setPending(null)}>
        {pending && (
          <>
            <p className={styles.dialog__eyebrow}>
              Scheduled transaction{' '}
              {!demo && (
                <a href={scheduleUrl(hashscan, pending.scheduleId)} target="_blank" rel="noreferrer">
                  {pending.scheduleId}
                </a>
              )}
            </p>
            <h2 className={styles.dialog__title}>
              Buy <span className="num">{formatUsd(pending.usd)}</span> of {pending.token}?
            </h2>
            <p className={styles.dialog__reason}>{pending.reason}</p>
            <NewsList news={pending.news} headline={pending.headline} />
            <p className={styles.dialog__note}>
              Approving sends the USDC for this buy to Dripwise, which swaps it and sends the {pending.token} to your wallet. To say no, do
              nothing: the request expires after 24 hours.
            </p>
            <div className={styles.dialog__actions}>
              <Button variant="quiet" onClick={() => dialogRef.current?.close()}>
                Not now
              </Button>
              <Button onClick={approve} disabled={busy}>
                {busy ? 'Check your wallet…' : 'Approve'}
              </Button>
            </div>
          </>
        )}
      </NativeDialog>
    </>
  )
}
