/**
 * Every transaction the agent signs goes through the Hedera Agent Kit (@hashgraph/hedera-agent-kit):
 * the core consensus and account tools, plus Dripwise's own SaucerSwap tool (plugin.js). Dripwise
 * calls the tools straight from its rules, with no chat loop: the language model only scores news.
 *
 * Two kit features guard the money on every call:
 *   - DripwiseSpendPolicy, a kit policy, blocks any HBAR movement over the per-action ceiling, and
 *     any allowance pull that pays someone other than the agent, before a transaction is built.
 *   - HcsAuditTrailHook writes each money-moving call to a public audit topic.
 */

import { AbstractPolicy, AgentMode, TOOL_STATUS } from '@hashgraph/hedera-agent-kit'
import {
  CREATE_TOPIC_TOOL,
  SUBMIT_TOPIC_MESSAGE_TOOL,
  TRANSFER_HBAR_TOOL,
  TRANSFER_HBAR_WITH_ALLOWANCE_TOOL,
  coreAccountPlugin,
  coreConsensusPlugin,
} from '@hashgraph/hedera-agent-kit/plugins'
import { HcsAuditTrailHook } from '@hashgraph/hedera-agent-kit/hooks'
import { SAUCERSWAP_BUY_TOOL, dripwisePlugin } from './plugin.js'

export { CREATE_TOPIC_TOOL, SAUCERSWAP_BUY_TOOL, SUBMIT_TOPIC_MESSAGE_TOOL, TRANSFER_HBAR_TOOL, TRANSFER_HBAR_WITH_ALLOWANCE_TOOL }

/** The tools that move HBAR: audited, and checked by the spend policy */
export const MONEY_TOOLS = [TRANSFER_HBAR_WITH_ALLOWANCE_TOOL, TRANSFER_HBAR_TOOL, SAUCERSWAP_BUY_TOOL]

const tinybarOf = (hbar) => Number(hbar.toTinybars().toString())

/** HBAR paid out to recipients by a normalised transfer (the source's negative leg excluded) */
const paidOut = (params) => (params.hbarTransfers ?? []).map((transfer) => tinybarOf(transfer.amount)).filter((tinybar) => tinybar > 0)

/**
 * Hard ceilings, enforced by the kit before any transaction is built.
 * `limits.maxTinybar` is refreshed each cycle from the HBAR price, so it stays a fixed USD amount.
 */
export class DripwiseSpendPolicy extends AbstractPolicy {
  name = 'Dripwise Spend Policy'
  relevantTools = MONEY_TOOLS

  constructor({ agentAccountId, limits }) {
    super()
    this.agentAccountId = agentAccountId
    this.limits = limits
    this.description = 'One action moves at most the per-buy ceiling, and allowance pulls only pay the agent'
  }

  shouldBlockPostParamsNormalization({ normalisedParams: params }, method) {
    const max = this.limits.maxTinybar
    if (method === SAUCERSWAP_BUY_TOOL) return params.tinybar > max
    const payouts = paidOut(params)
    const total = payouts.reduce((sum, tinybar) => sum + tinybar, 0)
    if (total > max || payouts.length !== 1) return true
    // Pulling under a user's allowance may only ever pay the agent itself
    if (method === TRANSFER_HBAR_WITH_ALLOWANCE_TOOL) {
      return params.hbarTransfers.some((transfer) => String(transfer.accountId) !== this.agentAccountId)
    }
    return false
  }
}

/**
 * @param {Object} input
 * @param {import('@hiero-ledger/sdk').Client} input.client operator client (autonomous) or a bare client (return-bytes)
 * @param {string} input.agentAccountId
 * @param {Object} input.network from getNetwork()
 * @param {string|null} [input.auditTopicId] topic for the audit hook; omit to skip auditing
 * @param {'autonomous'|'returnBytes'} [input.mode]
 */
export const createKit = ({ client, agentAccountId, network, auditTopicId = null, mode = AgentMode.AUTONOMOUS }) => {
  const limits = { maxTinybar: Number.POSITIVE_INFINITY }
  const hooks = [new DripwiseSpendPolicy({ agentAccountId, limits })]
  if (auditTopicId && mode === AgentMode.AUTONOMOUS) hooks.push(new HcsAuditTrailHook(MONEY_TOOLS, auditTopicId))

  const context = { mode, accountId: agentAccountId, hooks }
  const tools = new Map(
    [coreConsensusPlugin, coreAccountPlugin, dripwisePlugin({ network })].flatMap((plugin) => plugin.tools(context)).map((tool) => [tool.method, tool]),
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
    /** Keep the per-action ceiling at a fixed USD amount as the HBAR price moves */
    setMaxUsd: (usd, hbarUsd) => {
      limits.maxTinybar = hbarUsd > 0 ? Math.floor((usd / hbarUsd) * 1e8) : Number.POSITIVE_INFINITY
    },
  }
}
