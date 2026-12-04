/**
 * The public ledger. Every decision, approval request and outcome becomes one HCS message:
 * consensus-timestamped, ordered and permanent, readable by anyone through the mirror node.
 */

import { TopicId, TopicMessageSubmitTransaction } from '@hiero-ledger/sdk'

export const LEDGER_VERSION = 1

/** Submits one JSON record. The SDK chunks anything over HCS's 1 KB message size. */
export const publish = async ({ client, topicId, record }) => {
  const message = JSON.stringify({ v: LEDGER_VERSION, ...record })
  const response = await new TopicMessageSubmitTransaction()
    .setTopicId(TopicId.fromString(topicId))
    .setMessage(message)
    .setMaxChunks(4)
    .execute(client)
  const receipt = await response.getReceipt(client)
  return { txId: response.transactionId.toString(), sequence: receipt.topicSequenceNumber?.toString() ?? null }
}
