'use client'

import { useRef, useState } from 'react'
import NativeDialog from '@/components/ui/NativeDialog'
import EmptyState from '@/components/ui/EmptyState'
import Button from '@/components/ui/Button'
import { toast } from '@/components/NextToast'
import { formatRelative, formatUsd } from '@/lib/format'
import Panel from './Panel'
import styles from './ApprovalQueue.module.scss'

const PREVIEW_NOW = Date.UTC(2026, 11, 4, 12)

/**
 * Buys over the approval limit wait here as scheduled transactions. Approving will hand the
 * schedule to the user's wallet to sign; until the wallet is wired up it only confirms.
 */
export default function ApprovalQueue({ approvals: initial }) {
  const [approvals, setApprovals] = useState(initial)
  const [pending, setPending] = useState(null)
  const dialogRef = useRef(null)

  const openReview = (approval) => {
    setPending(approval)
    dialogRef.current?.open()
  }

  const resolve = (approved) => {
    if (!pending) return
    setApprovals((list) => list.filter((item) => item.id !== pending.id))
    toast(approved ? `Approved ${formatUsd(pending.usd)} of ${pending.token} (preview)` : 'Buy declined (preview)', 'success')
    dialogRef.current?.close()
  }

  return (
    <Panel title="Needs approval" aside={approvals.length ? `${approvals.length} waiting` : null}>
      {approvals.length === 0 ? (
        <EmptyState size="sm">Nothing waiting. Buys over your limit will appear here for your signature.</EmptyState>
      ) : (
        <ul className={styles.queue}>
          {approvals.map((approval) => (
            <li key={approval.id} className={styles.queue__item}>
              <p className={styles.queue__amount}>
                <span className="num">{formatUsd(approval.usd)}</span> {approval.token}
              </p>
              <p className={styles.queue__reason}>{approval.reason}</p>
              <div className={styles.queue__foot}>
                <span className={styles.queue__expiry}>Expires {formatRelative(approval.expiresAt, PREVIEW_NOW)}</span>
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
            <p className={styles.dialog__eyebrow}>Scheduled transaction</p>
            <h2 className={styles.dialog__title}>
              Buy <span className="num">{formatUsd(pending.usd)}</span> of {pending.token}?
            </h2>
            <p className={styles.dialog__reason}>{pending.reason}</p>
            <p className={styles.dialog__note}>
              Approving asks your wallet to sign the schedule. It executes only once your signature is on it.
            </p>
            <div className={styles.dialog__actions}>
              <Button variant="quiet" onClick={() => resolve(false)}>
                Decline
              </Button>
              <Button onClick={() => resolve(true)}>Approve and sign</Button>
            </div>
          </>
        )}
      </NativeDialog>
    </Panel>
  )
}
