'use client'

import { ReactNode, useEffect, useMemo, useState } from 'react'
import {
  Download,
  ClipboardList,
  Send,
  Truck,
  CheckCircle2,
  Search as SearchIcon,
  LucideIcon,
} from 'lucide-react'
import Input from '@/app/components/common/Input'
import Dropdown, { DropdownOption } from '@/app/components/common/Dropdown'
import PaginationFooter from '@/app/components/common/table/Pagination'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import {
  getSourceDistributionPage,
  getSourceTransferKpi,
  getWarehouseDistribution,
} from '@/services/WarehouseDistributionService'
import type {
  DistributionStatus,
  DistributionPageParams,
  WarehouseDistributionData,
  WarehouseDistributionSummary,
  WarehouseDistributionTransferKpi,
} from '@/types/WarehouseDistributionData'
import { showToast } from '@/app/components/common/Toast'
import TransferDetails from './components/TransferDetails'
import DispatchProducts from './components/DispatchProducts'
import PendingReceipt from './components/PendingReceipt'

const cardShadow =
  'shadow-[0px_1px_2px_-2px_rgba(0,0,0,0.16),0px_3px_6px_0px_rgba(0,0,0,0.12),0px_5px_12px_4px_rgba(0,0,0,0.09)]'

const HeaderRow = () => (
  <div className="flex w-full flex-col items-start gap-5 sm:flex-row">
    <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
      <h1 className="text-h5 font-semibold text-pneutral-900">
        Inter-Store Transfer
      </h1>
      <p className="text-label-l4 font-regular text-pneutral-500">
        Review, accept and dispatch stock transfer requests assigned to your store.
      </p>
    </div>


  </div>
)

interface StatCardProps {
  label: [string, string]
  value: string
  Icon: LucideIcon
  borderColor: string
  iconBg: string
  accentText: string
}

const StatCard = ({
  label,
  value,
  Icon,
  borderColor,
  iconBg,
  accentText,
}: StatCardProps) => (
  <div
    className={`flex items-start gap-3 rounded-2xl border-t-[3px] bg-white p-4 ${cardShadow} ${borderColor}`}
  >
    <div
      className={`flex size-11 shrink-0 items-center justify-center rounded-2xl ${iconBg}`}
    >
      <Icon className={`size-5.5 ${accentText}`} strokeWidth={2} />
    </div>

    <div className="flex flex-col items-start gap-3">
      <p className="text-label-l4 font-regular text-pneutral-900">
        {label[0]}
        <br />
        {label[1]}
      </p>
      <p className={`text-label-l4 font-semibold ${accentText}`}>{value}</p>
    </div>
  </div>
)

const CompletedStatCard = ({ value }: { value: string }) => (
  <div
    className={`flex items-start gap-3 self-stretch rounded-2xl border-t-[3px] border-t-success-600 bg-white p-4 ${cardShadow}`}
  >
    <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-success-50">
      <CheckCircle2 className="size-5.5 text-success-600" strokeWidth={2} />
    </div>

    <div className="flex flex-1 flex-col items-start justify-between gap-3">
      <p className="text-p3 font-regular text-pneutral-900">Completed</p>
      <p className="text-label-l4 font-semibold text-success-600">{value}</p>
    </div>
  </div>
)

// The KPI endpoint covers the three lifecycle buckets; "Awaiting Acceptance" has no
// backing status yet, so its card stays blank rather than showing an invented count.
const buildStatCards = (
  kpi: WarehouseDistributionTransferKpi | null
): StatCardProps[] => [
  {
    label: ['Awaiting', 'Acceptance'],
    value: '—',
    Icon: ClipboardList,
    borderColor: 'border-t-danger-600',
    iconBg: 'bg-danger-50',
    accentText: 'text-danger-600',
  },
  {
    label: ['Ready to', 'Dispatch'],
    value: kpi ? String(kpi.readyToDispatch) : '—',
    Icon: Send,
    borderColor: 'border-t-info-600',
    iconBg: 'bg-info-50',
    accentText: 'text-info-600',
  },
  {
    label: ['Pending', 'Receipt'],
    value: kpi ? String(kpi.pendingReceipt) : '—',
    Icon: Truck,
    borderColor: 'border-t-primary-800',
    iconBg: 'bg-primary-100',
    accentText: 'text-primary-800',
  },
]

const StatCardsRow = ({
  kpi,
}: {
  kpi: WarehouseDistributionTransferKpi | null
}) => (
  <div className="grid w-full grid-cols-2 gap-4 sm:grid-cols-4">
    {buildStatCards(kpi).map((card) => (
      <StatCard key={card.label.join(' ')} {...card} />
    ))}
    <CompletedStatCard value={kpi ? String(kpi.completed) : '—'} />
  </div>
)

const STATUS_OPTIONS: DropdownOption[] = [
  { label: 'All', value: 'all' },
  { label: 'Awaiting Acceptance', value: 'awaiting_acceptance' },
  { label: 'Ready to Dispatch', value: 'ready_to_dispatch' },
  { label: 'Pending Receipt', value: 'pending_receipt' },
  { label: 'Completed', value: 'completed' },
]

const DATE_RANGE_OPTIONS: DropdownOption[] = [
  { label: 'All Time', value: 'all_time' },
  { label: 'Last 7 Days', value: 'last_7_days' },
  { label: 'Last 30 Days', value: 'last_30_days' },
  { label: 'Last 90 Days', value: 'last_90_days' },
  { label: 'Custom Range', value: 'custom_range' },
]

interface TransferFilters {
  search: string
  status: string
  dateRange: string
  customFrom: string
  customTo: string
}

const emptyTransferFilters: TransferFilters = {
  search: '',
  status: 'all',
  dateRange: 'all_time',
  customFrom: '',
  customTo: '',
}

// yyyy-mm-dd for `days` days before today, as the server's fromDate expects.
const daysAgoIso = (days: number): string => {
  const date = new Date()
  date.setDate(date.getDate() - days)
  return date.toISOString().slice(0, 10)
}

const SINCE_DAYS: Record<string, number> = {
  last_7_days: 7,
  last_30_days: 30,
  last_90_days: 90,
}

// Screen status -> the DistributionStatus the server filters on.
// "awaiting_acceptance" has no backing status yet, so it is absent here.
const STATUS_TO_API: Partial<Record<string, DistributionStatus>> = {
  ready_to_dispatch: 'DISTRIBUTION_CREATED',
  pending_receipt: 'PRODUCTS_DISPATCHED',
  completed: 'STOCK_RECEIVED',
}

type TransferQuery = Omit<DistributionPageParams, 'page' | 'size'>

// The filters as server query params, or null when they can match nothing
// (a status with no backing DistributionStatus), so no request is sent.
const toTransferQuery = (
  status: string,
  dateRange: string,
  customFrom: string,
  customTo: string,
  search: string
): TransferQuery | null => {
  const query: TransferQuery = { search }

  if (status !== 'all') {
    const apiStatus = STATUS_TO_API[status]
    if (!apiStatus) return null
    query.status = apiStatus
  }

  if (dateRange === 'custom_range') {
    query.fromDate = customFrom || undefined
    query.toDate = customTo || undefined
  } else if (SINCE_DAYS[dateRange]) {
    query.fromDate = daysAgoIso(SINCE_DAYS[dateRange])
  }

  return query
}

const FiltersRow = ({
  filters,
  onChange,
}: {
  filters: TransferFilters
  onChange: (patch: Partial<TransferFilters>) => void
}) => (
  <div className="flex w-full flex-col items-stretch gap-4 rounded-2xl border border-pneutral-200 bg-white p-4">
    <div className="flex w-full flex-col items-stretch gap-4 sm:flex-row sm:items-end">
      <div className="w-full sm:flex-1">
        <Input
          type="text"
          value={filters.search}
          onChange={(e) => onChange({ search: e.target.value })}
          placeholder="Search by transfer no., source or destination store"
          leftIcon={<SearchIcon className="size-5 text-pneutral-500" strokeWidth={2} />}
        />
      </div>

      <div className="w-full sm:w-51 sm:shrink-0">
        <Dropdown
          label="Status"
          options={STATUS_OPTIONS}
          value={filters.status}
          onChange={(value) => onChange({ status: String(value) })}
        />
      </div>

      <div className="w-full sm:w-51 sm:shrink-0">
        <Dropdown
          label="Date Range"
          options={DATE_RANGE_OPTIONS}
          value={filters.dateRange}
          onChange={(value) => onChange({ dateRange: String(value) })}
        />
      </div>
    </div>

    {filters.dateRange === 'custom_range' && (
      <div className="flex w-full flex-col items-stretch gap-4 sm:flex-row">
        <div className="w-full sm:w-51 sm:shrink-0">
          <Input
            type="date"
            label="From"
            value={filters.customFrom}
            onChange={(e) => onChange({ customFrom: e.target.value })}
          />
        </div>
        <div className="w-full sm:w-51 sm:shrink-0">
          <Input
            type="date"
            label="To"
            value={filters.customTo}
            onChange={(e) => onChange({ customTo: e.target.value })}
          />
        </div>
      </div>
    )}
  </div>
)

type TransferStatus =
  | 'awaiting_acceptance'
  | 'ready_to_dispatch'
  | 'pending_receipt'
  | 'completed'
  | 'rejected'

interface TransferRow {
  key: string
  distributionId: number
  displayNo: string
  ptNo: string
  from: string
  toStore: string
  toCode: string
  products: string
  qty: string
  status: TransferStatus
  action: string
  allocationDate?: string
}

// The backend lifecycle only covers the three states below; "awaiting_acceptance"
// and "rejected" have no DistributionStatus behind them yet.
const STATUS_FROM_API: Partial<Record<DistributionStatus, TransferStatus>> = {
  DISTRIBUTION_CREATED: 'ready_to_dispatch',
  PRODUCTS_DISPATCHED: 'pending_receipt',
  STOCK_RECEIVED: 'completed',
}

const ACTION_LABEL: Record<TransferStatus, string> = {
  awaiting_acceptance: 'Review',
  ready_to_dispatch: 'Dispatch',
  pending_receipt: 'View',
  completed: 'View',
  rejected: 'Reason',
}

// `position` is the row's zero-based position across all pages, for the Sl No.
const toTransferRow = (
  summary: WarehouseDistributionSummary,
  position: number
): TransferRow => {
  const status = STATUS_FROM_API[summary.currentStatus] ?? 'ready_to_dispatch'

  return {
    key: String(summary.warehouseDistributionId ?? `row-${position}`),
    distributionId: summary.warehouseDistributionId,
    displayNo: String(position + 1),
    ptNo: summary.allocationNo,
    from: summary.fromStore || summary.fromId,
    toStore: summary.toStore || summary.toId,
    toCode: summary.toId,
    products: String(summary.productsCount ?? 0),
    qty: String(summary.totalIssueQuantity ?? 0),
    status,
    action: ACTION_LABEL[status],
    allocationDate: summary.allocationDate,
  }
}

const statusBadgeClass: Record<TransferStatus, string> = {
  awaiting_acceptance: 'border-danger-600 bg-danger-50 text-danger-600',
  ready_to_dispatch: 'border-info-600 bg-info-50 text-info-600',
  pending_receipt: 'border-primary-800 bg-primary-100 text-primary-800',
  completed: 'border-success-600 bg-success-50 text-success-800',
  rejected: 'border-warning-600 bg-warning-50 text-warning-600',
}

const statusLabel: Record<TransferStatus, string> = {
  awaiting_acceptance: 'Awaiting Acceptance',
  ready_to_dispatch: 'Ready to Dispatch',
  pending_receipt: 'Pending Receipt',
  completed: 'Completed',
  rejected: 'Rejected',
}

const TransferStatusBadge = ({ status }: { status: TransferStatus }) => (
  <span
    className={`inline-flex h-7 w-fit items-center justify-center whitespace-nowrap rounded-full border px-3 py-1 text-label-l3 font-medium ${statusBadgeClass[status]}`}
  >
    {statusLabel[status]}
  </span>
)

interface TransferColumn {
  header: string
  width?: string
  align?: 'left' | 'center'
  render: (row: TransferRow) => ReactNode
}

const buildTransferColumns = (
  onAction: (row: TransferRow) => void
): TransferColumn[] => [
  {
    header: 'Sl No.',
    width: 'w-[4%] min-w-14',
    align: 'center',
    render: (row) => (
      <span className="text-p3 font-semibold text-pneutral-900">
        {row.displayNo}
      </span>
    ),
  },
  {
    header: 'Transfer No.',
    width: 'w-[13%] min-w-32.5',
    align: 'center',
    render: (row) => (
      <span className="whitespace-nowrap text-label-l4 font-semibold text-pneutral-900">
        {row.ptNo}
      </span>
    ),
  },
  {
    header: 'From',
    width: 'w-[15%] min-w-37.5',
    align: 'center',
    render: (row) => (
      <span className="whitespace-nowrap text-label-l4 font-semibold text-pneutral-900">
        {row.from}
      </span>
    ),
  },
  {
    header: 'To',
    width: 'w-[21%] min-w-50',
    align: 'center',
    render: (row) => (
      <span className="whitespace-nowrap text-label-l4 font-semibold text-pneutral-900">
        {row.toStore}
      </span>
    ),
  },
  {
    header: 'Prod.',
    width: 'w-[6%] min-w-15',
    align: 'center',
    render: (row) => (
      <span className="text-label-l4 font-semibold text-pneutral-900">
        {row.products}
      </span>
    ),
  },
  {
    header: 'Qty',
    width: 'w-[7%] min-w-17.5',
    align: 'center',
    render: (row) => (
      <span className="text-label-l4 font-regular text-pneutral-900">
        {row.qty}
      </span>
    ),
  },
  {
    header: 'Status',
    width: 'w-[17%] min-w-42.5',
    align: 'center',
    render: (row) => <TransferStatusBadge status={row.status} />,
  },
  {
    header: 'Action',
    width: 'w-[17%] min-w-35',
    align: 'center',
    render: (row) => (
      <button
        type="button"
        onClick={() => onAction(row)}
        className="mx-auto flex h-9 min-w-27 items-center justify-center rounded-lg border-[1.5px] border-secondary-700 px-3 text-label-l3 font-medium text-secondary-700"
      >
        {row.action}
      </button>
    ),
  },
]

const PAGE_SIZE = 7

// `rows` is the current page only; the server pages and filters.
const TransfersTable = ({
  rows,
  loading,
  error,
  currentPage,
  totalItems,
  onPageChange,
  onSelectRow,
}: {
  rows: TransferRow[]
  loading: boolean
  error: string | null
  currentPage: number
  totalItems: number
  onPageChange: (page: number) => void
  onSelectRow: (row: TransferRow) => void
}) => {
  const transferColumns = buildTransferColumns(onSelectRow)
  const pageRows = rows

  return (
    <div className="flex w-full flex-col items-start gap-3">
      <h2 className="text-h6 font-semibold text-pneutral-900">
        Inter-Store Transfers
      </h2>

      {error && (
        <p className="text-label-l4 font-regular text-danger-600">{error}</p>
      )}

      <div className="w-full overflow-hidden rounded-xl border border-pneutral-100 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full table-fixed border-collapse">
            <thead>
              <tr className="h-18 bg-secondary-600">
                {transferColumns.map((col) => (
                  <th
                    key={col.header}
                    className={`border border-secondary-500 px-3 py-3 text-p3 font-semibold text-pneutral-50 ${
                      col.width ?? ''
                    } ${col.align === 'center' ? 'text-center' : 'text-left'}`}
                  >
                    {col.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td
                    colSpan={transferColumns.length}
                    className="h-40 text-center text-label-l4 text-pneutral-500"
                  >
                    Loading…
                  </td>
                </tr>
              ) : pageRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={transferColumns.length}
                    className="h-40 text-center text-label-l4 text-pneutral-500"
                  >
                    No records found.
                  </td>
                </tr>
              ) : (
                pageRows.map((row) => (
                  <tr key={row.key}>
                    {transferColumns.map((col) => (
                      <td
                        key={col.header}
                        className={`border border-pneutral-200 px-3 py-2.5 ${
                          col.align === 'center' ? 'text-center' : 'text-left'
                        }`}
                      >
                        {col.render(row)}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <PaginationFooter
          page={currentPage}
          pageSize={PAGE_SIZE}
          totalItems={totalItems}
          onPageChange={onPageChange}
        />
      </div>
    </div>
  )
}

type PageView = 'list' | 'details' | 'dispatch' | 'pending_receipt'

const InterStoreTransferPage = () => {
  const [view, setView] = useState<PageView>('list')
  const [activeTransfer, setActiveTransfer] = useState<TransferRow | null>(
    null
  )
  const [rows, setRows] = useState<TransferRow[]>([])
  const [totalCount, setTotalCount] = useState(0)
  const [currentPage, setCurrentPage] = useState(1)
  const [filters, setFilters] = useState<TransferFilters>(emptyTransferFilters)
  const [kpi, setKpi] = useState<WarehouseDistributionTransferKpi | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [activeDistribution, setActiveDistribution] =
    useState<WarehouseDistributionData | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  // Bumped to reload the list and the stat cards (e.g. after a dispatch).
  const [refreshKey, setRefreshKey] = useState(0)

  // Search goes to the server once typing pauses; a new search starts at page 1.
  const debouncedSearch = useDebouncedValue(filters.search.trim())
  const [appliedSearch, setAppliedSearch] = useState('')
  if (debouncedSearch !== appliedSearch) {
    setAppliedSearch(debouncedSearch)
    setCurrentPage(1)
  }

  const query = useMemo(
    () =>
      toTransferQuery(
        filters.status,
        filters.dateRange,
        filters.customFrom,
        filters.customTo,
        appliedSearch
      ),
    [filters.status, filters.dateRange, filters.customFrom, filters.customTo, appliedSearch]
  )

  // The table shows "Loading…" until the response for the current request lands.
  const requestKey = JSON.stringify({ query, currentPage, refreshKey })
  const [settledKey, setSettledKey] = useState<string | null>(null)
  const loading = settledKey !== requestKey

  useEffect(() => {
    let active = true
    const offset = (currentPage - 1) * PAGE_SIZE

    const request = query
      ? getSourceDistributionPage({ ...query, page: currentPage - 1, size: PAGE_SIZE })
      : Promise.resolve(null)

    request
      .then((result) => {
        if (!active) return
        const content = result?.content ?? []
        const total = result?.totalElements ?? 0
        // A refresh can shrink the result past the current page; go to the last one.
        if (content.length === 0 && total > 0 && currentPage > 1) {
          setCurrentPage(Math.max(1, result?.totalPages ?? 1))
          return
        }
        setRows(content.map((summary, i) => toTransferRow(summary, offset + i)))
        setTotalCount(total)
        setError(null)
      })
      .catch((err) => {
        if (!active) return
        console.error('Failed to fetch inter-store transfers:', err)
        setError(err instanceof Error ? err.message : 'Failed to load inter-store transfers.')
        setRows([])
        setTotalCount(0)
      })
      .finally(() => {
        if (active) setSettledKey(requestKey)
      })

    return () => {
      active = false
    }
  }, [query, currentPage, refreshKey, requestKey])

  // The stat cards cover the whole store, not the filtered list. A failing KPI call
  // only blanks the cards — the table still renders.
  useEffect(() => {
    let active = true
    getSourceTransferKpi()
      .then((result) => {
        if (active) setKpi(result)
      })
      .catch((err) => {
        console.error('Failed to fetch inter-store transfer KPIs:', err)
        if (active) setKpi(null)
      })
    return () => {
      active = false
    }
  }, [refreshKey])

  // Status / date changes start again at page 1; search does so once debounced.
  const updateFilters = (patch: Partial<TransferFilters>) => {
    setFilters((prev) => ({ ...prev, ...patch }))
    if (!('search' in patch)) setCurrentPage(1)
  }

  // Fetch the full distribution, then show the given screen. A transfer still awaiting
  // dispatch opens on the review screen; anything already dispatched opens on its summary.
  const openTransfer = async (row: TransferRow) => {
    const nextView: PageView =
      row.status === 'ready_to_dispatch' ? 'details' : 'pending_receipt'

    setActiveTransfer(row)
    setActiveDistribution(null)
    setDetailLoading(true)
    setView(nextView)
    try {
      setActiveDistribution(await getWarehouseDistribution(row.distributionId))
    } catch (err) {
      showToast.error(
        err instanceof Error
          ? err.message
          : 'Failed to fetch the transfer details.'
      )
    } finally {
      setDetailLoading(false)
    }
  }

  const backToList = () => {
    setView('list')
    setActiveTransfer(null)
    setActiveDistribution(null)
    setRefreshKey((key) => key + 1)
  }

  if (view === 'pending_receipt' && activeTransfer) {
    return (
      <div className="flex w-full flex-col items-start gap-4">
        <PendingReceipt
          referenceNo={activeTransfer.ptNo}
          fromStore={activeTransfer.from}
          destinationStore={activeTransfer.toStore}
          distribution={activeDistribution}
          onBack={backToList}
          onClose={backToList}
        />
      </div>
    )
  }

  if (view === 'dispatch' && activeTransfer) {
    return (
      <div className="flex min-h-full w-full flex-col items-start gap-4">
        <DispatchProducts
          transferNo={activeTransfer.ptNo}
          fromStore={activeTransfer.from}
          destinationStore={activeTransfer.toStore}
          status="ready_to_dispatch"
          distribution={activeDistribution}
          loading={detailLoading}
          onBack={() => setView('details')}
          onDispatched={(updated) => {
            setActiveDistribution(updated)
            setView('pending_receipt')
          }}
        />
      </div>
    )
  }

  if (view === 'details' && activeTransfer) {
    return (
      <div className="flex w-full flex-col items-start gap-4">
        <TransferDetails
          referenceNo={activeTransfer.ptNo}
          status={activeTransfer.status}
          distribution={activeDistribution}
          loading={detailLoading}
          onBack={backToList}
          onAccept={() => setView('dispatch')}
        />
      </div>
    )
  }

  return (
    <div className="flex w-full flex-col items-start gap-4">
      <HeaderRow />
      <StatCardsRow kpi={kpi} />
      <FiltersRow filters={filters} onChange={updateFilters} />
      <TransfersTable
        rows={rows}
        loading={loading}
        error={error}
        currentPage={currentPage}
        totalItems={totalCount}
        onPageChange={setCurrentPage}
        onSelectRow={openTransfer}
      />
    </div>
  )
}

export default InterStoreTransferPage
