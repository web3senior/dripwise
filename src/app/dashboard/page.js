import { Suspense } from 'react'
import SiteHeader from '@/components/site/SiteHeader'
import Dashboard from '@/components/dashboard/Dashboard'
import DashboardSkeleton from '@/components/dashboard/DashboardSkeleton'
import styles from './page.module.scss'

export const metadata = { title: 'Dashboard' }

export default function DashboardPage() {
  return (
    <>
      <SiteHeader variant="app" />
      <main className={styles.page}>
        <Suspense fallback={<DashboardSkeleton />}>
          <Dashboard />
        </Suspense>
      </main>
    </>
  )
}
