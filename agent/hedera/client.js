import { AccountId, Client, PrivateKey } from '@hiero-ledger/sdk'

/**
 * Accepts the key formats the Hedera portal hands out: DER-encoded hex, or raw 32-byte hex with
 * a 0x prefix for ECDSA. An ECDSA key is what gives the agent an EVM address for the swap router.
 */
export const parsePrivateKey = (raw) => {
  const value = raw.trim()
  if (value.startsWith('0x')) return PrivateKey.fromStringECDSA(value.slice(2))
  return PrivateKey.fromStringDer(value)
}

/** An SDK client paying from and signing as the agent's own account */
export const createAgentClient = (network, config) => {
  const client = network.name === 'mainnet' ? Client.forMainnet() : Client.forTestnet()
  const key = parsePrivateKey(config.agentPrivateKey)
  client.setOperator(AccountId.fromString(config.agentAccountId), key)
  return { client, key }
}
