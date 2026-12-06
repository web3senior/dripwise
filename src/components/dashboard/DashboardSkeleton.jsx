import Shimmer from '@/components/ui/Shimmer'
import styles from './DashboardSkeleton.module.scss'

export default function DashboardSkeleton() {
  return (
    <div className={styles.skeleton} aria-busy="true" aria-label="Loading">
      <Shimmer className={styles.skeleton__pill} />
      <Shimmer className={styles.skeleton__value} />
      <Shimmer className={styles.skeleton__button} />
    </div>
  )
}
