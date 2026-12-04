/**
 * Large buys wait for the owner. The agent schedules a transfer of the needed HBAR from the
 * owner to itself; Hedera holds it until the owner adds their signature (from the dashboard),
 * and executes it the moment they do. The agent sees the schedule executed and makes the swap.
 */

import { AccountId, Hbar, HbarUnit, ScheduleCreateTransaction, Timestamp, TransferTransaction } from '@hiero-ledger/sdk'

const APPROVAL_WINDOW_SECONDS = 24 * 3600

/** @returns {Promise<{scheduleId: string, txId: string, expiresAt: number}>} */
export const scheduleOwnerTransfer = async ({ client, ownerId, agentId, tinybar, memo }) => {
  const transfer = new TransferTransaction()
    .addHbarTransfer(AccountId.fromString(ownerId), Hbar.from(-tinybar, HbarUnit.Tinybar))
    .addHbarTransfer(AccountId.fromString(agentId), Hbar.from(tinybar, HbarUnit.Tinybar))

  const expiresAt = Math.floor(Date.now() / 1000) + APPROVAL_WINDOW_SECONDS
  const response = await new ScheduleCreateTransaction()
    .setScheduledTransaction(transfer)
    .setScheduleMemo(memo.slice(0, 100))
    .setExpirationTime(new Timestamp(expiresAt, 0))
    .execute(client)
  const receipt = await response.getReceipt(client)
  return { scheduleId: receipt.scheduleId.toString(), txId: response.transactionId.toString(), expiresAt: expiresAt * 1000 }
}
