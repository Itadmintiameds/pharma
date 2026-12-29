import type { StockIndentStatus } from '@/types/StockIndentData'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "2026-08-05T09:12:00" → "05-Aug-2026, 09:12 AM" (parsed by hand: no timezone shift). */
export const formatDateTime = (iso: string): string => {
  if (!iso) return '—'
  const [date, time = '00:00'] = iso.split('T')
  const [year, month, day] = date.split('-')
  const [hh, mm] = time.split(':').map(Number)
  const period = hh >= 12 ? 'PM' : 'AM'
  const hour12 = String(hh % 12 || 12).padStart(2, '0')
  return `${day}-${MONTHS[Number(month) - 1]}-${year}, ${hour12}:${String(mm).padStart(2, '0')} ${period}`
}

// Pending / Completed are bordered pills (L3 14/20); Partially Allocated / Closed
// are borderless 8px tags (L2 12/18) — as drawn in Figma.
const STATUS_META: Record<StockIndentStatus, { label: string; className: string }> = {
  PENDING: {
    label: 'Pending',
    className:
      'rounded-3xl border border-danger-600 bg-danger-50 px-sm py-xxsm text-label-l3 text-danger-600',
  },
  PURCHASED: {
    label: 'Purchased',
    className:
      'rounded-3xl border border-secondary-600 bg-secondary-50 px-sm py-xxsm text-label-l3 text-secondary-700',
  },
  COMPLETED: {
    label: 'Completed',
    className:
      'rounded-3xl border border-success-600 bg-success-50 px-sm py-xxsm text-label-l3 text-success-800',
  },
  PARTIALLY_ALLOCATED: {
    label: 'Partially Allocated',
    className: 'rounded-lg bg-info-50 px-sm py-0.5 text-label-l2 text-info-600',
  },
  CLOSED: {
    label: 'Closed',
    className: 'rounded-lg bg-pneutral-100 px-sm py-0.5 text-label-l2 text-pneutral-900',
  },
}

const StockIndentStatusBadge = ({ status }: { status: string }) => {
  // Unknown statuses from the backend fall back to the neutral "Closed" look with their own text.
  const meta = STATUS_META[status as StockIndentStatus] ?? {
    label: status,
    className: STATUS_META.CLOSED.className,
  }
  return (
    <span
      className={`inline-flex items-center justify-center whitespace-nowrap text-center font-medium ${meta.className}`}
    >
      {meta.label}
    </span>
  )
}

export default StockIndentStatusBadge
