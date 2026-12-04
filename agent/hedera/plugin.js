/**
 * Dripwise's Hedera Agent Kit plugin: one transaction tool that buys a token on SaucerSwap V2 with
 * the agent's HBAR and delivers it to the plan's owner. Built on the kit's BaseTransactionTool,
 * so the kit's hooks and policies (the spend ceiling, the HCS audit trail) run on it like on any
 * core tool, and AgentMode.RETURN_BYTES hands back the unsigned transaction instead.
 *
 * The router call is `multicall(exactInput, refundETH)`: the minimum out is the live quote less
 * the slippage limit, so a moved pool reverts instead of filling badly.
 */

import { AgentMode, BaseTransactionTool, handleTransaction } from '@hashgraph/hedera-agent-kit'
import { ContractExecuteTransaction, ContractId, Hbar, HbarUnit } from '@hiero-ledger/sdk'
import { ethers } from 'ethers'
import { z } from 'zod'
import { encodePath, quoteExactInput } from './quote.js'

export const SAUCERSWAP_BUY_TOOL = 'dripwise_saucerswap_buy_tool'

const ROUTER_ABI = [
  'function exactInput((bytes path, address recipient, uint256 deadline, uint256 amountIn, uint256 amountOutMinimum) params) payable returns (uint256 amountOut)',
  'function refundETH() payable',
  'function multicall(bytes[] data) payable returns (bytes[] results)',
]
const router = new ethers.Interface(ROUTER_ABI)

// Generous for a single-hop V2 swap on Hedera; unused gas is mostly refunded
const SWAP_GAS = 1_000_000

// The normalised params behind each built transaction, for reading its result
const built = new WeakMap()

const buyParameters = () =>
  z.object({
    tokenId: z.string().describe('HTS token to buy, e.g. 0.0.731861'),
    symbol: z.string().describe('Token symbol, for the memo'),
    decimals: z.number().int().min(0).max(18),
    fee: z.number().int().describe('SaucerSwap V2 pool fee tier'),
    tinybar: z.number().int().positive().describe('HBAR to spend, in tinybar'),
    recipientEvm: z.string().regex(/^0x[0-9a-fA-F]{40}$/).describe('EVM address that receives the tokens'),
    maxSlippage: z.number().min(0).max(0.2),
  })

class SaucerswapBuyTool extends BaseTransactionTool {
  method = SAUCERSWAP_BUY_TOOL
  name = 'Dripwise SaucerSwap Buy'
  description = 'Buys an HTS token on SaucerSwap V2 with the agent\'s HBAR and sends it to the given recipient, with a slippage-bounded minimum out.'

  constructor(network) {
    super()
    this.network = network
    this.parameters = buyParameters()
  }

  async normalizeParams(params) {
    const parsed = this.parameters.parse(params)
    const path = encodePath(this.network.whbarToken, parsed.fee, parsed.tokenId)
    const quoted = await quoteExactInput(this.network, path, BigInt(parsed.tinybar))
    if (!quoted || quoted === 0n) throw new Error(`No SaucerSwap quote for ${parsed.symbol}`)
    const minOut = (quoted * BigInt(Math.round((1 - parsed.maxSlippage) * 10_000))) / 10_000n
    return { ...parsed, path, quoted, minOut }
  }

  async coreAction(params) {
    const swap = {
      path: params.path,
      recipient: params.recipientEvm,
      deadline: Math.floor(Date.now() / 1000) + 600,
      amountIn: BigInt(params.tinybar),
      amountOutMinimum: params.minOut,
    }
    const data = router.encodeFunctionData('multicall', [[router.encodeFunctionData('exactInput', [swap]), router.encodeFunctionData('refundETH')]])
    const transaction = new ContractExecuteTransaction()
      .setContractId(ContractId.fromString(this.network.swapRouter))
      .setGas(SWAP_GAS)
      .setPayableAmount(Hbar.from(params.tinybar, HbarUnit.Tinybar))
      .setFunctionParameters(ethers.getBytes(data))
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
      const [results] = router.decodeFunctionResult('multicall', record.contractFunctionResult.bytes)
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
    return { raw, humanMessage: `Bought ${raw.amountOut} ${params.symbol} for ${params.tinybar / 1e8} HBAR. Transaction ID: ${raw.transactionId}` }
  }
}

/** @param {{network: object}} options network from getNetwork() */
export const dripwisePlugin = ({ network }) => ({
  name: 'dripwise-plugin',
  version: '1.0.0',
  description: 'Dripwise smart DCA: SaucerSwap V2 buys delivered to the plan owner',
  tools: () => [new SaucerswapBuyTool(network)],
})
