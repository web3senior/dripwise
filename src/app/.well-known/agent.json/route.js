import { connection } from 'next/server'

/**
 * The agent's public profile: its HCS-14 UAID, accounts and where its decisions are recorded,
 * so other agents and directories can discover and verify it.
 */
export async function GET() {
  await connection()
  const network = process.env.HEDERA_NETWORK === 'mainnet' ? 'mainnet' : 'testnet'
  const site = process.env.NEXT_PUBLIC_SITE_URL || 'https://dripwise.trade'
  return Response.json({
    name: 'Dripwise',
    description: 'An AI agent that dollar-cost averages into tokens on Hedera, sizing each buy from price, volatility and news, inside an allowance its owner grants and can revoke.',
    url: site,
    did: process.env.DRIPWISE_UAID || null,
    uaid: process.env.DRIPWISE_UAID || null,
    network: `hedera:${network}`,
    account: process.env.DRIPWISE_AGENT_ACCOUNT_ID || null,
    ledgerTopicId: process.env.DRIPWISE_LOG_TOPIC_ID || null,
    capabilities: ['smart-dca', 'news-sentiment', 'saucerswap-v2', 'hcs-audit-trail', 'scheduled-approvals'],
    endpoints: { sentiment: `${site}/api/sentiment` },
  })
}
