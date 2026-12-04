'use client'

import { useEffect } from 'react'
import { MoonIcon, SunIcon } from '@phosphor-icons/react'
import styles from './ThemeToggle.module.scss'

const STORAGE_KEY = 'color-scheme'
const DARK_QUERY = '(prefers-color-scheme: dark)'

const readStored = () => {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    return value === 'light' || value === 'dark' ? value : null
  } catch {
    return null
  }
}

const writeStored = (value) => {
  try {
    if (value) localStorage.setItem(STORAGE_KEY, value)
    else localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Site data blocked: the scheme still applies for this page view
  }
}

const applyScheme = (value) => {
  const meta = document.querySelector('meta[name="color-scheme"]')
  if (meta) meta.content = value ?? 'light dark'
}

const systemScheme = () => (window.matchMedia(DARK_QUERY).matches ? 'dark' : 'light')

/**
 * Two-state theme toggle: "system" and "the opposite of system". It flips whatever is rendered
 * now; flipping back to the system's scheme clears the override instead of pinning it, so the
 * site keeps following the OS from then on. Both icons are in the markup and CSS shows the
 * right one, so the button never needs JS to stay current when the OS switches.
 */
export default function ThemeToggle() {
  // Another tab changed the override
  useEffect(() => {
    const onStorage = (event) => {
      if (event.key === STORAGE_KEY) applyScheme(readStored())
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  const handleToggle = () => {
    const system = systemScheme()
    const rendered = readStored() ?? system
    const target = rendered === 'dark' ? 'light' : 'dark'
    const next = target === system ? null : target

    const commit = () => {
      writeStored(next)
      applyScheme(next)
    }

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (document.startViewTransition && !reduceMotion) document.startViewTransition(commit)
    else commit()
  }

  return (
    <button type="button" className={styles.toggle} onClick={handleToggle}>
      <span className={styles['toggle__option--to-dark']}>
        <MoonIcon size={17} aria-hidden="true" />
        <span className="visually-hidden">Switch to dark theme</span>
      </span>
      <span className={styles['toggle__option--to-light']}>
        <SunIcon size={17} aria-hidden="true" />
        <span className="visually-hidden">Switch to light theme</span>
      </span>
    </button>
  )
}
