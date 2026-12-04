'use client'

import { useId, useMemo, useState } from 'react'
import SegmentedControl from '@/components/ui/SegmentedControl'
import { formatUsd } from '@/lib/format'
import styles from './BacktestChart.module.scss'

const WIDTH = 640
const HEIGHT = 240
const PAD = { top: 16, right: 92, bottom: 28, left: 56 }
const monthFormat = new Intl.DateTimeFormat('en', { month: 'short', timeZone: 'UTC' })
const edgeFormat = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 })
const dayFormat = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

const linePath = (points) => points.map(([x, y], index) => `${index ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ')

/**
 * Average cost per token over the backtest year, plain DCA against Dripwise. One USD axis,
 * a dashed line plus direct labels for plain DCA so identity never rests on colour alone,
 * a crosshair tooltip, and the same numbers as a table.
 */
export default function BacktestChart({ results }) {
  const symbols = Object.keys(results.assets)
  const [symbol, setSymbol] = useState(symbols[0])
  const [hover, setHover] = useState(null)
  const tableId = useId()
  const asset = results.assets[symbol]

  const chart = useMemo(() => {
    const curve = asset.curve.filter((point) => point.smartAvg !== null)
    const values = curve.flatMap((point) => [point.plainAvg, point.smartAvg])
    const min = Math.min(...values)
    const max = Math.max(...values)
    const span = max - min || max * 0.1
    const lo = min - span * 0.08
    const hi = max + span * 0.08
    const x = (index) => PAD.left + (index / (curve.length - 1)) * (WIDTH - PAD.left - PAD.right)
    const y = (value) => PAD.top + (1 - (value - lo) / (hi - lo)) * (HEIGHT - PAD.top - PAD.bottom)
    const ticks = Array.from({ length: 4 }, (_, index) => lo + ((hi - lo) * index) / 3)
    // One tick at the first sample of every other month
    const months = []
    let lastMonth = null
    curve.forEach((point, index) => {
      const month = new Date(point.at).getUTCMonth()
      if (month === lastMonth) return
      lastMonth = month
      if (index > 0 && month % 2 === 0) months.push({ index, label: monthFormat.format(point.at) })
    })
    // End labels: keep at least 14px apart where the two lines meet
    const end = curve.at(-1)
    let ours = y(end.smartAvg)
    let plain = y(end.plainAvg)
    if (Math.abs(ours - plain) < 14) {
      const mid = (ours + plain) / 2
      const below = ours >= plain ? 1 : -1
      ours = mid + 7 * below
      plain = mid - 7 * below
    }
    return {
      curve,
      x,
      y,
      ticks,
      months,
      labels: { ours, plain },
      plain: linePath(curve.map((point, index) => [x(index), y(point.plainAvg)])),
      smart: linePath(curve.map((point, index) => [x(index), y(point.smartAvg)])),
    }
  }, [asset])

  const onPointerMove = (event) => {
    const box = event.currentTarget.getBoundingClientRect()
    const svgX = ((event.clientX - box.left) / box.width) * WIDTH
    const ratio = (svgX - PAD.left) / (WIDTH - PAD.left - PAD.right)
    const index = Math.round(Math.min(1, Math.max(0, ratio)) * (chart.curve.length - 1))
    setHover(index)
  }

  const last = chart.curve.length - 1
  const hovered = hover !== null ? chart.curve[hover] : null

  return (
    <div className={styles.chart}>
      <div className={styles.chart__toolbar}>
        <SegmentedControl
          size="sm"
          label="Asset"
          options={symbols.map((value) => ({ value, label: value }))}
          value={symbol}
          onChange={(value) => {
            setSymbol(value)
            setHover(null)
          }}
        />
        <ul className={styles.chart__legend} aria-label="Legend">
          <li>
            <span className={styles['chart__key--ours']} aria-hidden="true" /> Dripwise
          </li>
          <li>
            <span className={styles['chart__key--plain']} aria-hidden="true" /> Plain DCA
          </li>
        </ul>
      </div>

      <div className={styles.chart__stats}>
        <p>
          <span className={styles.chart__hero}>{edgeFormat.format(Math.abs(asset.avgCostEdge))}</span>
          <span className={styles.chart__caption}>
            {asset.avgCostEdge >= 0 ? 'lower' : 'higher'} average cost per {symbol}
          </span>
        </p>
        <p className={styles.chart__caption}>
          Plain DCA paid <span className="num">{formatUsd(asset.plain.avgCost)}</span>, Dripwise{' '}
          <span className="num">{formatUsd(asset.smart.avgCost)}</span> over {asset.days} days.
        </p>
      </div>

      <div className={styles.chart__plot}>
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className={styles.chart__svg}
          role="img"
          aria-label={`Average cost per ${symbol}: Dripwise ${formatUsd(asset.smart.avgCost)}, plain DCA ${formatUsd(asset.plain.avgCost)}. Full data in the table below.`}
          onPointerMove={onPointerMove}
          onPointerLeave={() => setHover(null)}
        >
          {chart.ticks.map((tick) => (
            <g key={tick}>
              <line x1={PAD.left} x2={WIDTH - PAD.right} y1={chart.y(tick)} y2={chart.y(tick)} className={styles.chart__grid} />
              <text x={PAD.left - 8} y={chart.y(tick)} className={styles.chart__tick} textAnchor="end" dominantBaseline="middle">
                {formatUsd(tick)}
              </text>
            </g>
          ))}
          {chart.months.map((month) => (
            <text key={month.index} x={chart.x(month.index)} y={HEIGHT - 8} className={styles.chart__tick} textAnchor="middle">
              {month.label}
            </text>
          ))}

          <path d={chart.plain} className={styles['chart__line--plain']} />
          <path d={chart.smart} className={styles['chart__line--ours']} />

          <text x={chart.x(last) + 8} y={chart.labels.ours} className={styles.chart__label} dominantBaseline="middle">
            Dripwise
          </text>
          <text x={chart.x(last) + 8} y={chart.labels.plain} className={styles.chart__label} dominantBaseline="middle">
            Plain
          </text>

          {hovered && (
            <g>
              <line x1={chart.x(hover)} x2={chart.x(hover)} y1={PAD.top} y2={HEIGHT - PAD.bottom} className={styles.chart__crosshair} />
              <circle cx={chart.x(hover)} cy={chart.y(hovered.plainAvg)} r="4" className={styles['chart__dot--plain']} />
              <circle cx={chart.x(hover)} cy={chart.y(hovered.smartAvg)} r="4" className={styles['chart__dot--ours']} />
            </g>
          )}
          {/* Hit area larger than the lines */}
          <rect x={PAD.left} y={0} width={WIDTH - PAD.left - PAD.right} height={HEIGHT} fill="transparent" />
        </svg>

        {hovered && (
          <div className={styles.chart__tooltip} style={{ '--x': `${(chart.x(hover) / WIDTH) * 100}%` }} role="status">
            <p className={styles['chart__tooltip-date']}>{dayFormat.format(hovered.at)}</p>
            <p>
              <span className={styles['chart__key--ours']} aria-hidden="true" /> Dripwise <span className="num">{formatUsd(hovered.smartAvg)}</span>
            </p>
            <p>
              <span className={styles['chart__key--plain']} aria-hidden="true" /> Plain <span className="num">{formatUsd(hovered.plainAvg)}</span>
            </p>
            <p className={styles['chart__tooltip-date']}>
              Price <span className="num">{formatUsd(hovered.price)}</span>
            </p>
          </div>
        )}
      </div>

      <details className={styles.chart__table}>
        <summary>Show as a table</summary>
        <table aria-describedby={tableId}>
          <caption id={tableId}>Average cost per {symbol}, sampled weekly</caption>
          <thead>
            <tr>
              <th scope="col">Week of</th>
              <th scope="col">Price</th>
              <th scope="col">Plain DCA avg</th>
              <th scope="col">Dripwise avg</th>
            </tr>
          </thead>
          <tbody>
            {chart.curve.map((point) => (
              <tr key={point.at}>
                <td>{dayFormat.format(point.at)}</td>
                <td className="num">{formatUsd(point.price)}</td>
                <td className="num">{formatUsd(point.plainAvg)}</td>
                <td className="num">{formatUsd(point.smartAvg)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  )
}
