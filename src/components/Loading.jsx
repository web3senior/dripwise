import clsx from 'clsx'
import { Ring } from 'loading-dev'
import styles from './Loading.module.scss'

// Swap this for any other loading-dev export to restyle every spinner in the app.
const Indicator = Ring

const DEFAULT_COLOR = 'var(--accent)'

// Call sites may pass CSS lengths ('14px'); loading-dev takes a number of pixels.
const toPixels = (size, fallback) => {
  const parsed = typeof size === 'number' ? size : Number.parseFloat(size)
  return Number.isFinite(parsed) ? parsed : fallback
}

// loading-dev marks its own svg aria-hidden, so the label lives on the wrapper.
export const Spinner = ({ size = 24, className, label = 'Loading' }) => (
  <span className={clsx(styles.spinner, className)} role="status" aria-label={label}>
    <Indicator color={DEFAULT_COLOR} size={toPixels(size, 24)} />
  </span>
)

// Localized, content-specific loader.
export const ContentSpinner = ({ size = 24, className }) => (
  <div className={clsx(styles['content-spinner'], className)} aria-busy="true">
    <Spinner label="Content loading" size={size} />
  </div>
)

// Page and main-content loading states share one size and placement.
export const PageLoader = ({ label = 'Loading page' }) => (
  <div className={styles['page-loader']} aria-busy="true">
    <Spinner size={24} label={label} />
  </div>
)

export default PageLoader
