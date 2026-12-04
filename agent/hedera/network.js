/**
 * Per-network constants. Contract and token IDs are SaucerSwap's published deployments
 * (docs.saucerswap.finance/developers/contracts).
 */

export const NETWORKS = {
  testnet: {
    chainId: 296,
    jsonRpc: 'https://testnet.hashio.io/api',
    mirror: 'https://testnet.mirrornode.hedera.com',
    hashscan: 'https://hashscan.io/testnet',
    swapRouter: '0.0.1414040',
    quoter: '0.0.1390002',
    whbarToken: '0.0.15058',
  },
  mainnet: {
    chainId: 295,
    jsonRpc: 'https://mainnet.hashio.io/api',
    mirror: 'https://mainnet-public.mirrornode.hedera.com',
    hashscan: 'https://hashscan.io/mainnet',
    swapRouter: '0.0.3949434',
    quoter: '0.0.3949424',
    whbarToken: '0.0.1456986',
  },
}

// SaucerSwap V2 fee tiers, in hundredths of a basis point
export const FEE_TIERS = [500, 1500, 3000, 10000]

/** 0.0.1234 → its long-zero EVM address */
export const toEvmAddress = (entityId) => `0x${BigInt(String(entityId).split('.')[2]).toString(16).padStart(40, '0')}`

export const getNetwork = (name = process.env.HEDERA_NETWORK || 'testnet') => {
  const network = NETWORKS[name]
  if (!network) throw new Error(`Unknown HEDERA_NETWORK "${name}"`)
  return {
    name,
    ...network,
    jsonRpc: process.env.HEDERA_JSON_RPC || network.jsonRpc,
    mirror: process.env.HEDERA_MIRROR_URL || network.mirror,
  }
}
