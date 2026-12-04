import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { AgentMode } from '@hashgraph/hedera-agent-kit'
import { Client, Transaction } from '@hiero-ledger/sdk'
import { createKit } from '../hedera/kit.js'
import { refundOwner } from '../hedera/swap.js'
import { publish } from '../hedera/hcs.js'

// Return-bytes mode builds every transaction without signing or sending it: offline, no keys
const AGENT = '0.0.5005'
const OWNER = '0.0.7007'
const network = { name: 'testnet', whbarToken: '0.0.15058', swapRouter: '0.0.1414040' }
const client = Client.forTestnet()
after(() => client.close())
const makeKit = () => createKit({ client, agentAccountId: AGENT, network, mode: AgentMode.RETURN_BYTES })

/** HBAR legs of a built TransferTransaction, as {account: tinybar} */
const legs = (envelope) => {
  const tx = Transaction.fromBytes(envelope.bytes)
  return { tx, transfers: Object.fromEntries([...tx.hbarTransfers].map(([account, hbar]) => [account.toString(), Number(hbar.toTinybars().toString())])) }
}

test('the kit loads the core tools plus the Dripwise SaucerSwap tool', () => {
  const kit = makeKit()
  for (const method of ['create_topic_tool', 'submit_topic_message_tool', 'transfer_hbar_tool', 'transfer_hbar_with_allowance_tool', 'dripwise_saucerswap_buy_tool']) {
    assert.ok(kit.tools.includes(method), method)
  }
})

test('a pull moves exactly the buy from the owner to the agent, under the allowance', async () => {
  const kit = makeKit()
  // The same call pullFromAllowance makes
  const envelope = await kit.run('transfer_hbar_with_allowance_tool', { sourceAccountId: OWNER, transfers: [{ accountId: AGENT, amount: 0.25 }] })
  const { tx, transfers } = legs(envelope)
  assert.equal(envelope.type, 'TransferTransaction')
  assert.equal(envelope.payerAccountId, AGENT)
  assert.deepEqual(transfers, { [AGENT]: 25_000_000, [OWNER]: -25_000_000 })
  assert.ok([...tx.hbarTransfersList].some((transfer) => transfer.isApproved && transfer.accountId.toString() === OWNER))
})

test('the spend policy blocks an allowance pull that pays anyone but the agent', async () => {
  const kit = makeKit()
  await assert.rejects(
    kit.run('transfer_hbar_with_allowance_tool', { sourceAccountId: OWNER, transfers: [{ accountId: '0.0.6666', amount: 1 }] }),
    /blocked by policy: Dripwise Spend Policy/,
  )
})

test('the spend policy blocks any movement over the USD ceiling', async () => {
  const kit = makeKit()
  kit.setMaxUsd(1500, 0.05) // 30,000 HBAR at $0.05
  await assert.rejects(refundOwner({ kit, ownerId: OWNER, tinybar: 30_001 * 1e8 }), /blocked by policy/)
  const envelope = await kit.run('transfer_hbar_tool', { transfers: [{ accountId: OWNER, amount: 29_999 }] })
  assert.deepEqual(legs(envelope).transfers, { [OWNER]: 29_999 * 1e8, [AGENT]: -29_999 * 1e8 })
})

test('a refund pays the owner from the agent', async () => {
  const kit = makeKit()
  const envelope = await kit.run('transfer_hbar_tool', { transfers: [{ accountId: OWNER, amount: 0.5 }], transactionMemo: 'dripwise: refund failed buy' })
  const { tx, transfers } = legs(envelope)
  assert.deepEqual(transfers, { [OWNER]: 50_000_000, [AGENT]: -50_000_000 })
  assert.equal(tx.transactionMemo, 'dripwise: refund failed buy')
})

test('a decision record becomes one topic message', async () => {
  const kit = makeKit()
  await publish({ kit, topicId: '0.0.9009', record: { type: 'decision', id: 'x' } })
  const envelope = await kit.run('submit_topic_message_tool', { topicId: '0.0.9009', message: JSON.stringify({ v: 1, type: 'decision' }) })
  assert.equal(envelope.type, 'TopicMessageSubmitTransaction')
})
