'use client'

import { useState } from 'react'
import ToggleSwitch from '@/components/ui/ToggleSwitch'
import CopyButton from '@/components/ui/CopyButton'
import { formatUsd } from '@/lib/format'
import Panel from './Panel'
import styles from './AgentControls.module.scss'

export default function AgentControls({ agent }) {
  const [running, setRunning] = useState(agent.status === 'running')

  return (
    <Panel title="Agent" aside={running ? 'Running' : 'Paused'}>
      <div className={styles.row}>
        <span>
          <span className={styles.row__label}>Buying on schedule</span>
          <span className={styles.row__hint}>Pausing stops new buys. Nothing already settled changes.</span>
        </span>
        <ToggleSwitch checked={running} onChange={(event) => setRunning(event.target.checked)} aria-label="Buying on schedule" />
      </div>

      <dl className={styles.facts}>
        <div>
          <dt>Account</dt>
          <dd>
            <span className="num">{agent.account}</span>
            <CopyButton value={agent.account} title="Copy account ID" />
          </dd>
        </div>
        <div>
          <dt>Network</dt>
          <dd>Hedera {agent.network}</dd>
        </div>
        <div>
          <dt>Daily cap</dt>
          <dd className="num">{formatUsd(agent.budget.dailyCap)}</dd>
        </div>
        <div>
          <dt>Ask me above</dt>
          <dd className="num">{formatUsd(agent.budget.approvalOver)}</dd>
        </div>
        <div>
          <dt>Plan</dt>
          <dd>{agent.tokens.map((token) => `${token.symbol} ${Math.round(token.share * 100)}%`).join(' · ')}</dd>
        </div>
      </dl>
    </Panel>
  )
}
