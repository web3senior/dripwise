/**
 * Buying a token with the owner's HBAR, in two transactions the agent pays for, both Hedera Agent
 * Kit tools:
 *   1. transfer_hbar_with_allowance_tool pulls the HBAR from the owner under their allowance, then
 *   2. Dripwise's SaucerSwap tool (plugin.js) swaps it with the owner as recipient,
 * so the tokens land with the owner and never rest with the agent.
 */

import { TransactionId, TransactionRecordQuery } from '@hiero-ledger/sdk'
import { SAUCERSWAP_BUY_TOOL, TRANSFER_HBAR_TOOL, TRANSFER_HBAR_WITH_ALLOWANCE_TOOL } from './kit.js'
import { toEvmAddress } from './network.js'

/** The fee a transaction actually cost, from its record. Best effort: 0 when it can't be read. */
const feeOf = async (client, txId) => {
  try {
    const record = await new TransactionRecordQuery().setTransactionId(TransactionId.fromString(txId)).execute(client)
    return record.transactionFee.toBigNumber().toNumber()
  } catch {
    return 0
  }
}

/** Pull `tinybar` from the owner into the agent's account under the owner's HBAR allowance */
export const pullFromAllowance = async ({ kit, client, ownerId, agentId, tinybar }) => {
  const raw = await kit.run(TRANSFER_HBAR_WITH_ALLOWANCE_TOOL, {
    sourceAccountId: ownerId,
    transfers: [{ accountId: agentId, amount: tinybar / 1e8 }],
    transactionMemo: 'dripwise: pull budget',
  })
  return { txId: raw.transactionId, feeHbar: await feeOf(client, raw.transactionId) }
}

/** Swap `tinybar` of the agent's HBAR for `token`, delivered to `recipientEvm` */
export const swapHbarForToken = async ({ kit, token, fee, tinybar, recipientEvm, maxSlippage }) => {
  const raw = await kit.run(SAUCERSWAP_BUY_TOOL, {
    tokenId: token.tokenId,
    symbol: token.symbol,
    decimals: token.decimals,
    fee,
    tinybar,
    recipientEvm,
    maxSlippage,
  })
  return { txId: raw.transactionId, feeHbar: raw.feeHbar, amountOut: raw.amountOut, quoted: raw.quoted }
}

/** Hands HBAR back to the owner when a swap fails after the pull, so a failure never strands funds */
export const refundOwner = async ({ kit, ownerId, tinybar }) => {
  const raw = await kit.run(TRANSFER_HBAR_TOOL, {
    transfers: [{ accountId: ownerId, amount: tinybar / 1e8 }],
    transactionMemo: 'dripwise: refund failed buy',
  })
  return { txId: raw.transactionId }
}

export { toEvmAddress }
