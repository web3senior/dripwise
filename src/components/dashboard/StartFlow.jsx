'use client'

import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import clsx from 'clsx'
import { CheckIcon, WarningCircleIcon } from '@phosphor-icons/react'
import NativeDialog from '@/components/ui/NativeDialog'
import Button from '@/components/ui/Button'
import { Spinner } from '@/components/Loading'
import styles from './StartFlow.module.scss'

/**
 * The wallet approvals behind one button press, shown as a short checklist so a first-time user
 * knows why their wallet keeps asking. Steps run in order; a failed or rejected step can be
 * retried from where it stopped, without repeating the ones already signed.
 *
 * `ref.current.start(steps)` opens it; each step is `{ key, title, hint, run }`.
 */
const StartFlow = forwardRef(function StartFlow({ title, onDone }, ref) {
  const dialogRef = useRef(null)
  const [steps, setSteps] = useState([])
  const [status, setStatus] = useState({})
  const [error, setError] = useState(null)
  const [running, setRunning] = useState(false)

  const runFrom = async (list, startAt) => {
    setRunning(true)
    setError(null)
    for (let index = startAt; index < list.length; index += 1) {
      const step = list[index]
      setStatus((current) => ({ ...current, [step.key]: 'active' }))
      try {
        await step.run()
        setStatus((current) => ({ ...current, [step.key]: 'done' }))
      } catch (failure) {
        setStatus((current) => ({ ...current, [step.key]: 'failed' }))
        setError({ index, message: failure?.message || 'The wallet did not sign' })
        setRunning(false)
        return
      }
    }
    setRunning(false)
    dialogRef.current?.close()
    onDone?.()
  }

  useImperativeHandle(ref, () => ({
    start: (list) => {
      setSteps(list)
      setStatus({})
      setError(null)
      dialogRef.current?.open()
      runFrom(list, 0)
    },
  }))

  const allowClose = !running

  return (
    <NativeDialog
      ref={dialogRef}
      className={styles.flow}
      appear="zoom"
      lightDismiss={allowClose}
      onCancel={(event) => {
        if (!allowClose) event.preventDefault()
      }}
    >
      <h2 className={styles.flow__title}>{title}</h2>
      <p className={styles.flow__lead}>Your wallet asks you to approve each step. Nothing moves until you do.</p>
      <ol className={styles.flow__steps}>
        {steps.map((step, index) => {
          const state = status[step.key] ?? 'waiting'
          return (
            <li key={step.key} className={clsx(styles.step, styles[`step--${state}`])}>
              <span className={styles.step__mark} aria-hidden="true">
                {state === 'active' ? <Spinner size={16} /> : state === 'done' ? <CheckIcon size={14} weight="bold" /> : state === 'failed' ? <WarningCircleIcon size={16} /> : index + 1}
              </span>
              <span className={styles.step__text}>
                <span className={styles.step__title}>{step.title}</span>
                <span className={styles.step__hint}>{state === 'active' ? 'Check your wallet to approve.' : step.hint}</span>
              </span>
            </li>
          )
        })}
      </ol>
      {error && (
        <p className={styles.flow__error} role="alert">
          {error.message}
        </p>
      )}
      <div className={styles.flow__actions}>
        {error ? (
          <>
            <Button variant="quiet" onClick={() => dialogRef.current?.close()}>
              Cancel
            </Button>
            <Button onClick={() => runFrom(steps, error.index)}>Try again</Button>
          </>
        ) : (
          <p className={styles.flow__wait}>{running ? 'Waiting for your wallet…' : ''}</p>
        )}
      </div>
    </NativeDialog>
  )
})

export default StartFlow
