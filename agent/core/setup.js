/**
 * First-run setup, so the operator never copies IDs around: on start the agent creates its three
 * topics (through the Hedera Agent Kit) and its HCS-14 identity if they do not exist yet, and saves them per network in
 * agent/data/setup.json, which the website reads too. Each step is saved the moment it lands,
 * so a crash halfway never creates a second topic.
 *   - Ledger topic: only the agent's key can write, so every decision record is the agent's.
 *   - Plans topic: open to anyone; the paying wallet is the plan's owner.
 *   - Audit topic: the Agent Kit's HcsAuditTrailHook logs every HBAR-moving tool call to it.
 */

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'

const DATA_DIR = new URL('../data/', import.meta.url)
const SETUP_URL = new URL('setup.json', DATA_DIR)

const readAll = () => {
  try {
    return JSON.parse(readFileSync(SETUP_URL, 'utf8'))
  } catch {
    return {}
  }
}

const writeAll = (all) => {
  mkdirSync(DATA_DIR, { recursive: true })
  const tmp = new URL('setup.json.tmp', DATA_DIR)
  writeFileSync(tmp, JSON.stringify(all, null, 2))
  renameSync(tmp, SETUP_URL)
}

export const loadSetup = (network) => readAll()[network] ?? {}

const saveSetup = (network, setup) => writeAll({ ...readAll(), [network]: setup })

/**
 * @param {Object} input
 * @param {Object} input.network from getNetwork()
 * @param {Object} input.config from loadConfig()
 * @param {Object} input.kit from createKit(), signing as the agent
 * @param {(record: object) => void} input.log
 * @returns {Promise<{agentAccountId: string, ledgerTopicId: string, plansTopicId: string, auditTopicId: string, uaid: string}>}
 */
export const ensureSetup = async ({ network, config, kit, log }) => {
  const { CREATE_TOPIC_TOOL } = await import('../hedera/kit.js')
  const setup = { ...loadSetup(network.name), agentAccountId: config.agentAccountId }
  const save = () => saveSetup(network.name, setup)

  // Hedera Agent Kit create_topic_tool. The agent's key administers every topic; only open
  // topics (plans) skip the submit key.
  const createTopic = async (topicMemo, agentOnly) => {
    const raw = await kit.run(CREATE_TOPIC_TOOL, { topicMemo, adminKey: true, submitKey: agentOnly })
    return raw.topicId.toString()
  }

  if (config.ledgerTopicId) setup.ledgerTopicId = config.ledgerTopicId
  if (!setup.ledgerTopicId) {
    setup.ledgerTopicId = await createTopic(`Dripwise decision ledger · agent ${config.agentAccountId}`, true)
    log({ type: 'setup', at: Date.now(), created: 'ledger topic', topicId: setup.ledgerTopicId })
    save()
  }

  if (config.plansTopicId) setup.plansTopicId = config.plansTopicId
  if (!setup.plansTopicId) {
    setup.plansTopicId = await createTopic(`Dripwise plans · agent ${config.agentAccountId}`, false)
    log({ type: 'setup', at: Date.now(), created: 'plans topic', topicId: setup.plansTopicId })
    save()
  }

  // The Agent Kit's HcsAuditTrailHook writes every HBAR-moving tool call here
  if (!setup.auditTopicId) {
    setup.auditTopicId = await createTopic(`Dripwise Agent Kit audit trail · agent ${config.agentAccountId}`, true)
    log({ type: 'setup', at: Date.now(), created: 'audit topic', topicId: setup.auditTopicId })
    save()
  }

  if (!setup.uaid) {
    const { HCS14Client } = await import('@hashgraphonline/standards-sdk')
    setup.uaid = await new HCS14Client().createUaid(
      { registry: 'dripwise', name: 'Dripwise', version: '1.0.0', protocol: 'hcs-10', nativeId: `hedera:${network.name}:${config.agentAccountId}`, skills: [] },
      { uid: 'dripwise' },
    )
    save()
  }

  if (!setup.identityAnnouncedAt) {
    const { publish } = await import('../hedera/hcs.js')
    const site = process.env.NEXT_PUBLIC_SITE_URL || 'https://dripwise.trade'
    await publish({
      kit,
      topicId: setup.ledgerTopicId,
      record: {
        type: 'identity',
        at: Date.now(),
        uaid: setup.uaid,
        account: config.agentAccountId,
        plansTopicId: setup.plansTopicId,
        auditTopicId: setup.auditTopicId,
        profile: `${site}/.well-known/agent.json`,
        description: 'Smart DCA agent: sizes each buy from price, volatility and news, within each user\'s own allowance.',
      },
    })
    setup.identityAnnouncedAt = Date.now()
    log({ type: 'setup', at: Date.now(), announced: setup.uaid })
    save()
  }

  return setup
}
