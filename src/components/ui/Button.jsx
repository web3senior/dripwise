import Link from 'next/link'
import clsx from 'clsx'
import styles from './Button.module.scss'

/**
 * The one button. Renders a Link when `href` is given, a <button> otherwise.
 * @param {'primary'|'secondary'|'quiet'|'danger'} [variant='primary']
 * @param {'sm'|'md'|'lg'} [size='md']
 */
export default function Button({ href, variant = 'primary', size = 'md', className, children, type = 'button', ...rest }) {
  const classes = clsx(styles.button, styles[`button--${variant}`], styles[`button--${size}`], className)
  if (href) {
    return (
      <Link href={href} className={classes} {...rest}>
        {children}
      </Link>
    )
  }
  return (
    <button type={type} className={classes} {...rest}>
      {children}
    </button>
  )
}
