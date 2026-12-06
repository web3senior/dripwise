/**
 * Runs once when the server starts, after .env.local is loaded. On a network that only reaches
 * Hedera through a proxy, HTTPS_PROXY in .env.local routes the server's fetches (mirror node,
 * relay) through it. With no proxy set this does nothing.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') await import('./lib/proxy-node')
}
