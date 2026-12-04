/**
 * Buying a token with the owner's HBAR, in two transactions the agent pays for:
 *   1. an approved transfer pulls the HBAR from the owner's account under their allowance, then
 *   2. SaucerSwap V2 `multicall(exactInput, refundETH)` swaps it with the owner as recipient,
 * so the tokens land with the owner and never rest with the agent.
 */

import { AccountId, ContractExecuteTransaction, ContractId, Hbar, HbarUnit, TransferTransaction } from '@hiero-ledger/sdk'
import { ethers } from 'ethers'
import { encodePath, quoteExactInput } from './quote.js'
import { toEvmAddress } from './network.js'

const ROUTER_ABI = [
  'function exactInput((bytes path, address recipient, uint256 deadline, uint256 amountIn, uint256 amountOutMinimum) params) payable returns (uint256 amountOut)',
  'function refundETH() payable',
  'function multicall(bytes[] data) payable returns (bytes[] results)',
]
const router = new ethers.Interface(ROUTER_ABI)

// Generous for a single-hop V2 swap on Hedera; unused gas is mostly refunded
const SWAP_GAS = 1_000_000

/** Pull `tinybar` from the owner into the agent's account under the owner's HBAR allowance */
export const pullFromAllowance = async ({ client, ownerId, agentId, tinybar }) => {
  const response = await new TransferTransaction()
    .addApprovedHbarTransfer(AccountId.fromString(ownerId), Hbar.from(-tinybar, HbarUnit.Tinybar))
    .addHbarTransfer(AccountId.fromString(agentId), Hbar.from(tinybar, HbarUnit.Tinybar))
    .setTransactionMemo('dripwise: pull budget')
    .execute(client)
  const record = await response.getRecord(client)
  return { txId: response.transactionId.toString(), feeHbar: record.transactionFee.toBigNumber().toNumber() }
}

/**
 * Swap `tinybar` of the agent's HBAR for `token`, delivered to `recipientEvm`.
 * The minimum out is the live quote less `maxSlippage`, so a moved pool reverts instead of filling badly.
 */
export const swapHbarForToken = async ({ client, network, token, fee, tinybar, recipientEvm, maxSlippage }) => {
  const path = encodePath(network.whbarToken, fee, token.tokenId)
  const quoted = await quoteExactInput(network, path, BigInt(tinybar))
  if (!quoted || quoted === 0n) throw new Error(`No quote for ${token.symbol}`)
  const minOut = (quoted * BigInt(Math.round((1 - maxSlippage) * 10_000))) / 10_000n

  const params = {
    path,
    recipient: recipientEvm,
    deadline: Math.floor(Date.now() / 1000) + 600,
    amountIn: BigInt(tinybar),
    amountOutMinimum: minOut,
  }
  const calls = [router.encodeFunctionData('exactInput', [params]), router.encodeFunctionData('refundETH')]
  const data = router.encodeFunctionData('multicall', [calls])

  const response = await new ContractExecuteTransaction()
    .setContractId(ContractId.fromString(network.swapRouter))
    .setGas(SWAP_GAS)
    .setPayableAmount(Hbar.from(tinybar, HbarUnit.Tinybar))
    .setFunctionParameters(ethers.getBytes(data))
    .setTransactionMemo(`dripwise: buy ${token.symbol}`)
    .execute(client)
  const record = await response.getRecord(client)

  // multicall returns bytes[]; the first entry is exactInput's amountOut
  let amountOut = null
  try {
    const [results] = router.decodeFunctionResult('multicall', record.contractFunctionResult.bytes)
    amountOut = BigInt(ethers.AbiCoder.defaultAbiCoder().decode(['uint256'], results[0])[0])
  } catch {
    amountOut = quoted
  }

  return {
    txId: response.transactionId.toString(),
    feeHbar: record.transactionFee.toBigNumber().toNumber(),
    amountOut: Number(amountOut) / 10 ** token.decimals,
    quoted: Number(quoted) / 10 ** token.decimals,
  }
}

/** Hands HBAR back to the owner when a swap fails after the pull, so a failure never strands funds */
export const refundOwner = async ({ client, ownerId, agentId, tinybar }) => {
  const response = await new TransferTransaction()
    .addHbarTransfer(AccountId.fromString(agentId), Hbar.from(-tinybar, HbarUnit.Tinybar))
    .addHbarTransfer(AccountId.fromString(ownerId), Hbar.from(tinybar, HbarUnit.Tinybar))
    .setTransactionMemo('dripwise: refund failed buy')
    .execute(client)
  await response.getReceipt(client)
  return { txId: response.transactionId.toString() }
}

export { toEvmAddress }
