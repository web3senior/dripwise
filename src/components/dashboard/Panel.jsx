import clsx from 'clsx'
import styles from './Panel.module.scss'

/** The dashboard's card: a quiet surface with an optional title row. */
export default function Panel({ title, aside, className, children, as: Tag = 'section' }) {
  return (
    <Tag className={clsx(styles.panel, className)}>
      {(title || aside) && (
        <header className={styles.panel__head}>
          {title && <h2 className={styles.panel__title}>{title}</h2>}
          {aside && <div className={styles.panel__aside}>{aside}</div>}
        </header>
      )}
      {children}
    </Tag>
  )
}
