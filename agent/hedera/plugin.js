/**
 * Dripwise's Hedera Agent Kit plugin: one transaction tool that spends the agent's stablecoin
 * (pulled from a user a moment before) on SaucerSwap V2 and delivers what it buys to that user.
 * Built on the kit's BaseTransactionTool, so the kit's hooks and policies (the spend ceiling, the
 * HCS audit trail) run on it like on any core tool, and AgentMode.RETURN_BYTES hands back the
 * unsigned transaction instead.
 *
 * The router call is a multicall:
 *   tokens: exactInput(USDC → WHBAR → token, recipient = user)
 *   HBAR:   exactInput(USDC → WHBAR, recipient = router), unwrapWHBAR(min, user)
 * The minimum out is the live quote less the slippage limit, so a moved pool reverts instead of
 * filling badly. The router pulls the USDC under the allowance the agent gave it at setup.
 */

import { AgentMode, BaseTransactionTool, handleTransaction } from '@hashgraph/hedera-agent-kit'
import { ContractExecuteTransaction, ContractId } from '@hiero-ledger/sdk'
import { ethers } from 'ethers'
import { z } from 'zod'
import { toEvmAddress } from './network.js'
import { quoteExactInput, routePath } from './quote.js'

const QUOTE_ATTEMPTS = 3
const QUOTE_RETRY_MS = 1500

export const SAUCERSWAP_BUY_TOOL = 'dripwise_saucerswap_buy_tool'

const ROUTER_ABI = [
  'function exactInput((bytes path, address recipient, uint256 deadline, uint256 amountIn, uint256 amountOutMinimum) params) payable returns (uint256 amountOut)',
  'function unwrapWHBAR(uint256 amountMinimum, address recipient) payable',
  'function multicall(bytes[] data) payable returns (bytes[] results)',
]
export const routerInterface = new ethers.Interface(ROUTER_ABI)

// Hedera bills at least 80% of the gas limit, so these stay close to what a swap uses. To be
// tuned from the first live swaps' records.
const GAS_PER_HOP = 600_000
const GAS_UNWRAP = 200_000

// The normalised params behind each built transaction, for reading its result
const built = new WeakMap()

const buyParameters = () =>
  z
    .object({
      symbol: z.string().describe('Symbol of the token bought, for the memo'),
      decimals: z.number().int().min(0).max(18).describe('Decimals of the token bought'),
      tokens: z.array(z.string()).min(2).max(3).describe('Route token IDs: the stablecoin, WHBAR, then the token unless it is HBAR'),
      fees: z.array(z.number().int()).min(1).max(2).describe('SaucerSwap V2 fee tier of each hop'),
      amountIn: z.number().int().positive().describe('Stablecoin to spend, in its smallest unit'),
      deliverHbar: z.boolean().describe('Unwrap WHBAR and send native HBAR to the recipient'),
      recipientEvm: z.string().regex(/^0x[0-9a-fA-F]{40}$/).describe('EVM address that receives what is bought'),
      maxSlippage: z.number().min(0).max(0.2),
    })
    .refine((params) => params.fees.length === params.tokens.length - 1, 'One fee per hop')

class SaucerswapBuyTool extends BaseTransactionTool {
  method = SAUCERSWAP_BUY_TOOL
  name = 'Dripwise SaucerSwap Buy'
  description = 'Spends the agent\'s stablecoin on SaucerSwap V2 and sends the token (or native HBAR) to the given recipient, with a slippage-bounded minimum out.'

  constructor(network, quote) {
    super()
    this.network = network
    this.quote = quote
    this.parameters = buyParameters()
  }

  async normalizeParams(params) {
    const parsed = this.parameters.parse(params)
    const path = routePath(parsed)
    // Public relays drop the odd call: a missing quote is retried before the buy gives up
    let quoted = null
    for (let attempt = 0; attempt < QUOTE_ATTEMPTS && !quoted; attempt++) {
      if (attempt) await new Promise((resolve) => setTimeout(resolve, QUOTE_RETRY_MS * attempt))
      quoted = await this.quote(this.network, path, BigInt(parsed.amountIn))
    }
    if (!quoted || quoted === 0n) throw new Error(`No SaucerSwap quote for ${parsed.symbol}`)
    const minOut = (quoted * BigInt(Math.round((1 - parsed.maxSlippage) * 10_000))) / 10_000n
    return { ...parsed, path, quoted, minOut }
  }

  async coreAction(params) {
    const routerEvm = toEvmAddress(this.network.swapRouter)
    const swap = {
      path: params.path,
      // For HBAR the router keeps the WHBAR for a moment, then unwraps it to the user
      recipient: params.deliverHbar ? routerEvm : params.recipientEvm,
      deadline: Math.floor(Date.now() / 1000) + 600,
      amountIn: BigInt(params.amountIn),
      amountOutMinimum: params.minOut,
    }
    const calls = [routerInterface.encodeFunctionData('exactInput', [swap])]
    if (params.deliverHbar) calls.push(routerInterface.encodeFunctionData('unwrapWHBAR', [params.minOut, params.recipientEvm]))
    const transaction = new ContractExecuteTransaction()
      .setContractId(ContractId.fromString(this.network.swapRouter))
      .setGas(GAS_PER_HOP * params.fees.length + (params.deliverHbar ? GAS_UNWRAP : 0))
      .setFunctionParameters(ethers.getBytes(routerInterface.encodeFunctionData('multicall', [calls])))
      .setTransactionMemo(`dripwise: buy ${params.symbol}`)
    built.set(transaction, params)
    return transaction
  }

  /** Autonomous: execute and read the record, which holds the amount actually received */
  async secondaryAction(transaction, client, context) {
    if (context.mode !== AgentMode.AUTONOMOUS) return handleTransaction(transaction, client, context)
    const params = built.get(transaction)
    const response = await transaction.execute(client)
    const record = await response.getRecord(client)

    // multicall returns bytes[]; the first entry is exactInput's amountOut
    let amountOut = params.quoted
    try {
      const [results] = routerInterface.decodeFunctionResult('multicall', record.contractFunctionResult.bytes)
      amountOut = BigInt(ethers.AbiCoder.defaultAbiCoder().decode(['uint256'], results[0])[0])
    } catch {
      // Keep the quote when the result can't be decoded
    }

    const raw = {
      status: record.receipt.status.toString(),
      transactionId: response.transactionId.toString(),
      feeHbar: record.transactionFee.toBigNumber().toNumber(),
      amountOut: Number(amountOut) / 10 ** params.decimals,
      quoted: Number(params.quoted) / 10 ** params.decimals,
    }
    return { raw, humanMessage: `Bought ${raw.amountOut} ${params.symbol}. Transaction ID: ${raw.transactionId}` }
  }
}

/**
 * @param {{network: object, quote?: typeof quoteExactInput}} options network from getNetwork();
 *   `quote` is replaceable so tests can build swaps offline
 */
export const dripwisePlugin = ({ network, quote = quoteExactInput }) => ({
  name: 'dripwise-plugin',
  version: '2.0.0',
  description: 'Dripwise smart DCA: stablecoin buys on SaucerSwap V2, delivered to the plan owner',
  tools: () => [new SaucerswapBuyTool(network, quote)],
})
