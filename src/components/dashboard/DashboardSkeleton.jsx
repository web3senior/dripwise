import Shimmer from '@/components/ui/Shimmer'
import styles from './DashboardSkeleton.module.scss'

export default function DashboardSkeleton() {
  return (
    <div className={styles.skeleton} aria-busy="true" aria-label="Loading dashboard">
      <Shimmer className={styles.skeleton__title} />
      <Shimmer className={styles.skeleton__stats} />
      <div className={styles.skeleton__grid}>
        <Shimmer className={styles.skeleton__panel} />
        <Shimmer className={styles.skeleton__panel} />
      </div>
    </div>
  )
}
