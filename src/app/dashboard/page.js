import SiteHeader from '@/components/site/SiteHeader'
import AgentOverview from '@/components/dashboard/AgentOverview'
import DecisionFeed from '@/components/dashboard/DecisionFeed'
import ApprovalQueue from '@/components/dashboard/ApprovalQueue'
import AgentControls from '@/components/dashboard/AgentControls'
import { previewAgent, previewApprovals, previewDecisions, previewPerformance } from '@/lib/preview'
import styles from './page.module.scss'

export const metadata = { title: 'Dashboard' }

export default function DashboardPage() {
  return (
    <>
      <SiteHeader variant="app" />
      <main className={styles.page}>
        <div className={styles.page__head}>
          <div>
            <p className={styles.page__eyebrow}>Your agent</p>
            <h1 className={styles.page__title}>Dashboard</h1>
          </div>
          <p className={styles.page__preview} role="note">
            Preview: sample data until the agent is connected.
          </p>
        </div>

        <AgentOverview agent={previewAgent} performance={previewPerformance} />

        <div className={styles.page__grid}>
          <DecisionFeed decisions={previewDecisions} className={styles['page__grid-main']} />
          <div className={styles['page__grid-side']}>
            <ApprovalQueue approvals={previewApprovals} />
            <AgentControls agent={previewAgent} />
          </div>
        </div>
      </main>
    </>
  )
}
