'use client'

import { useRef, useState } from 'react'
import NativeDialog from '@/components/ui/NativeDialog'
import EmptyState from '@/components/ui/EmptyState'
import Button from '@/components/ui/Button'
import RelativeTime from '@/components/ui/RelativeTime'
import { toast } from '@/components/NextToast'
import { formatUsd } from '@/lib/format'
import { scheduleUrl } from '@/lib/hashscan'
import Panel from './Panel'
import styles from './ApprovalQueue.module.scss'

/**
 * Buys over the user's ask-first limit wait here as Hedera scheduled transactions. Approving adds
 * their signature, which executes it; the agent swaps on its next cycle. Declining needs nothing:
 * an unsigned schedule expires on its own after 24 hours.
 * @param {(scheduleId: string) => Promise<unknown>} props.onApprove signs in the user's wallet
 */
export default function ApprovalQueue({ approvals: initial, hashscan, askAboveUsd, onApprove, demo }) {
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
    <Panel title="Needs your OK" aside={approvals.length ? `${approvals.length} waiting` : null}>
      {approvals.length === 0 ? (
        <EmptyState size="sm">Nothing waiting. Buys over {formatUsd(askAboveUsd)} show up here first.</EmptyState>
      ) : (
        <ul className={styles.queue}>
          {approvals.map((approval) => (
            <li key={approval.id} className={styles.queue__item}>
              <p className={styles.queue__amount}>
                <span className="num">{formatUsd(approval.usd)}</span> {approval.token}
              </p>
              <p className={styles.queue__reason}>{approval.reason}</p>
              <div className={styles.queue__foot}>
                <span className={styles.queue__expiry}>
                  Asked <RelativeTime at={approval.at} />
                </span>
                <Button size="sm" onClick={() => openReview(approval)}>
                  Review
                </Button>
              </div>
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
            <p className={styles.dialog__note}>
              Approving sends the HBAR for this buy to Dripwise, which swaps it and sends the {pending.token} to your wallet. To say no, do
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
    </Panel>
  )
}
