import { connection } from 'next/server'
import { getPublicData } from '@/lib/ledger'

/**
 * The agent's public profile: its HCS-14 UAID, account and the topics where plans and decisions
 * live, so other agents and directories can discover and verify it.
 */
export async function GET() {
  await connection()
  const { agent } = await getPublicData()
  const site = process.env.NEXT_PUBLIC_SITE_URL || 'https://dripwise.trade'
  return Response.json({
    name: 'Dripwise',
    description: 'An AI agent that dollar-cost averages into tokens on Hedera for anyone with a wallet, sizing each buy from price, volatility and news, inside an allowance each user grants and can revoke.',
    url: site,
    uaid: agent.uaid,
    network: `hedera:${agent.network}`,
    account: agent.agentAccountId,
    ledgerTopicId: agent.topicId,
    plansTopicId: agent.plansTopicId,
    // Every money-moving tool call, written by the Hedera Agent Kit's HcsAuditTrailHook
    auditTopicId: agent.auditTopicId,
    framework: '@hashgraph/hedera-agent-kit',
    capabilities: ['smart-dca', 'news-sentiment', 'saucerswap-v2', 'hcs-audit-trail', 'scheduled-approvals'],
    endpoints: { sentiment: `${site}/api/sentiment` },
  })
}
