'use client'

import { useEffect, useState } from 'react'
import Button from '@/app/components/common/Button'
import { ModalShell, actionsClass, primaryButtonClass, whiteButtonClass } from './AddProducts'

interface CloseStockIndentProps {
  stockIndentNo: string
  pharmacyName?: string
  /** ✕, Cancel, Esc and the scrim: back to the review screen. Keep it stable (useCallback). */
  onClose: () => void
  /** Called with the trimmed closure reason, never empty. */
  onConfirm: (reason: string) => void
  /** While the close request is in flight. */
  submitting?: boolean
}

/** Close Stock Indent popup — Figma scrim 5294:45156, modal 5294:45157. */
const CloseStockIndent = ({
  stockIndentNo,
  pharmacyName,
  onClose,
  onConfirm,
  submitting = false,
}: CloseStockIndentProps) => {
  const [reason, setReason] = useState('')
  const [showError, setShowError] = useState(false)

  // Esc closes; the page behind doesn't scroll while the popup is open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
    }
  }, [onClose])

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = reason.trim()
    if (submitting) return
    if (!trimmed) {
      setShowError(true)
      return
    }
    onConfirm(trimmed)
  }

  return (
    <ModalShell
      title="Close Stock Indent"
      subtitle={[stockIndentNo, pharmacyName].filter(Boolean).join(' · ')}
      widthClass="max-w-130"
      onClose={onClose}
    >
      <p className="w-full font-body text-p3 font-normal text-pneutral-700">
        Pending quantities will be retained on this Stock Indent. The Pharmacy Admin can raise a new
        Stock Indent for the pending products if required.
      </p>

      <form onSubmit={submit} noValidate className="flex w-full flex-col gap-md">
        <div className="flex w-full flex-col">
          <label
            htmlFor="closure-reason"
            className="flex items-center gap-xxsm px-xxsm text-label-l4 font-medium text-pneutral-800"
          >
            Closure Reason
            <span aria-hidden className="font-open-sans text-p3 font-semibold text-warning-500">
              *
            </span>
          </label>
          <textarea
            id="closure-reason"
            value={reason}
            onChange={(e) => {
              setReason(e.target.value)
              setShowError(false)
            }}
            placeholder="Enter the reason for closing this Stock Indent"
            required
            autoFocus
            aria-invalid={showError}
            aria-describedby={showError ? 'closure-reason-error' : undefined}
            className={`block h-30 min-h-25 w-full resize-y rounded-lg border bg-white p-sm font-body text-p4 font-normal text-pneutral-900 outline-none placeholder:text-pneutral-500 focus:ring-1 ${
              showError
                ? 'border-warning-500 focus:ring-warning-500'
                : 'border-pneutral-300 focus:border-secondary-300 focus:ring-secondary-300'
            }`}
          />
          {showError && (
            <p id="closure-reason-error" role="alert" className="mt-1 font-body text-p2 text-warning-500">
              Closure reason is required
            </p>
          )}
        </div>

        <div className={actionsClass}>
          <button type="button" onClick={onClose} className={whiteButtonClass}>
            Cancel
          </button>
          <Button type="submit" disabled={submitting} className={primaryButtonClass}>
            {submitting ? 'Closing…' : 'Close Stock Indent'}
          </Button>
        </div>
      </form>
    </ModalShell>
  )
}

export default CloseStockIndent
