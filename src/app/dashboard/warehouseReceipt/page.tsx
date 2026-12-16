'use client'

import { ReactNode, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ClipboardList, CheckCircle2, Package } from 'lucide-react'
import PaginationFooter from '@/app/components/common/table/Pagination'
import StockReceiptView from './components/StockReceipt'
import ReceiptCompleteView from './components/ReceiptComplete'
import {
  getDestinationDistributionPage,
  getDestinationReceiptKpi,
  getWarehouseDistribution,
} from '@/services/WarehouseDistributionService'
import {
  WarehouseDistributionData,
  WarehouseDistributionReceiptKpi,
  WarehouseDistributionSummary,
} from '@/types/WarehouseDistributionData'
import { formatDate } from '@/utils/formatDate'
import { showToast } from '@/app/components/common/Toast'
import { useModulePermissions } from '@/hooks/useModulePermissions'

interface StatCardProps {
  icon: ReactNode
  iconBg: string
  label: string
  value: string
}

const StatCard = ({ icon, iconBg, label, value }: StatCardProps) => (
  <div className="flex h-[108px] w-72 flex-col gap-0.5 rounded-xl border border-pneutral-100 bg-white p-4">
    <div className="flex w-full items-center gap-2">
      <div
        className={`flex size-[52px] shrink-0 items-center justify-center rounded-full ${iconBg}`}
      >
        {icon}
      </div>

      <div className="flex min-w-0 flex-1 flex-col justify-center gap-1">
        <p className="whitespace-nowrap text-label-l4 font-medium text-pneutral-900">
          {label}
        </p>
        <p className="text-h4 font-medium text-pneutral-900">{value}</p>
      </div>
    </div>
  </div>
)

type ReceiptStatus = 'Awaiting Dispatch' | 'Pending Receipt' | 'Completed'

interface StockReceipt {
  id: number
  warehouseDistributionId: number
  transferNo: string
  from: string
  products: number
  quantity: number
  date: string
  status: ReceiptStatus
}

// Receipt-side view of the distribution lifecycle:
//   DISTRIBUTION_CREATED  -> Awaiting Dispatch (not yet sent — nothing to receive)
//   PRODUCTS_DISPATCHED   -> Pending Receipt   (in flight — ready to action)
//   STOCK_RECEIVED        -> Completed
// `position` is the row's zero-based position across all pages, for the Sl No.
const mapSummaryToReceipt = (
  summary: WarehouseDistributionSummary,
  position: number
): StockReceipt => ({
  id: position + 1,
  warehouseDistributionId: summary.warehouseDistributionId,
  transferNo: summary.allocationNo,
  from: summary.fromStore ?? '—',
  products: summary.productsCount,
  // totalDispatchedQuantity is legitimately 0 before dispatch happens — fall
  // back to what was issued so the row shows the expected quantity instead
  // of a confusing "0 PU".
  quantity: summary.totalDispatchedQuantity || summary.totalIssueQuantity,
  date: formatDate(summary.allocationDate),
  status:
    summary.currentStatus === 'STOCK_RECEIVED'
      ? 'Completed'
      : summary.currentStatus === 'PRODUCTS_DISPATCHED'
        ? 'Pending Receipt'
        : 'Awaiting Dispatch',
})

const RECEIPT_STATUS_CLASS: Record<ReceiptStatus, string> = {
  'Awaiting Dispatch': 'border-warning-600 bg-warning-50 text-warning-600',
  'Pending Receipt': 'border-danger-600 bg-danger-50 text-danger-600',
  Completed: 'border-success-600 bg-success-50 text-success-800',
}

const ReceiptStatusBadge = ({ status }: { status: ReceiptStatus }) => (
  <span
    className={`inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-full border px-3 py-1 text-label-l3 font-medium ${RECEIPT_STATUS_CLASS[status]}`}
  >
    {status}
  </span>
)

interface ReceiptColumn {
  header: string
  width?: string
  align?: 'left' | 'center'
  render: (row: StockReceipt) => ReactNode
}

const buildReceiptColumns = (
  onReceiveNow: (row: StockReceipt) => void,
  onView: (row: StockReceipt) => void,
  /** Receiving stock writes it into this store, so CREATE gates the action. */
  canReceive = true
): ReceiptColumn[] => [
  {
    header: 'Sl No.',
    width: 'w-[4%] min-w-14',
    align: 'center',
    render: (row) => (
      <span className="text-p3 font-semibold text-pneutral-900">{row.id}</span>
    ),
  },
  {
    header: 'Transfer No.',
    width: 'w-[13%] min-w-35',
    align: 'center',
    render: (row) => (
      <span className="whitespace-nowrap text-label-l4 font-semibold text-pneutral-900">
        {row.transferNo}
      </span>
    ),
  },
  {
    header: 'From',
    width: 'w-[15%] min-w-35',
    align: 'center',
    render: (row) => (
      <span className="whitespace-nowrap text-label-l4 font-semibold text-pneutral-900">
        {row.from}
      </span>
    ),
  },
  {
    header: 'Products',
    width: 'w-[8%] min-w-17.5',
    align: 'center',
    render: (row) => (
      <span className="text-label-l4 font-semibold text-pneutral-900">
        {row.products}
      </span>
    ),
  },
  {
    header: 'Quantity (Purchase Units)',
    width: 'w-[14%] min-w-27.5',
    align: 'center',
    render: (row) => (
      <span className="text-label-l4 font-semibold text-pneutral-900">
        {row.quantity}
      </span>
    ),
  },
  {
    header: 'Date',
    width: 'w-[11%] min-w-27.5',
    align: 'center',
    render: (row) => (
      <span className="whitespace-nowrap text-label-l4 font-regular text-pneutral-900">
        {row.date}
      </span>
    ),
  },
  {
    header: 'Status',
    width: 'w-[16%] min-w-37.5',
    align: 'center',
    render: (row) => <ReceiptStatusBadge status={row.status} />,
  },
  {
    header: 'Action',
    width: 'w-[19%] min-w-32.5',
    align: 'center',
    render: (row) =>
      row.status === 'Pending Receipt' && canReceive ? (
        <button
          type="button"
          onClick={() => onReceiveNow(row)}
          className="mx-auto flex h-9 min-w-27 items-center justify-center rounded-lg bg-secondary-700 px-3 text-label-l3 font-medium text-pneutral-50"
        >
          Receive Now
        </button>
      ) : row.status === 'Completed' || row.status === 'Pending Receipt' ? (
        <button
          type="button"
          onClick={() => onView(row)}
          className="mx-auto flex h-9 min-w-27 items-center justify-center rounded-lg border-[1.5px] border-secondary-700 px-3 text-label-l3 font-medium text-secondary-700"
        >
          View
        </button>
      ) : (
        // Awaiting Dispatch — nothing has been sent yet, so there's nothing to
        // receive or view.
        <span className="text-label-l4 font-regular text-pneutral-500">—</span>
      ),
  },
]

const PAGE_SIZE = 7

type View = 'list' | 'receipt' | 'complete'

const WarehouseReceiptPage = () => {
  const router = useRouter()
  // CREATE gates receiving stock; the receipt screens gate their own PRINT/EXPORT.
  const { canCreate } = useModulePermissions('WAREHOUSE_RECEIPT')

  const [currentPage, setCurrentPage] = useState(1)
  const [view, setView] = useState<View>('list')

  // The current page only; the server pages the list.
  const [receipts, setReceipts] = useState<StockReceipt[]>([])
  const [totalCount, setTotalCount] = useState(0)
  const [kpi, setKpi] = useState<WarehouseDistributionReceiptKpi | null>(null)
  // Bumped to reload the list and the stat cards (e.g. after receiving stock).
  const [refreshKey, setRefreshKey] = useState(0)

  const [activeReceipt, setActiveReceipt] = useState<StockReceipt | null>(null)
  const [activeDistribution, setActiveDistribution] =
    useState<WarehouseDistributionData | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)

  // "Loading…" shows until the response for the current request lands.
  const requestKey = `${currentPage}:${refreshKey}`
  const [settledKey, setSettledKey] = useState<string | null>(null)
  const loading = settledKey !== requestKey

  useEffect(() => {
    let active = true
    const offset = (currentPage - 1) * PAGE_SIZE

    getDestinationDistributionPage({ page: currentPage - 1, size: PAGE_SIZE })
      .then((result) => {
        if (!active) return
        // A refresh can shrink the list past the current page; go to the last one.
        if (result.content.length === 0 && result.totalElements > 0 && currentPage > 1) {
          setCurrentPage(Math.max(1, result.totalPages))
          return
        }
        setReceipts(result.content.map((summary, i) => mapSummaryToReceipt(summary, offset + i)))
        setTotalCount(result.totalElements)
      })
      .catch((error) => {
        if (!active) return
        showToast.error(
          error instanceof Error
            ? error.message
            : 'Failed to fetch incoming stock distributions.'
        )
        setReceipts([])
        setTotalCount(0)
      })
      .finally(() => {
        if (active) setSettledKey(requestKey)
      })

    return () => {
      active = false
    }
  }, [currentPage, refreshKey, requestKey])

  // The stat cards cover the whole store, independent of the page shown. A failing
  // KPI call leaves the cards at zero; the table still renders.
  useEffect(() => {
    let active = true
    getDestinationReceiptKpi()
      .then((result) => {
        if (active) setKpi(result)
      })
      .catch((error) => {
        console.error('Failed to fetch stock receipt KPIs:', error)
        if (active) setKpi(null)
      })
    return () => {
      active = false
    }
  }, [refreshKey])

  // Fetch the full distribution, then show the given view (receive form or completed).
  const openDetail = async (row: StockReceipt, nextView: 'receipt' | 'complete') => {
    setActiveReceipt(row)
    setActiveDistribution(null)
    setDetailLoading(true)
    setView(nextView)
    try {
      const detail = await getWarehouseDistribution(row.warehouseDistributionId)
      setActiveDistribution(detail)
    } catch (error) {
      showToast.error(
        error instanceof Error
          ? error.message
          : 'Failed to fetch the distribution details.'
      )
    } finally {
      setDetailLoading(false)
    }
  }

  const backToList = () => {
    setView('list')
    setActiveReceipt(null)
    setActiveDistribution(null)
    setRefreshKey((key) => key + 1)
  }

  if (view === 'complete') {
    return (
      <ReceiptCompleteView
        referenceNo={activeReceipt?.transferNo}
        fromStore={activeReceipt?.from}
        distribution={activeDistribution}
        onGoToDashboard={() => {
          backToList()
          router.push('/dashboard/warehouseReceipt')
        }}
      />
    )
  }

  if (view === 'receipt' && activeReceipt) {
    return (
      <StockReceiptView
        referenceNo={activeReceipt.transferNo}
        fromLocation={activeReceipt.from}
        distribution={activeDistribution}
        loading={detailLoading}
        onBack={backToList}
        onReceived={(updated) => {
          setActiveDistribution(updated)
          setView('complete')
        }}
      />
    )
  }

  const receiptColumns = buildReceiptColumns(
    (row) => openDetail(row, 'receipt'),
    (row) => openDetail(row, 'complete'),
    canCreate
  )

  const pad2 = (n: number) => String(n).padStart(2, '0')

  return (
    <div className="flex w-full flex-col items-start gap-4">
      <div className="flex w-full flex-col items-start gap-1">
        <h1 className="text-h4 font-semibold text-pneutral-900">
          Stock Receipt Dashboard
        </h1>
        <p className="text-p3 font-regular text-pneutral-900">
          Receive and verify stock sent from Central Warehouse
        </p>
      </div>

      <div className="flex w-full flex-wrap items-start gap-4">
        <StatCard
          icon={<ClipboardList className="size-6 text-secondary-700" strokeWidth={1.8} />}
          iconBg="bg-secondary-100"
          label="Pending Receipts"
          value={pad2(kpi?.pendingReceipts ?? 0)}
        />
        <StatCard
          icon={<CheckCircle2 className="size-6 text-success-600" strokeWidth={1.8} />}
          iconBg="bg-success-50"
          label="Received Today"
          value={pad2(kpi?.receivedToday ?? 0)}
        />
        <StatCard
          icon={<Package className="size-6 text-info-600" strokeWidth={1.8} />}
          iconBg="bg-info-50"
          label="Products Received Today"
          value={pad2(kpi?.productsReceivedToday ?? 0)}
        />
      </div>

      <div className="flex w-full flex-col items-start gap-2">
        <h2 className="text-h6 font-semibold text-pneutral-900">
          Recent Stock Receipts
        </h2>

        {loading ? (
          <p className="w-full py-8 text-center text-p3 font-regular text-pneutral-500">
            Loading stock receipts…
          </p>
        ) : receipts.length === 0 ? (
          <p className="w-full py-8 text-center text-p3 font-regular text-pneutral-500">
            No stock receipts found.
          </p>
        ) : (
          <div className="w-full overflow-hidden rounded-xl border border-pneutral-100 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full table-fixed border-collapse">
                <thead>
                  <tr className="bg-secondary-600">
                    {receiptColumns.map((col) => (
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
                  {receipts.map((row) => (
                      <tr key={row.id}>
                        {receiptColumns.map((col) => (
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
                    ))}
                </tbody>
              </table>
            </div>

            <PaginationFooter
              page={currentPage}
              pageSize={PAGE_SIZE}
              totalItems={totalCount}
              onPageChange={setCurrentPage}
            />
          </div>
        )}
      </div>
    </div>
  )
}

export default WarehouseReceiptPage
