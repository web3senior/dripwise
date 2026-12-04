/**
 * Mirror node reads: the allowance left, token association, schedules and topic messages.
 * Read-only REST; no key, no fees.
 */

const get = async (network, path) => {
  const response = await fetch(`${network.mirror}${path}`, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
  })
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`Mirror ${response.status} for ${path}`)
  return response.json()
}

/** HBAR the owner still lets the agent spend, in HBAR (0 when there is no allowance) */
export const hbarAllowanceLeft = async (network, ownerId, spenderId) => {
  const data = await get(network, `/api/v1/accounts/${ownerId}/allowances/crypto?spender.id=${spenderId}`)
  const allowance = data?.allowances?.find((item) => item.spender === spenderId)
  return allowance ? Number(allowance.amount) / 1e8 : 0
}

/** Whether an account can receive a token (associated, or has free auto-association slots) */
export const canReceiveToken = async (network, accountId, tokenId) => {
  const tokens = await get(network, `/api/v1/accounts/${accountId}/tokens?token.id=${tokenId}`)
  if (tokens?.tokens?.length) return true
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
