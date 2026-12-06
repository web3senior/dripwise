/**
 * Dripwise agent entry. The operator sets the agent's account in .env.local and starts it; on
 * first run it creates its topics and identity by itself. Users do everything else from the
 * dashboard.
 *   pnpm agent            run forever, sampling every DRIPWISE_SAMPLE_MINUTES
 *   pnpm agent:once       one cycle that buys for every active plan, then exit
 *   --dry-run             decide for a sample plan and print, sending nothing onchain
 */

import { loadConfig, loadTokens } from './config.js'
import { getNetwork } from './hedera/network.js'
import { runCycle, runManualBuys } from './core/loop.js'
import { ensureSetup } from './core/setup.js'
import { createModelClient } from '../src/lib/sentiment.js'
import { fundingFor } from '../src/lib/funding.js'

const args = new Set(process.argv.slice(2))
const once = args.has('--once')
const dryRun = args.has('--dry-run') || process.env.DRIPWISE_DRY_RUN === '1'

const network = getNetwork()
const config = loadConfig({ requireAccount: !dryRun })
const tokens = loadTokens(network.name)
const funding = fundingFor(network.name)

const log = (record) => console.log(JSON.stringify(record))

/** Hedera functions, gathered so the loop can run without them in dry-run */
const loadChain = async () => {
  const [{ createAgentClient }, { createKit }, swap, schedule, hcs, mirror] = await Promise.all([
    import('./hedera/client.js'),
    import('./hedera/kit.js'),
    import('./hedera/swap.js'),
    import('./hedera/schedule.js'),
    import('./hedera/hcs.js'),
    import('./hedera/mirror.js'),
  ])
  const { client, key } = createAgentClient(network, config)
  return { client, key, createKit, chain: { ...swap, ...schedule, ...hcs, ...mirror } }
}

/** A fetch that pays x402 invoices from the agent's own Hedera account */
const loadX402Fetch = async (key) => {
  if (!config.news.x402Url || !key) return null
  try {
    const [{ x402Client, wrapFetchWithPayment }, { createClientHederaSigner }, { ExactHederaScheme }] = await Promise.all([
      import('@x402/fetch'),
      import('@x402/hedera'),
      import('@x402/hedera/exact/client'),
    ])
    const signer = createClientHederaSigner(config.agentAccountId, key, { network: `hedera:${network.name}` })
    const client = new x402Client().register('hedera:*', new ExactHederaScheme(signer))
    return wrapFetchWithPayment(fetch, client)
  } catch (error) {
    log({ type: 'error', at: Date.now(), stage: 'x402', message: `x402 unavailable, using free feeds: ${error.message}` })
    return null
  }
}

const { client, key, chain, createKit } = dryRun ? { client: null, key: null, chain: null, createKit: null } : await loadChain()
// Setup creates the topics through the kit, then the working kit audits to the new audit topic
const kitFor = (auditTopicId) => createKit({ client, agentAccountId: config.agentAccountId, network, funding, auditTopicId })
const setup = dryRun ? null : await ensureSetup({ network, config, kit: kitFor(null), log })
const kit = dryRun ? null : kitFor(setup.auditTopicId)
if (kit) log({ type: 'kit', at: Date.now(), tools: kit.tools, auditTopicId: setup.auditTopicId })
const ctx = {
  config,
  setup,
  network,
  tokens,
  funding,
  chain,
  client,
  kit,
  model: createModelClient(),
  x402Fetch: await loadX402Fetch(key),
  log,
}

log({ type: 'start', at: Date.now(), network: network.name, dryRun, fundedWith: funding.symbol, tokens: tokens.map((token) => token.symbol), sentiment: Boolean(ctx.model), ...setup })

// The cycle and the buy-now check share the state file and the account, so they take turns
let queue = Promise.resolve()
const serial = (job) => (queue = queue.then(job, job))

const cycle = (forceBuy = false) =>
  serial(async () => {
    try {
      const result = await runCycle({ ...ctx, forceBuy })
      log({ type: 'cycle', at: Date.now(), plans: result.plans, due: result.due })
    } catch (error) {
      log({ type: 'error', at: Date.now(), stage: 'cycle', message: error.message })
    }
  })

const manual = () =>
  serial(async () => {
    try {
      const handled = await runManualBuys(ctx)
      if (handled) log({ type: 'manual', at: Date.now(), handled })
    } catch (error) {
      log({ type: 'error', at: Date.now(), stage: 'manual', message: error.message })
    }
  })

if (once) {
  await cycle(true)
  await manual()
  client?.close()
} else {
  let timer = null
  let manualTimer = null
  let stopping = false
  const tick = async () => {
    await cycle()
    if (!stopping) timer = setTimeout(tick, config.engine.sampleMinutes * 60_000)
  }
  const manualTick = async () => {
    await manual()
    if (!stopping) manualTimer = setTimeout(manualTick, config.engine.manualSeconds * 1000)
  }
  // Ctrl+C lets a buy in progress finish (a user's USDC may be with the agent); a second one forces
  const stop = async () => {
    if (stopping) {
      log({ type: 'stop', at: Date.now(), forced: true })
      process.exit(1)
    }
    stopping = true
    clearTimeout(timer)
    clearTimeout(manualTimer)
    log({ type: 'stopping', at: Date.now(), message: 'Finishing the current step. Press Ctrl+C again to force.' })
    await queue
    client?.close()
    log({ type: 'stop', at: Date.now() })
    process.exit(0)
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  tick()
  manualTick()
}
