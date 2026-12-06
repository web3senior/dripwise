import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { AgentMode } from '@hashgraph/hedera-agent-kit'
import { Client, PrivateKey, Transaction } from '@hiero-ledger/sdk'
import { ethers } from 'ethers'
import { createKit } from '../hedera/kit.js'
import { routerInterface } from '../hedera/plugin.js'
import { toEvmAddress } from '../hedera/network.js'
import { publish } from '../hedera/hcs.js'

// Return-bytes mode builds every transaction without signing or sending it: offline, no keys
const AGENT = '0.0.5005'
const OWNER = '0.0.7007'
const USDC = '0.0.429274'
const WHBAR = '0.0.15058'
const SAUCE = '0.0.1183558'
const ROUTER = '0.0.1414040'
const network = { name: 'testnet', whbarToken: WHBAR, swapRouter: ROUTER }
const funding = { symbol: 'USDC', tokenId: USDC, decimals: 6 }
const client = Client.forTestnet()
after(() => client.close())

// The kit reads token decimals and the agent's key from the mirror node; offline, every token
// here has 6 decimals and the agent has a throwaway key
const agentKey = PrivateKey.generateECDSA().publicKey
const mirrornodeService = {
  getTokenInfo: async () => ({ decimals: '6' }),
  getAccount: async (accountId) => ({ accountId, accountPublicKey: agentKey.toStringDer() }),
}
// A fixed SaucerSwap quote: 1,000,000 of the output's smallest unit
const quote = async () => 1_000_000n
const makeKit = () => createKit({ client, agentAccountId: AGENT, network, funding, mode: AgentMode.RETURN_BYTES, quote, mirrornodeService })

/** Token legs of a built TransferTransaction: {account: units}, plus which accounts were approved spends */
const tokenLegs = (envelope, tokenId = USDC) => {
  const tx = Transaction.fromBytes(envelope.bytes)
  const legs = {}
  for (const [token, accounts] of tx.tokenTransfers) {
    if (token.toString() !== tokenId) continue
    for (const [account, amount] of accounts) legs[account.toString()] = Number(amount.toString())
  }
  const approved = (tx._tokenTransfers ?? []).filter((transfer) => transfer.isApproved).map((transfer) => transfer.accountId.toString())
  return { tx, legs, approved }
}

/** The router calls inside a built swap */
const swapCalls = (envelope) => {
  const tx = Transaction.fromBytes(envelope.bytes)
  const [calls] = routerInterface.decodeFunctionData('multicall', ethers.hexlify(tx.functionParameters))
  return { tx, calls: calls.map((data) => routerInterface.parseTransaction({ data })) }
}

const buy = (overrides = {}) => ({
  symbol: 'HBAR',
  decimals: 8,
  tokens: [USDC, WHBAR],
  fees: [1500],
  amountIn: 10_000_000,
  deliverHbar: true,
  recipientEvm: toEvmAddress(OWNER),
  maxSlippage: 0.02,
  ...overrides,
})

test('the kit loads the token tools and the Dripwise SaucerSwap tool', () => {
  const kit = makeKit()
  for (const method of [
    'create_topic_tool',
    'submit_topic_message_tool',
    'transfer_fungible_token_with_allowance_tool',
    'transfer_fungible_token_tool',
    'approve_token_allowance_tool',
    'associate_token_tool',
    'dripwise_saucerswap_buy_tool',
  ]) {
    assert.ok(kit.tools.includes(method), method)
  }
})

test('a pull moves exactly the buy in USDC from the owner to the agent, under the allowance', async () => {
  const kit = makeKit()
  // The same call pullFromAllowance makes
  const envelope = await kit.run('transfer_fungible_token_with_allowance_tool', { tokenId: USDC, sourceAccountId: OWNER, transfers: [{ accountId: AGENT, amount: 12.5 }] })
  const { legs, approved } = tokenLegs(envelope)
  assert.equal(envelope.type, 'TransferTransaction')
  assert.equal(envelope.payerAccountId, AGENT)
  assert.deepEqual(legs, { [AGENT]: 12_500_000, [OWNER]: -12_500_000 })
  assert.deepEqual(approved, [OWNER])
})

test('the spend policy blocks a pull that pays anyone but the agent', async () => {
  const kit = makeKit()
  await assert.rejects(
    kit.run('transfer_fungible_token_with_allowance_tool', { tokenId: USDC, sourceAccountId: OWNER, transfers: [{ accountId: '0.0.6666', amount: 1 }] }),
    /blocked by policy: Dripwise Spend Policy/,
  )
})

test('the spend policy blocks any token but the funding stablecoin', async () => {
  const kit = makeKit()
  await assert.rejects(
    kit.run('transfer_fungible_token_with_allowance_tool', { tokenId: SAUCE, sourceAccountId: OWNER, transfers: [{ accountId: AGENT, amount: 1 }] }),
    /blocked by policy/,
  )
})

test('the spend policy blocks any movement over the USD ceiling', async () => {
  const kit = makeKit()
  kit.setMaxUsd(1500, 0.05)
  await assert.rejects(kit.run('transfer_fungible_token_tool', { tokenId: USDC, transfers: [{ accountId: OWNER, amount: 1500.01 }] }), /blocked by policy/)
  await assert.rejects(kit.run('dripwise_saucerswap_buy_tool', buy({ amountIn: 1_500_000_001 })), /blocked by policy/)
  const envelope = await kit.run('transfer_fungible_token_tool', { tokenId: USDC, transfers: [{ accountId: OWNER, amount: 1499 }] })
  assert.deepEqual(tokenLegs(envelope).legs, { [OWNER]: 1_499_000_000, [AGENT]: -1_499_000_000 })
})

test('a refund pays the owner back in USDC from the agent', async () => {
  const kit = makeKit()
  const envelope = await kit.run('transfer_fungible_token_tool', { tokenId: USDC, transfers: [{ accountId: OWNER, amount: 0.5 }], transactionMemo: 'dripwise: refund failed buy' })
  const { tx, legs } = tokenLegs(envelope)
  assert.deepEqual(legs, { [OWNER]: 500_000, [AGENT]: -500_000 })
  assert.equal(tx.transactionMemo, 'dripwise: refund failed buy')
})

test('buying HBAR swaps USDC to WHBAR at the router, then unwraps native HBAR to the owner', async () => {
  const kit = makeKit()
  const envelope = await kit.run('dripwise_saucerswap_buy_tool', buy())
  const { tx, calls } = swapCalls(envelope)
  assert.equal(envelope.type, 'ContractExecuteTransaction')
  assert.equal(tx.contractId.toString(), ROUTER)
  // Nothing is paid in HBAR: the router pulls the USDC under the agent's token allowance
  assert.equal(Number(tx.payableAmount.toTinybars().toString()), 0)

  assert.deepEqual(calls.map((call) => call.name), ['exactInput', 'unwrapWHBAR'])
  const [swap] = calls[0].args
  assert.equal(swap.path, ethers.solidityPacked(['address', 'uint24', 'address'], [toEvmAddress(USDC), 1500, toEvmAddress(WHBAR)]))
  assert.equal(swap.recipient.toLowerCase(), toEvmAddress(ROUTER))
  assert.equal(swap.amountIn, 10_000_000n)
  assert.equal(swap.amountOutMinimum, 980_000n) // the 1,000,000 quote less 2%
  assert.equal(calls[1].args.amountMinimum, 980_000n)
  assert.equal(calls[1].args.recipient.toLowerCase(), toEvmAddress(OWNER))
})

test('buying a token routes USDC → WHBAR → token straight to the owner', async () => {
  const kit = makeKit()
  const envelope = await kit.run('dripwise_saucerswap_buy_tool', buy({ symbol: 'SAUCE', decimals: 6, tokens: [USDC, WHBAR, SAUCE], fees: [1500, 3000], deliverHbar: false }))
  const { calls } = swapCalls(envelope)
  assert.deepEqual(calls.map((call) => call.name), ['exactInput'])
  const [swap] = calls[0].args
  assert.equal(swap.path, ethers.solidityPacked(['address', 'uint24', 'address', 'uint24', 'address'], [toEvmAddress(USDC), 1500, toEvmAddress(WHBAR), 3000, toEvmAddress(SAUCE)]))
  assert.equal(swap.recipient.toLowerCase(), toEvmAddress(OWNER))
})

test('the spend policy blocks a swap that does not spend the funding stablecoin', async () => {
  const kit = makeKit()
  await assert.rejects(kit.run('dripwise_saucerswap_buy_tool', buy({ tokens: [SAUCE, WHBAR] })), /blocked by policy/)
})

test('the agent may let only the SaucerSwap router spend its USDC', async () => {
  const kit = makeKit()
  const envelope = await kit.run('approve_token_allowance_tool', { spenderAccountId: ROUTER, tokenApprovals: [{ tokenId: USDC, amount: 1000 }] })
  assert.equal(envelope.type, 'AccountAllowanceApproveTransaction')
  await assert.rejects(kit.run('approve_token_allowance_tool', { spenderAccountId: '0.0.6666', tokenApprovals: [{ tokenId: USDC, amount: 1000 }] }), /blocked by policy/)
  await assert.rejects(kit.run('approve_token_allowance_tool', { spenderAccountId: ROUTER, tokenApprovals: [{ tokenId: SAUCE, amount: 1000 }] }), /blocked by policy/)
})

test('a decision record becomes one topic message', async () => {
  const kit = makeKit()
  await publish({ kit, topicId: '0.0.9009', record: { type: 'decision', id: 'x' } })
  const envelope = await kit.run('submit_topic_message_tool', { topicId: '0.0.9009', message: JSON.stringify({ v: 1, type: 'decision' }) })
  assert.equal(envelope.type, 'TopicMessageSubmitTransaction')
})

test('a big buy schedules a USDC transfer from the owner that only their signature can release', async () => {
  const kit = makeKit()
  // The same call scheduleOwnerTransfer makes
  const envelope = await kit.run('transfer_fungible_token_tool', {
    tokenId: USDC,
    senderAccountId: OWNER,
    transfers: [{ accountId: AGENT, amount: 30 }],
    transactionMemo: 'dripwise x: buy 30 USD of HBAR',
    schedulingParams: { isScheduled: true, adminKey: false, payerAccountId: AGENT, expirationTime: new Date(Date.now() + 3600e3).toISOString(), waitForExpiry: false },
  })
  assert.equal(envelope.type, 'ScheduleCreateTransaction')
  const schedule = Transaction.fromBytes(envelope.bytes)
  // No admin key: nobody, the agent included, can change the schedule once it exists
  assert.equal(schedule.adminKey ?? null, null)
  assert.equal(schedule.payerAccountId?.toString(), AGENT)
  // The SDK keeps the decoded inner transfer on a private field; it has no public getter
  const legs = {}
  for (const [, accounts] of schedule._scheduledTransaction.tokenTransfers) {
    for (const [account, amount] of accounts) legs[account.toString()] = Number(amount.toString())
  }
  assert.deepEqual(legs, { [AGENT]: 30_000_000, [OWNER]: -30_000_000 })
})
