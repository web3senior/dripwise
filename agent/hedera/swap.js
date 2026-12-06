/**
 * Buying with the owner's stablecoin, in two transactions the agent pays the fees for, both
 * Hedera Agent Kit tools:
 *   1. transfer_fungible_token_with_allowance_tool pulls one buy's worth of USDC from the owner
 *      under their allowance, then
 *   2. Dripwise's SaucerSwap tool (plugin.js) swaps it with the owner as recipient,
 * so what is bought lands with the owner and never rests with the agent. If the swap fails, the
 * USDC goes straight back.
 */

import { TransactionId, TransactionRecordQuery } from '@hiero-ledger/sdk'
import { SAUCERSWAP_BUY_TOOL, TRANSFER_FUNGIBLE_TOKEN_TOOL, TRANSFER_FUNGIBLE_TOKEN_WITH_ALLOWANCE_TOOL } from './kit.js'
import { fromUnits } from '../../src/lib/funding.js'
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

/** Pull `units` of the stablecoin from the owner into the agent's account, under their allowance */
export const pullFromAllowance = async ({ kit, client, funding, ownerId, agentId, units }) => {
  const raw = await kit.run(TRANSFER_FUNGIBLE_TOKEN_WITH_ALLOWANCE_TOOL, {
    tokenId: funding.tokenId,
    sourceAccountId: ownerId,
    transfers: [{ accountId: agentId, amount: fromUnits(units, funding.decimals) }],
    transactionMemo: 'dripwise: pull budget',
  })
  return { txId: raw.transactionId, feeHbar: await feeOf(client, raw.transactionId) }
}

/** Swap `units` of the agent's stablecoin along `route` for `token`, delivered to `recipientEvm` */
export const swapForToken = async ({ kit, route, token, units, recipientEvm, maxSlippage }) => {
  const raw = await kit.run(SAUCERSWAP_BUY_TOOL, {
    symbol: token.symbol,
    decimals: token.decimals,
    tokens: route.tokens,
    fees: route.fees,
    amountIn: units,
    deliverHbar: Boolean(token.native),
    recipientEvm,
    maxSlippage,
  })
  return { txId: raw.transactionId, feeHbar: raw.feeHbar, amountOut: raw.amountOut, quoted: raw.quoted }
}

/** Hands the stablecoin back to the owner when a swap fails after the pull */
export const refundOwner = async ({ kit, funding, ownerId, units }) => {
  const raw = await kit.run(TRANSFER_FUNGIBLE_TOKEN_TOOL, {
    tokenId: funding.tokenId,
    transfers: [{ accountId: ownerId, amount: fromUnits(units, funding.decimals) }],
    transactionMemo: 'dripwise: refund failed buy',
  })
  return { txId: raw.transactionId }
}

export { toEvmAddress }
