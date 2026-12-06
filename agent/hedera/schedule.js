/**
 * Large buys wait for the owner. The agent schedules a transfer of the needed USDC from the owner
 * to itself (the Agent Kit's transfer_fungible_token_tool with scheduling); Hedera holds it until
 * the owner adds their signature from the dashboard, and executes it the moment they do. The agent
 * sees the schedule executed and makes the swap.
 */

import { TRANSFER_FUNGIBLE_TOKEN_TOOL } from './kit.js'
import { fromUnits } from '../../src/lib/funding.js'

const APPROVAL_WINDOW_SECONDS = 24 * 3600

/** @returns {Promise<{scheduleId: string, txId: string, expiresAt: number}>} */
export const scheduleOwnerTransfer = async ({ kit, funding, ownerId, agentId, units, memo }) => {
  const expiresAt = Math.floor(Date.now() / 1000) + APPROVAL_WINDOW_SECONDS
  const raw = await kit.run(TRANSFER_FUNGIBLE_TOKEN_TOOL, {
    tokenId: funding.tokenId,
    senderAccountId: ownerId,
    transfers: [{ accountId: agentId, amount: fromUnits(units, funding.decimals) }],
    transactionMemo: memo.slice(0, 100),
    schedulingParams: {
      isScheduled: true,
      // No admin key: nobody, the agent included, can alter the schedule once created
      adminKey: false,
      payerAccountId: agentId,
      expirationTime: new Date(expiresAt * 1000).toISOString(),
      waitForExpiry: false,
    },
  })
  return { scheduleId: raw.scheduleId.toString(), txId: raw.transactionId, expiresAt: expiresAt * 1000 }
}
