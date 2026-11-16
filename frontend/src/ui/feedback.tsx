import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Info, Trash2, X, XCircle } from 'lucide-react'
import Button from './Button'

type ToastType = 'success' | 'error' | 'warning' | 'info'

interface ToastItem {
  id: number
  type: ToastType
  title: string
  message?: string
  leaving?: boolean
}

interface ConfirmOptions {
  title: string
  message: string
  confirmLabel?: string
  tone?: 'danger' | 'default'
}

interface FeedbackApi {
  toast: (type: ToastType, title: string, message?: string) => void
  confirm: (options: ConfirmOptions) => Promise<boolean>
}

const FeedbackContext = createContext<FeedbackApi | null>(null)

const toastIcons: Record<ToastType, ReactNode> = {
  success: <CheckCircle2 size={18} />,
  error: <XCircle size={18} />,
  warning: <AlertTriangle size={18} />,
  info: <Info size={18} />,
}

/** Toast notifications and a styled confirmation dialog for the whole app. */
export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const [dialog, setDialog] = useState<(ConfirmOptions & { leaving?: boolean }) | null>(null)
  const resolver = useRef<((value: boolean) => void) | null>(null)
  const nextId = useRef(1)

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.map((item) => (item.id === id ? { ...item, leaving: true } : item)))
    window.setTimeout(() => setToasts((current) => current.filter((item) => item.id !== id)), 220)
  }, [])

  const toast = useCallback((type: ToastType, title: string, message?: string) => {
    const id = nextId.current++
    setToasts((current) => [...current.slice(-3), { id, type, title, message }])
    window.setTimeout(() => dismiss(id), type === 'error' ? 7000 : 4500)
  }, [dismiss])

  const confirm = useCallback((options: ConfirmOptions) => new Promise<boolean>((resolve) => {
    resolver.current = resolve
    setDialog(options)
  }), [])

  const close = useCallback((value: boolean) => {
    resolver.current?.(value)
    resolver.current = null
    setDialog((current) => (current ? { ...current, leaving: true } : null))
    window.setTimeout(() => setDialog(null), 160)
  }, [])

  const api = useMemo(() => ({ toast, confirm }), [toast, confirm])

  return (
    <FeedbackContext.Provider value={api}>
      {children}
      <div className="toast-stack" aria-live="polite" aria-relevant="additions">
        {toasts.map((item) => (
          <div key={item.id} className={`toast toast-${item.type} ${item.leaving ? 'leaving' : ''}`} role={item.type === 'error' ? 'alert' : 'status'}>
            {toastIcons[item.type]}
            <div className="toast-body">
              <strong>{item.title}</strong>
              {item.message ? <span>{item.message}</span> : null}
            </div>
            <Button variant="ghost" size="sm" iconOnly icon={<X size={15} />} aria-label="Dismiss notification" onClick={() => dismiss(item.id)} />
          </div>
        ))}
      </div>
      {dialog ? <ConfirmDialog options={dialog} onClose={close} /> : null}
    </FeedbackContext.Provider>
  )
}

function ConfirmDialog({ options, onClose }: { options: ConfirmOptions & { leaving?: boolean }; onClose: (value: boolean) => void }) {
  const confirmRef = useRef<HTMLButtonElement | null>(null)
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    confirmRef.current?.focus()
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(false) }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      previous?.focus?.()
    }
  }, [onClose])
  const danger = options.tone === 'danger'
  return (
    <div className={`modal-backdrop ${options.leaving ? 'leaving' : ''}`} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(false) }}>
      <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-message">
        <div className={`modal-icon ${danger ? 'danger' : ''}`}>{danger ? <Trash2 size={20} /> : <Info size={20} />}</div>
        <h2 id="confirm-title" style={{ fontSize: '1.15rem' }}>{options.title}</h2>
        <p id="confirm-message">{options.message}</p>
        <div className="button-row end">
          <Button variant="secondary" onClick={() => onClose(false)}>Cancel</Button>
          <Button ref={confirmRef} variant={danger ? 'danger-solid' : 'primary'} onClick={() => onClose(true)}>
            {options.confirmLabel || 'Confirm'}
          </Button>
        </div>
      </div>
    </div>
  )
}

export function useFeedback(): FeedbackApi {
  const value = useContext(FeedbackContext)
  if (!value) throw new Error('useFeedback must be used inside FeedbackProvider')
  return value
}
