import { getDashboardData } from '@/lib/ledger'
import { WalletProvider } from '@/components/wallet/WalletProvider'
import AgentOverview from './AgentOverview'
import DecisionFeed from './DecisionFeed'
import ApprovalQueue from './ApprovalQueue'
import OwnerPanel from './OwnerPanel'
import styles from './Dashboard.module.scss'

const MODE_NOTE = {
  preview: 'Preview: sample data. Set DRIPWISE_LOG_TOPIC_ID to show the live agent.',
  error: 'Could not reach the Hedera mirror node. Showing nothing rather than stale data.',
}

export default async function Dashboard() {
  const data = await getDashboardData()
  const { agent, ledger } = data

  return (
    <WalletProvider network={agent.network}>
      <div className={styles.head}>
        <div>
          <p className={styles.head__eyebrow}>
            Hedera {agent.network}
            {data.mode === 'live' && ' · live'}
          </p>
          <h1 className={styles.head__title}>Dashboard</h1>
        </div>
        {MODE_NOTE[data.mode] && (
          <p className={styles.head__note} role="note">
            {MODE_NOTE[data.mode]}
          </p>
        )}
      </div>

      <AgentOverview data={data} />

      <div className={styles.grid}>
        <DecisionFeed decisions={ledger.decisions} agent={agent} className={styles.grid__main} />
        <div className={styles.grid__side}>
          <ApprovalQueue approvals={ledger.approvals} agent={agent} preview={data.mode !== 'live'} />
          <OwnerPanel agent={agent} paused={data.paused} allowanceLeftHbar={data.allowanceLeftHbar} hbarUsd={data.hbarUsd} preview={data.mode !== 'live'} />
        </div>
      </div>
    </WalletProvider>
  )
}
