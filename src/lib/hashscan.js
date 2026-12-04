/** HashScan links. Transaction IDs arrive as 0.0.123@1700000000.000000001. */
export const txUrl = (hashscan, txId) => {
  if (!txId) return null
  const [account, time] = txId.split('@')
  if (!time) return `${hashscan}/transaction/${txId}`
  const [seconds, nanos] = time.split('.')
  return `${hashscan}/transaction/${account}-${seconds}-${nanos}`
}

export const accountUrl = (hashscan, id) => (id ? `${hashscan}/account/${id}` : null)
export const topicUrl = (hashscan, id) => (id ? `${hashscan}/topic/${id}` : null)
export const scheduleUrl = (hashscan, id) => (id ? `${hashscan}/schedule/${id}` : null)
