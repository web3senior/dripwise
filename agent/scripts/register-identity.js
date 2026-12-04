/**
 * Gives the agent an HCS-14 Universal Agent ID (UAID). The ID is derived deterministically from
 * the agent's canonical fields, so it needs no registry; this script then announces it on the
 * agent's ledger topic, so the identity and the decisions share one public, signed record.
 *
 *   node --env-file=.env.local agent/scripts/register-identity.js
 *
 * Add the printed DRIPWISE_UAID to .env.local; the site serves it at /.well-known/agent.json.
 */

import { HCS14Client } from '@hashgraphonline/standards-sdk'
import { loadConfig } from '../config.js'
import { getNetwork } from '../hedera/network.js'
import { createAgentClient } from '../hedera/client.js'
import { publish } from '../hedera/hcs.js'

const network = getNetwork()
const config = loadConfig()
const site = process.env.NEXT_PUBLIC_SITE_URL || 'https://dripwise.trade'

const uaid = await new HCS14Client().createUaid(
  {
    registry: 'dripwise',
    name: 'Dripwise',
    version: '1.0.0',
    protocol: 'hcs-10',
    nativeId: `hedera:${network.name}:${config.agentAccountId}`,
    skills: [],
  },
  { uid: 'dripwise' },
)

console.log(`\nDRIPWISE_UAID=${uaid}\n`)

if (config.logTopicId) {
  const { client } = createAgentClient(network, config)
  const receipt = await publish({
    client,
    topicId: config.logTopicId,
    record: {
      type: 'identity',
      at: Date.now(),
      uaid,
      account: config.agentAccountId,
      owner: config.ownerAccountId,
      profile: `${site}/.well-known/agent.json`,
      description: 'Smart DCA agent: sizes each buy from price, volatility and news, within an owner-granted allowance.',
    },
  })
  console.log(`Announced on ${network.hashscan}/topic/${config.logTopicId} (sequence ${receipt.sequence})`)
  client.close()
} else {
  console.log('Set DRIPWISE_LOG_TOPIC_ID and rerun to announce the UAID on the ledger topic.')
}
