/**
 * Mirror node reads: the allowance left, token association, schedules and topic messages.
 * Read-only REST; no key, no fees.
 */

const ATTEMPTS = 3

/** One mirror read. Network blips ("fetch failed", timeouts, 5xx) are retried; a 4xx is not. */
const get = async (network, path) => {
  for (let attempt = 1; ; attempt++) {
    let response
    try {
      response = await fetch(`${network.mirror}${path}`, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(15_000),
      })
    } catch (error) {
      if (attempt >= ATTEMPTS) throw new Error(`Mirror unreachable for ${path}: ${error.cause?.code ?? error.message}`)
      await new Promise((resolve) => setTimeout(resolve, 1000 * attempt))
      continue
    }
    if (response.status === 404) return null
    if (response.status >= 500 && attempt < ATTEMPTS) {
      await new Promise((resolve) => setTimeout(resolve, 1000 * attempt))
      continue
    }
    if (!response.ok) throw new Error(`Mirror ${response.status} for ${path}`)
    return response.json()
  }
}

/** An account's balance of a token, in whole tokens (0 when it holds none) */
export const tokenBalance = async (network, accountId, token) => {
  const data = await get(network, `/api/v1/accounts/${accountId}/tokens?token.id=${token.tokenId}`)
  const held = data?.tokens?.find((item) => item.token_id === token.tokenId)
  return held ? Number(held.balance) / 10 ** token.decimals : 0
}

/**
 * How much of a token the owner still lets the spender use, in whole tokens (0 with no allowance).
 * The mirror's `amount` is what is left; `amount_granted` is what was first approved.
 */
export const tokenAllowanceLeft = async (network, ownerId, spenderId, token) => {
  const data = await get(network, `/api/v1/accounts/${ownerId}/allowances/tokens?spender.id=${spenderId}&token.id=${token.tokenId}`)
  const allowance = data?.allowances?.find((item) => item.spender === spenderId && item.token_id === token.tokenId)
  return allowance ? Number(allowance.amount) / 10 ** token.decimals : 0
}

/** Whether an account is associated with a token. Approving an allowance needs this; auto-association is not enough. */
export const isAssociated = async (network, accountId, tokenId) => {
  const tokens = await get(network, `/api/v1/accounts/${accountId}/tokens?token.id=${tokenId}`)
  return Boolean(tokens?.tokens?.length)
}

/** Whether an account can receive a token (associated, or has free auto-association slots) */
export const canReceiveToken = async (network, accountId, tokenId) => {
  if (await isAssociated(network, accountId, tokenId)) return true
  const account = await get(network, `/api/v1/accounts/${accountId}`)
  return account?.max_automatic_token_associations === -1
}

/** The account's EVM address, falling back to its long-zero form */
export const evmAddressOf = async (network, accountId) => {
  const account = await get(network, `/api/v1/accounts/${accountId}`)
  return account?.evm_address ?? null
}

/** The account's public key, as the mirror reports it ({ _type, key }) */
export const accountKey = async (network, accountId) => {
  const account = await get(network, `/api/v1/accounts/${accountId}`)
  return account?.key ?? null
}

/** @returns {Promise<'executed'|'deleted'|'expired'|'pending'|'unknown'>} */
export const scheduleStatus = async (network, scheduleId) => {
  const schedule = await get(network, `/api/v1/schedules/${scheduleId}`)
  if (!schedule) return 'unknown'
  if (schedule.executed_timestamp) return 'executed'
  if (schedule.deleted) return 'deleted'
  if (schedule.expiration_time && Number(schedule.expiration_time) * 1000 < Date.now()) return 'expired'
  return 'pending'
}

/** Newest-first messages from a topic, decoded from base64 and parsed as JSON where possible */
export const topicMessages = async (network, topicId, limit = 50) => {
  const data = await get(network, `/api/v1/topics/${topicId}/messages?order=desc&limit=${limit}`)
  return (data?.messages ?? []).map((message) => {
    const text = Buffer.from(message.message, 'base64').toString('utf8')
    let body = null
    try {
      body = JSON.parse(text)
    } catch {
      // Not ours, or chunked beyond what one record holds: keep the raw text
    }
    return { sequence: message.sequence_number, consensusAt: message.consensus_timestamp, payer: message.payer_account_id, body, text }
  })
}
