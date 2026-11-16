import { useId, useState } from 'react'
import type { ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, ChevronDown, Info, XCircle } from 'lucide-react'

export function PageHeader({ eyebrow, title, description, actions }: {
  eyebrow?: string
  title: string
  description?: ReactNode
  actions?: ReactNode
}) {
  return (
    <header className="page-header">
      <div className="page-header-text">
        {eyebrow ? <span className="eyebrow">{eyebrow}</span> : null}
        <h1>{title}</h1>
        {description ? <p>{description}</p> : null}
      </div>
      {actions ? <div className="button-row">{actions}</div> : null}
    </header>
  )
}

export function EmptyState({ icon, title, children, actions }: {
  icon: ReactNode
  title: string
  children?: ReactNode
  actions?: ReactNode
}) {
  return (
    <div className="empty">
      <div className="empty-icon">{icon}</div>
      <h3>{title}</h3>
      {children ? <p>{children}</p> : null}
      {actions ? <div className="button-row">{actions}</div> : null}
    </div>
  )
}

const alertIcons = {
  success: <CheckCircle2 size={17} />,
  warning: <AlertTriangle size={17} />,
  danger: <XCircle size={17} />,
  info: <Info size={17} />,
}

export function Alert({ tone = 'info', title, children, role }: {
  tone?: 'success' | 'warning' | 'danger' | 'info'
  title?: string
  children?: ReactNode
  role?: 'alert' | 'status'
}) {
  return (
    <div className={`alert alert-${tone}`} role={role ?? (tone === 'danger' ? 'alert' : 'status')}>
      {alertIcons[tone]}
      <div className="alert-body">
        {title ? <strong>{title}</strong> : null}
        {children ? <div>{children}</div> : null}
      </div>
    </div>
  )
}

/** Accordion that animates its height (grid-template-rows transition). */
export function Disclosure({ title, icon, badge, defaultOpen = false, children }: {
  title: ReactNode
  icon?: ReactNode
  badge?: ReactNode
  defaultOpen?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  const id = useId()
  return (
    <div className="disclosure" data-open={open}>
      <button type="button" className="disclosure-trigger" aria-expanded={open} aria-controls={id} onClick={() => setOpen((value) => !value)}>
        {icon}
        <span>{title}</span>
        {badge}
        <ChevronDown className="chevron" size={18} />
      </button>
      <div className="disclosure-panel" id={id} role="region">
        <div>
          <div className="disclosure-content">{open ? children : null}</div>
        </div>
      </div>
    </div>
  )
}

export function SkeletonLines({ lines = 3, title = true }: { lines?: number; title?: boolean }) {
  return (
    <div aria-hidden="true">
      {title ? <div className="skeleton skeleton-title" /> : null}
      {Array.from({ length: lines }, (_, index) => (
        <div key={index} className="skeleton skeleton-line" style={{ width: `${92 - ((index * 17) % 35)}%` }} />
      ))}
    </div>
  )
}

export function Segmented<T extends string>({ value, options, onChange, label }: {
  value: T
  options: Array<{ value: T; label: string; icon?: ReactNode }>
  onChange: (value: T) => void
  label: string
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          onClick={() => onChange(option.value)}
        >
          {option.icon}
          {option.label}
        </button>
      ))}
    </div>
  )
}

export function ProgressBar({ value, indeterminate = false, label }: { value?: number; indeterminate?: boolean; label: string }) {
  return (
    <div
      className={`progress ${indeterminate ? 'indeterminate' : ''}`}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={indeterminate ? undefined : Math.round(value ?? 0)}
    >
      <div className="progress-bar" style={{ width: `${Math.max(0, Math.min(100, value ?? 0))}%` }} />
    </div>
  )
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" className="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)} />
  )
}
