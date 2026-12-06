/**
 * Every transaction the agent signs goes through the Hedera Agent Kit (@hashgraph/hedera-agent-kit):
 * the core consensus, account and token tools, plus Dripwise's own SaucerSwap tool (plugin.js).
 * Dripwise calls the tools straight from its rules, with no chat loop: the language model only
 * scores news.
 *
 * Two kit features guard the money on every call:
 *   - DripwiseSpendPolicy, a kit policy, refuses before a transaction is built: any movement over
 *     the per-action USD ceiling, any token but the funding stablecoin, any budget pull that pays
 *     someone other than the agent, and any allowance to anyone but SaucerSwap's router.
 *   - HcsAuditTrailHook writes each money-moving call to a public audit topic.
 */

import { AbstractPolicy, AgentMode, TOOL_STATUS } from '@hashgraph/hedera-agent-kit'
import {
  APPROVE_TOKEN_ALLOWANCE_TOOL,
  ASSOCIATE_TOKEN_TOOL,
  CREATE_TOPIC_TOOL,
  SUBMIT_TOPIC_MESSAGE_TOOL,
  TRANSFER_FUNGIBLE_TOKEN_TOOL,
  TRANSFER_FUNGIBLE_TOKEN_WITH_ALLOWANCE_TOOL,
  TRANSFER_HBAR_TOOL,
  TRANSFER_HBAR_WITH_ALLOWANCE_TOOL,
  coreAccountPlugin,
  coreConsensusPlugin,
  coreTokenPlugin,
} from '@hashgraph/hedera-agent-kit/plugins'
import { HcsAuditTrailHook } from '@hashgraph/hedera-agent-kit/hooks'
import { SAUCERSWAP_BUY_TOOL, dripwisePlugin } from './plugin.js'

export {
  APPROVE_TOKEN_ALLOWANCE_TOOL,
  ASSOCIATE_TOKEN_TOOL,
  CREATE_TOPIC_TOOL,
  SAUCERSWAP_BUY_TOOL,
  SUBMIT_TOPIC_MESSAGE_TOOL,
  TRANSFER_FUNGIBLE_TOKEN_TOOL,
  TRANSFER_FUNGIBLE_TOKEN_WITH_ALLOWANCE_TOOL,
  TRANSFER_HBAR_TOOL,
  TRANSFER_HBAR_WITH_ALLOWANCE_TOOL,
}

/** The tools that move or unlock money: audited, and checked by the spend policy */
export const MONEY_TOOLS = [
  TRANSFER_FUNGIBLE_TOKEN_WITH_ALLOWANCE_TOOL,
  TRANSFER_FUNGIBLE_TOKEN_TOOL,
  APPROVE_TOKEN_ALLOWANCE_TOOL,
  SAUCERSWAP_BUY_TOOL,
  // Dripwise no longer moves HBAR itself; these stay covered so nothing can use them unchecked
  TRANSFER_HBAR_WITH_ALLOWANCE_TOOL,
  TRANSFER_HBAR_TOOL,
]

const units = (amount) => Number(amount?.toString?.() ?? amount)

/**
 * Hard ceilings, enforced by the kit before any transaction is built. `limits` is refreshed each
 * cycle (setMaxUsd), so the ceiling stays a fixed USD amount.
 */
export class DripwiseSpendPolicy extends AbstractPolicy {
  name = 'Dripwise Spend Policy'
  relevantTools = MONEY_TOOLS

  constructor({ agentAccountId, routerId, funding, limits }) {
    super()
    this.agentAccountId = agentAccountId
    this.routerId = routerId
    this.funding = funding
    this.limits = limits
    this.description = 'One action moves at most the per-buy ceiling, only in the funding stablecoin; pulls pay only the agent; only the router may spend'
  }

  shouldBlockPostParamsNormalization({ normalisedParams: params }, method) {
    const maxUnits = this.limits.maxFundingUnits

    if (method === SAUCERSWAP_BUY_TOOL) return params.tokens[0] !== this.funding.tokenId || params.amountIn > maxUnits

    if (method === APPROVE_TOKEN_ALLOWANCE_TOOL) {
      const approvals = params.tokenApprovals ?? []
      return !approvals.length || approvals.some((approval) => String(approval.spenderAccountId) !== this.routerId || String(approval.tokenId) !== this.funding.tokenId)
    }

    if (method === TRANSFER_FUNGIBLE_TOKEN_WITH_ALLOWANCE_TOOL || method === TRANSFER_FUNGIBLE_TOKEN_TOOL) {
      if (String(params.tokenId) !== this.funding.tokenId) return true
      // Recipients only: the plain transfer also lists the sender's negative leg
      const payouts = (params.tokenTransfers ?? []).filter((transfer) => units(transfer.amount) > 0)
      const total = payouts.reduce((sum, transfer) => sum + units(transfer.amount), 0)
      if (payouts.length !== 1 || total > maxUnits) return true
      // Pulling under a user's allowance may only ever pay the agent itself
      if (method === TRANSFER_FUNGIBLE_TOKEN_WITH_ALLOWANCE_TOOL) return String(payouts[0].accountId) !== this.agentAccountId
      return false
    }

    // HBAR tools
    const payouts = (params.hbarTransfers ?? []).map((transfer) => units(transfer.amount.toTinybars())).filter((tinybar) => tinybar > 0)
    const total = payouts.reduce((sum, tinybar) => sum + tinybar, 0)
    if (total > this.limits.maxTinybar || payouts.length !== 1) return true
    if (method === TRANSFER_HBAR_WITH_ALLOWANCE_TOOL) return params.hbarTransfers.some((transfer) => String(transfer.accountId) !== this.agentAccountId)
    return false
  }
}

/**
 * @param {Object} input
 * @param {import('@hiero-ledger/sdk').Client} input.client operator client (autonomous) or a bare client (return-bytes)
 * @param {string} input.agentAccountId
 * @param {Object} input.network from getNetwork()
 * @param {{tokenId: string, decimals: number}} input.funding from fundingFor()
 * @param {string|null} [input.auditTopicId] topic for the audit hook; omit to skip auditing
 * @param {'autonomous'|'returnBytes'} [input.mode]
 * @param {Function} [input.quote] replaces the SaucerSwap quote (tests build swaps offline)
 * @param {Object} [input.mirrornodeService] replaces the kit's mirror reads (tests supply token decimals)
 */
export const createKit = ({ client, agentAccountId, network, funding, auditTopicId = null, mode = AgentMode.AUTONOMOUS, quote, mirrornodeService }) => {
  const limits = { maxFundingUnits: Number.POSITIVE_INFINITY, maxTinybar: Number.POSITIVE_INFINITY }
  const hooks = [new DripwiseSpendPolicy({ agentAccountId, routerId: network.swapRouter, funding, limits })]
  if (auditTopicId && mode === AgentMode.AUTONOMOUS) hooks.push(new HcsAuditTrailHook(MONEY_TOOLS, auditTopicId))

  const context = { mode, accountId: agentAccountId, hooks, ...(mirrornodeService ? { mirrornodeService } : {}) }
  const tools = new Map(
    [coreConsensusPlugin, coreAccountPlugin, coreTokenPlugin, dripwisePlugin({ network, quote })]
      .flatMap((plugin) => plugin.tools(context))
      .map((tool) => [tool.method, tool]),
  )

  /** Runs one kit tool. The kit returns failures as results; this turns them back into errors. */
  const run = async (method, params) => {
    const tool = tools.get(method)
    if (!tool) throw new Error(`Unknown Agent Kit tool ${method}`)
    const result = await tool.execute(client, context, params)
    if (result?.raw?.status === TOOL_STATUS.ERROR) throw new Error(result.raw.error || `${method} failed`)
    // Return-bytes mode hands back the unsigned transaction envelope itself
    if (mode !== AgentMode.AUTONOMOUS) return result
    if (result?.raw?.status !== 'SUCCESS') throw new Error(result?.humanMessage || `${method} failed`)
    return result.raw
  }

  return {
    run,
    limits,
    tools: [...tools.keys()],
    /** Keep the per-action ceiling at a fixed USD amount (the HBAR one follows the HBAR price) */
    setMaxUsd: (usd, hbarUsd) => {
      limits.maxFundingUnits = Math.floor(usd * 10 ** funding.decimals)
      limits.maxTinybar = hbarUsd > 0 ? Math.floor((usd / hbarUsd) * 1e8) : Number.POSITIVE_INFINITY
    },
  }
}
