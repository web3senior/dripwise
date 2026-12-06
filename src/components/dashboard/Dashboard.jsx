import { getPublicData } from '@/lib/ledger'
import { previewMessages } from '@/lib/preview'
import { WalletProvider } from '@/components/wallet/WalletProvider'
import MyDripwise from './MyDripwise'

const MODE_NOTE = {
  preview: 'Preview · nothing is sent onchain',
  error: 'Could not reach Hedera. Try again in a moment.',
}

export default async function Dashboard() {
  const data = await getPublicData()
  const { agent } = data

  return (
    <WalletProvider network={agent.network}>
      <MyDripwise agent={agent} hbarUsd={data.hbarUsd} demo={data.mode !== 'live'} note={MODE_NOTE[data.mode]} previewMessages={previewMessages} />
    </WalletProvider>
  )
}
