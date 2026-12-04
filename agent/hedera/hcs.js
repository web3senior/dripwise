/**
 * The public ledger. Every decision, approval request and outcome becomes one HCS message:
 * consensus-timestamped, ordered and permanent, readable by anyone through the mirror node.
 * Submitted with the Hedera Agent Kit's submit_topic_message_tool; the SDK chunks anything over
 * HCS's 1 KB message size.
 */

import { SUBMIT_TOPIC_MESSAGE_TOOL } from './kit.js'

export const LEDGER_VERSION = 1

/** Submits one JSON record */
export const publish = async ({ kit, topicId, record }) => {
  const raw = await kit.run(SUBMIT_TOPIC_MESSAGE_TOOL, { topicId, message: JSON.stringify({ v: LEDGER_VERSION, ...record }) })
  return { txId: raw.transactionId }
}
