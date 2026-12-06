import { ArrowUpRightIcon } from '@phosphor-icons/react/dist/ssr'
import styles from './NewsList.module.scss'

/**
 * What the agent read before deciding: the model's one-line summary and the headlines it scored,
 * each linking to the article when the feed gave a link.
 * @param {{news: {summary: string|null, count: number, items: {title: string, url: string|null, source: string|null}[]}|null, headline?: string|null}} props
 *   `headline` covers records written before news records existed, which only kept the top one.
 */
export default function NewsList({ news, headline = null }) {
  const items = news?.items?.length ? news.items : headline ? [{ title: headline, url: null, source: null }] : []
  if (!items.length) return null
  const more = (news?.count ?? items.length) - items.length

  return (
    <div className={styles.news}>
      <p className={styles.news__label}>What it read</p>
      {news?.summary && <p className={styles.news__summary}>{news.summary}</p>}
      <ul className={styles.news__list}>
        {items.map((item) => (
          <li key={item.title} className={styles.news__item}>
            {item.url ? (
              <a href={item.url} target="_blank" rel="noreferrer" className={styles.news__link}>
                {item.title} <ArrowUpRightIcon size={11} aria-hidden="true" />
              </a>
            ) : (
              <span>{item.title}</span>
            )}
            {item.source && <span className={styles.news__source}>{item.source}</span>}
          </li>
        ))}
      </ul>
      {more > 0 && (
        <p className={styles.news__more}>
          and {more} more {more === 1 ? 'headline' : 'headlines'}
        </p>
      )}
    </div>
  )
}
