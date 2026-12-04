/**
 * One-time setup: creates the agent's two HCS topics and prints the env lines to add.
 *   - Ledger topic: anyone can read; only the agent's key can write, so the record is the agent's.
 *   - Control topic: only the OWNER's key can write, so pausing is authenticated onchain.
 *
 *   node --env-file=.env.local agent/scripts/create-topics.js
 */

import { Hbar, PublicKey, TopicCreateTransaction } from '@hiero-ledger/sdk'
import { loadConfig } from '../config.js'
import { getNetwork } from '../hedera/network.js'
import { createAgentClient } from '../hedera/client.js'
import { accountKey } from '../hedera/mirror.js'

const network = getNetwork()
const config = loadConfig()
const { client, key } = createAgentClient(network, config)

const ownerKeyInfo = await accountKey(network, config.ownerAccountId)
if (!ownerKeyInfo?.key) throw new Error(`Could not read the owner's key for ${config.ownerAccountId} from the mirror node`)
const ownerKey =
  ownerKeyInfo._type === 'ECDSA_SECP256K1'
    ? PublicKey.fromStringECDSA(ownerKeyInfo.key)
    : ownerKeyInfo._type === 'ED25519'
      ? PublicKey.fromStringED25519(ownerKeyInfo.key)
      : null
if (!ownerKey) throw new Error(`Owner key type ${ownerKeyInfo._type} is not a single key; set the control topic up by hand`)

const create = async (memo, submitKey) => {
  const response = await new TopicCreateTransaction()
    .setTopicMemo(memo)
    .setSubmitKey(submitKey)
    .setAdminKey(key.publicKey)
    .setMaxTransactionFee(new Hbar(5))
    .execute(client)
  return (await response.getReceipt(client)).topicId.toString()
}

const logTopicId = await create(`Dripwise decision ledger · agent ${config.agentAccountId}`, key.publicKey)
const controlTopicId = await create(`Dripwise control · owner ${config.ownerAccountId}`, ownerKey)

console.log('\nAdd these to .env.local:\n')
console.log(`DRIPWISE_LOG_TOPIC_ID=${logTopicId}`)
console.log(`DRIPWISE_CONTROL_TOPIC_ID=${controlTopicId}`)
console.log(`\nLedger:  ${network.hashscan}/topic/${logTopicId}`)
console.log(`Control: ${network.hashscan}/topic/${controlTopicId}`)
client.close()
