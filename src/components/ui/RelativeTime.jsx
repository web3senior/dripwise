'use client'

import { useEffect, useState } from 'react'
import { formatRelative } from '@/lib/format'

const absolute = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })

/**
 * "5 min. ago", computed in the browser. The server renders a fixed UTC timestamp instead, since
 * reading the clock during a prerender would freeze it into the shell. `future` marks a due time:
 * once it has passed it reads "due now" (it follows a label such as "Next buy") rather than counting into the past.
 */
export default function RelativeTime({ at, future = false, className }) {
  const [label, setLabel] = useState(() => `${absolute.format(at)} UTC`)

  useEffect(() => {
    const update = () => setLabel(future && at <= Date.now() ? 'due now' : formatRelative(at))
    update()
    const timer = setInterval(update, 60_000)
    return () => clearInterval(timer)
  }, [at, future])

  return (
    <time className={className} dateTime={new Date(at).toISOString()}>
      {label}
    </time>
  )
}
