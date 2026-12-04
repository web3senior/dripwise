import { getPublicData } from '@/lib/ledger'
import { buildLedger } from '@/lib/ledgerModel'
import { previewMessages } from '@/lib/preview'
import { WalletProvider } from '@/components/wallet/WalletProvider'
import DecisionFeed from './DecisionFeed'
import MyDripwise from './MyDripwise'
import styles from './Dashboard.module.scss'

const MODE_NOTE = {
  preview: 'Preview: no live agent on this server, so nothing is sent onchain.',
  error: 'Could not reach the Hedera mirror node. Try again in a moment.',
}

export default async function Dashboard() {
  const data = await getPublicData()
  const { agent } = data
  const demo = data.mode !== 'live'
  const recent = buildLedger(demo ? previewMessages : data.messages, { hbarUsd: data.hbarUsd }).decisions.slice(0, 6)
  const users = Object.values(data.plans).filter((plan) => plan.active).length

  return (
    <WalletProvider network={agent.network}>
      <div className={styles.head}>
        <div>
          <p className={styles.head__eyebrow}>
            Hedera {agent.network}
            {data.mode === 'live' && ` · ${users} ${users === 1 ? 'agent' : 'agents'} running`}
          </p>
          <h1 className={styles.head__title}>Your agent</h1>
        </div>
        {MODE_NOTE[data.mode] && (
          <p className={styles.head__note} role="note">
            {MODE_NOTE[data.mode]}
          </p>
        )}
      </div>

      <MyDripwise
        agent={agent}
        hbarUsd={data.hbarUsd}
        demo={demo}
        previewMessages={previewMessages}
        publicFeed={
          <DecisionFeed
            decisions={recent}
            agent={agent}
            title="Latest decisions"
            showOwner
            empty="No decisions yet. They appear here as agents run."
          />
        }
      />
    </WalletProvider>
  )
}
