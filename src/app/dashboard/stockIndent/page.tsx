'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarDays, Eye } from 'lucide-react'
import Button from '@/app/components/common/Button'
import Input from '@/app/components/common/Input'
import Dropdown, { DropdownOption } from '@/app/components/common/Dropdown'
import PaginationFooter from '@/app/components/common/table/Pagination'
import TableWithoutGrid, {
  type TableColumn,
} from '@/app/components/common/table/TableWithoutGrid'
import { showToast } from '@/app/components/common/Toast'
import { useAccess } from '@/app/components/providers/AccessProvider'
import { getAllStockIndents } from '@/services/StockIndentService'
import { getUserNames } from '@/services/UserManagementService'
import type { StockIndent, StockIndentStatus } from '@/types/StockIndentData'
import CreateStockIndent from './components/CreateStockIndent'
import StockIndentStatusBadge, { formatDateTime } from './components/StockIndentStatusBadge'
import StockIndentView from './components/StockIndentView'

/* ------------------------------------------------------------------ */
/* Types & data                                                        */
/* ------------------------------------------------------------------ */

/** One list row, mapped from the backend `StockIndentDto`. */
interface StockIndentRow {
  stockIndentId: string
  stockIndentNo: string
  /** ISO local date-time, e.g. 2026-08-05T09:12:00 */
  stockIndentDate: string
  requestedBy: string
  requestedTo: string
  totalProducts: number
  stockIndentStatus: string
  lastUpdatedOn: string
}

/** `requestedBy` is a user id on the backend; show the name when we know it. */
const toRow = (indent: StockIndent, userNames: Map<string, string>): StockIndentRow => ({
  stockIndentId: String(indent.stockIndentId ?? indent.stockIndentNo ?? ''),
  stockIndentNo: indent.stockIndentNo ?? '—',
  stockIndentDate: indent.stockIndentDate ?? '',
  requestedBy: (indent.requestedBy && userNames.get(indent.requestedBy)) || indent.requestedBy || '—',
  requestedTo: indent.requestedTo || 'Warehouse Manager',
  totalProducts: indent.totalProducts ?? indent.stockIndentDetails?.length ?? 0,
  stockIndentStatus: indent.stockIndentStatus ?? 'PENDING',
  lastUpdatedOn: indent.lastUpdatedOn ?? indent.stockIndentDate ?? '',
})

/** Newest first. ISO date-times sort chronologically as strings. */
const byNewest = (a: StockIndentRow, b: StockIndentRow) =>
  b.stockIndentDate.localeCompare(a.stockIndentDate)

const PAGE_SIZE = 5

/* ------------------------------------------------------------------ */
/* Filters                                                             */
/* ------------------------------------------------------------------ */

interface Filters {
  search: string
  fromDate: string
  toDate: string
  status: 'all' | StockIndentStatus
}

const EMPTY_FILTERS: Filters = { search: '', fromDate: '', toDate: '', status: 'all' }

const STATUS_OPTIONS: DropdownOption[] = [
  { label: 'All', value: 'all' },
  { label: 'Pending', value: 'PENDING' },
  { label: 'Purchased', value: 'PURCHASED' },
  { label: 'Partially Allocated', value: 'PARTIALLY_ALLOCATED' },
  { label: 'Completed', value: 'COMPLETED' },
  { label: 'Closed', value: 'CLOSED' },
]

const matchesFilters = (row: StockIndentRow, f: Filters): boolean => {
  if (f.search && !row.stockIndentNo.toLowerCase().includes(f.search.trim().toLowerCase())) {
    return false
  }
  // ISO yyyy-mm-dd compares chronologically as plain strings.
  const requestedOn = row.stockIndentDate.slice(0, 10)
  if (f.fromDate && requestedOn < f.fromDate) return false
  if (f.toDate && requestedOn > f.toDate) return false
  if (f.status !== 'all' && row.stockIndentStatus !== f.status) return false
  return true
}

// Figma field: 8px radius, no gap between label and box, label inset 4px.
const fieldClass = 'rounded-lg!'
const labelClass = 'mb-0! px-xxsm'

// Stretch the native date-picker trigger over the whole field so the custom
// calendar icon on the left is the only one shown, and any click opens the picker.
const datePickerClass =
  'relative [&_input::-webkit-calendar-picker-indicator]:absolute [&_input::-webkit-calendar-picker-indicator]:inset-0 [&_input::-webkit-calendar-picker-indicator]:h-full [&_input::-webkit-calendar-picker-indicator]:w-full [&_input::-webkit-calendar-picker-indicator]:cursor-pointer [&_input::-webkit-calendar-picker-indicator]:opacity-0'

const FiltersCard = ({
  filters,
  onChange,
  onReset,
}: {
  filters: Filters
  onChange: (patch: Partial<Filters>) => void
  onReset: () => void
}) => (
  <div className="w-full rounded-2xl bg-white p-md shadow-[4px_4px_12px_-2px_#d5d5d433,-4px_-4px_12px_0px_#d5d5d433,0px_0px_12px_4px_#c0c1be33] sm:p-xlg">
    <div className="grid w-full grid-cols-1 gap-md sm:grid-cols-2 lg:flex lg:items-end">
      <div className="min-w-0 lg:flex-1">
        <Input
          label="Stock Indent ID"
          value={filters.search}
          onChange={(e) => onChange({ search: e.target.value })}
          placeholder="Search by Stock Indent ID"
          className={fieldClass}
          labelClassName={labelClass}
        />
      </div>

      <div className="min-w-0 lg:flex-1">
        <Input
          type="date"
          label="From Date"
          value={filters.fromDate}
          max={filters.toDate || undefined}
          onChange={(e) => onChange({ fromDate: e.target.value })}
          leftIcon={<CalendarDays size={20} className="text-pneutral-600" />}
          className={`${fieldClass} ${datePickerClass}`}
          labelClassName={labelClass}
        />
      </div>

      <div className="min-w-0 lg:flex-1">
        <Input
          type="date"
          label="To Date"
          value={filters.toDate}
          min={filters.fromDate || undefined}
          onChange={(e) => onChange({ toDate: e.target.value })}
          leftIcon={<CalendarDays size={20} className="text-pneutral-600" />}
          className={`${fieldClass} ${datePickerClass}`}
          labelClassName={labelClass}
        />
      </div>

      <div className="min-w-0 lg:flex-1">
        <Dropdown
          label="Status"
          options={STATUS_OPTIONS}
          value={filters.status}
          onChange={(value) => onChange({ status: value as Filters['status'] })}
        />
      </div>

      <button
        type="button"
        onClick={onReset}
        className="flex h-12 w-full min-w-27 items-center justify-center rounded-lg bg-white px-md text-label-l4 font-medium text-pneutral-900 drop-shadow-[-1px_1px_2px_#00000040] transition-colors hover:bg-pneutral-50 sm:col-span-2 lg:w-35.25 lg:shrink-0"
      >
        Reset
      </button>
    </div>
  </div>
)

/* ------------------------------------------------------------------ */
/* Table                                                               */
/* ------------------------------------------------------------------ */

// Widths keep Figma's proportions (96 : 112 : 104 : 112 : 76 : 140 : 112 : 60px
// in a ~930px table): each column grows by that share and never shrinks below it.
const buildColumns = (
  onView: (row: StockIndentRow) => void
): TableColumn<StockIndentRow>[] => [
  {
    header: 'Stock Indent ID',
    width: 'min-w-24 flex-[96_0_0px]',
    render: (r) => <span className="text-p3 text-pneutral-900">{r.stockIndentNo}</span>,
  },
  {
    header: 'Requested On',
    width: 'min-w-28 flex-[112_0_0px]',
    render: (r) => (
      <span className="text-p3 text-pneutral-900">{formatDateTime(r.stockIndentDate)}</span>
    ),
  },
  {
    header: 'Requested By',
    width: 'min-w-26 flex-[104_0_0px]',
    render: (r) => <span className="text-p3 text-pneutral-900">{r.requestedBy}</span>,
  },
  {
    header: 'Requested To',
    width: 'min-w-28 flex-[112_0_0px]',
    render: (r) => <span className="text-p3 text-pneutral-900">{r.requestedTo}</span>,
  },
  {
    header: 'Total Products',
    width: 'min-w-19 flex-[76_0_0px]',
    render: (r) => <span className="text-p3 text-pneutral-900">{r.totalProducts}</span>,
  },
  {
    header: 'Status',
    width: 'min-w-35 flex-[140_0_0px]',
    render: (r) => <StockIndentStatusBadge status={r.stockIndentStatus} />,
  },
  {
    header: 'Last Updated On',
    width: 'min-w-28 flex-[112_0_0px]',
    render: (r) => (
      <span className="text-p3 text-pneutral-900">{formatDateTime(r.lastUpdatedOn)}</span>
    ),
  },
  {
    header: 'Action',
    width: 'min-w-15 flex-[60_0_0px]',
    render: (r) => (
      <button
        type="button"
        aria-label={`View ${r.stockIndentNo}`}
        onClick={() => onView(r)}
        className="flex size-6 items-center justify-center text-pneutral-600 transition-colors hover:text-secondary-700"
      >
        <Eye size={24} strokeWidth={1.5} />
      </button>
    ),
  },
]

const StockIndentsTable = ({
  rows,
  page,
  onPageChange,
  onView,
  loading,
  error,
  onRetry,
}: {
  rows: StockIndentRow[]
  page: number
  onPageChange: (page: number) => void
  onView: (row: StockIndentRow) => void
  loading: boolean
  error: string | null
  onRetry: () => void
}) => {
  const pageRows = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  return (
    <div className="flex w-full flex-col rounded-2xl bg-white p-md shadow-[4px_4px_12px_-2px_#d5d5d433,-4px_-4px_12px_0px_#d5d5d433,0px_0px_12px_4px_#c0c1be33] sm:p-xlg">
      {/* Only the table scrolls sideways on narrow screens; the footer stays put. */}
      <div className="w-full overflow-x-auto">
        <div className="min-w-239">
          <TableWithoutGrid
            columns={buildColumns(onView)}
            data={pageRows}
            rowKey={(row) => row.stockIndentId}
            headerVariant="light"
            container="none"
            loading={loading}
          />
        </div>
      </div>

      {error && !loading && (
        <div className="flex w-full flex-col items-center gap-xsm py-md text-center">
          <p className="text-p3 text-warning-500">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="text-label-l3 font-medium text-primary-800 underline-offset-2 hover:underline"
          >
            Try again
          </button>
        </div>
      )}

      <PaginationFooter
        page={page}
        pageSize={PAGE_SIZE}
        totalItems={rows.length}
        onPageChange={onPageChange}
      />
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

type PageView = 'list' | 'create' | 'view'

const StockIndentPage = () => {
  const [view, setView] = useState<PageView>('list')
  const [viewedRow, setViewedRow] = useState<StockIndentRow | null>(null)
  // Indents are raised by a pharmacy and fulfilled by the warehouse, so the
  // warehouse side — a Warehouse Manager, or a Super Admin operating a
  // warehouse — only views and acts on them, never raises one.
  const { isWarehouseManager, actingAsWarehouse } = useAccess()
  const canRaiseIndent = !isWarehouseManager && !actingAsWarehouse
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS)
  const [page, setPage] = useState(1)

  const [rows, setRows] = useState<StockIndentRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  /** Bumped to fetch the list again (retry, or after a new indent is raised). */
  const [reloadKey, setReloadKey] = useState(0)

  const reload = useCallback(() => {
    setLoading(true)
    setError(null)
    setReloadKey((k) => k + 1)
  }, [])

  useEffect(() => {
    let active = true
    // Names are a nice-to-have: if the lookup fails, the list still shows (with ids).
    Promise.all([getAllStockIndents(), getUserNames([]).catch(() => [])])
      .then(([indents, users]) => {
        if (!active) return
        const names = new Map(users.map((u) => [u.userId, u.userName]))
        setRows(indents.map((i) => toRow(i, names)).sort(byNewest))
        setError(null)
      })
      .catch((err) => {
        if (!active) return
        const message = err instanceof Error ? err.message : 'Failed to fetch stock indents'
        setError(message)
        showToast.error(message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [reloadKey])

  // Any filter change goes back to page 1, so `page` never points past the
  // end of a smaller result set.
  const updateFilters = (next: Filters) => {
    setFilters(next)
    setPage(1)
  }

  const filteredRows = useMemo(
    () => rows.filter((row) => matchesFilters(row, filters)),
    [rows, filters]
  )

  if (view === 'create' && canRaiseIndent) {
    return (
      <CreateStockIndent
        onCancel={() => setView('list')}
        onSubmitted={() => {
          setView('list')
          setPage(1)
          reload()
        }}
      />
    )
  }

  if (view === 'view' && viewedRow) {
    return (
      <StockIndentView
        stockIndentId={viewedRow.stockIndentId}
        requestedByName={viewedRow.requestedBy}
        onBack={() => setView('list')}
        onClosed={() => {
          setView('list')
          reload()
        }}
      />
    )
  }

  return (
    <div className="flex w-full flex-col gap-xlg">
      {/* Title row */}
      <div className="flex w-full flex-col items-start gap-md sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 flex-col gap-xxsm">
          <h1 className="text-h5 font-semibold text-pneutral-900">Stock Indent</h1>
          <p className="text-p3 font-normal text-pneutral-700">
            Raise and track your stock requirements
          </p>
        </div>

        {canRaiseIndent && (
          <Button
            type="button"
            onClick={() => setView('create')}
            className="min-w-27 shrink-0 bg-primary-800! px-md font-medium! text-pneutral-50! drop-shadow-[-1px_1px_2px_#00000040]"
          >
            Raise Stock Indent
          </Button>
        )}
      </div>

      <FiltersCard
        filters={filters}
        onChange={(patch) => updateFilters({ ...filters, ...patch })}
        onReset={() => updateFilters(EMPTY_FILTERS)}
      />

      <StockIndentsTable
        rows={filteredRows}
        page={page}
        onPageChange={setPage}
        onView={(row) => {
          setViewedRow(row)
          setView('view')
        }}
        loading={loading}
        error={error}
        onRetry={reload}
      />
    </div>
  )
}

export default StockIndentPage
