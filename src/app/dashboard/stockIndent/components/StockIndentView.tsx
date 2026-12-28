'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { isSuperAdminRole } from '@/access/accessControl'
import Button from '@/app/components/common/Button'
import { useAccess } from '@/app/components/providers/AccessProvider'
import { showToast } from '@/app/components/common/Toast'
import { getProductStockSummary } from '@/services/InventoryService'
import { ProductService } from '@/services/ProductService'
import { closeStockIndent, getStockIndentById } from '@/services/StockIndentService'
import { getUserNames } from '@/services/UserManagementService'
import { getStockIndentAllocations } from '@/services/WarehouseDistributionService'
import { PurchaseService } from '@/services/PurchaseService'
import { usePurchaseStore } from '@/store/usePurchaseStore'
import { usePharmacyStore } from '@/store/pharmacyStore'
import type { StockIndent } from '@/types/StockIndentData'
import type { DistributionStatus, WarehouseDistributionData } from '@/types/WarehouseDistributionData'
import {
  buildDetails,
  formatQuantity,
  loadMasterNames,
  packageUnit,
  packagingLabel,
  primaryButtonClass,
  type MasterRequestCache,
  type ProductListItem,
} from './AddProducts'
import type { ProductStockSummary } from '@/types/ProductData'
import CloseStockIndent from './CloseStockIndent'
import { cardClass, useCentralWarehouse } from './CreateStockIndent'
import StockIndentStatusBadge, { formatDateTime } from './StockIndentStatusBadge'

/* ------------------------------------------------------------------ */
/* Data                                                                */
/* ------------------------------------------------------------------ */

interface ProductRow {
  key: string
  productName: string
  productDetails: string
  packaging: string
  requiredQty: number
  allocatedQty: number
  pendingQty: number
  /** Undefined when the warehouse's stock couldn't be fetched; shown as "—". */
  warehouseQty?: number
  /** Smallest unit the warehouse stock is counted in, e.g. "Tablet" */
  stockUnit: string
  /** Package unit the quantities are requested in, e.g. "Strip" */
  unit: string
}

/**
 * Base units already allocated per product against the indent. Allocations the
 * destination rejected never delivered anything, so they don't count.
 */
const allocatedBaseByProduct = (allocations: WarehouseDistributionData[]) => {
  const byProduct = new Map<string, number>()
  allocations
    .filter((a) => a.currentStatus !== 'STOCK_REJECTED')
    .flatMap((a) => a.lines ?? [])
    .forEach((line) => {
      byProduct.set(line.productId, (byProduct.get(line.productId) ?? 0) + (line.issueQuantity || 0))
    })
  return byProduct
}

/** The indent's lines, completed with product master data and the warehouse's stock. */
const loadProductRows = async (
  indent: StockIndent,
  allocations: WarehouseDistributionData[],
  products: ProductListItem[],
  stock: ProductStockSummary[] | null
): Promise<ProductRow[]> => {
  const allocatedBase = allocatedBaseByProduct(allocations)
  // Every line shares the master lists, so each is fetched once.
  const masterCache: MasterRequestCache = new Map()

  return Promise.all(
    (indent.stockIndentDetails ?? []).map(async (line, index) => {
      const product = products.find((p) => p.productId === line.productId)
      const pkg = product?.packagingDetails?.find((p) => p.packagingId === line.packagingId)
      const stockRow = stock?.find((s) => s.productId === line.productId)
      const details = product
        ? buildDetails(product, await loadMasterNames(product, masterCache), {
            dosageForm: pkg?.purchaseSmallestUnitName,
            manufacturer: stockRow?.manufacturerName ?? undefined,
          }).summary
        : ''
      // Allocations are kept in base units (Tablet); the indent asks in packs (Strip).
      const unitsPerPack = pkg?.purchaseUnitContains && pkg.purchaseUnitContains > 0 ? pkg.purchaseUnitContains : 1
      const allocatedQty = Number(((allocatedBase.get(line.productId) ?? 0) / unitsPerPack).toFixed(2))

      return {
        key: String(line.stockIndentDetailsId ?? index),
        productName: line.productName || product?.productName || '—',
        productDetails: details || '—',
        packaging: packagingLabel(pkg),
        requiredQty: line.requestedQty,
        allocatedQty,
        pendingQty: Math.max(0, Number((line.requestedQty - allocatedQty).toFixed(2))),
        warehouseQty: stock ? (stockRow?.totalStock ?? 0) : undefined,
        stockUnit: pkg?.purchaseSmallestUnitName || '—',
        unit: packageUnit(pkg),
      }
    })
  )
}

/* ------------------------------------------------------------------ */
/* Pieces                                                              */
/* ------------------------------------------------------------------ */

const whiteButtonClass =
  'flex h-12 min-w-35.25 items-center justify-center whitespace-nowrap rounded-lg bg-white px-md text-label-l4 font-medium text-pneutral-900 drop-shadow-[-1px_1px_2px_#00000040] transition-colors hover:bg-pneutral-50'

const DetailPair = ({ label, value }: { label: string; value: React.ReactNode }) => (
  <div className="flex min-w-0 flex-col gap-xxsm">
    <dt className="font-body text-p2 font-normal text-pneutral-700">{label}</dt>
    <dd className="wrap-break-word font-body text-p3 font-semibold text-pneutral-900">{value}</dd>
  </div>
)

// Figma's column widths plus its 12px gap (6px either side of each cell); the
// outer cells also carry the row's 16px inset. Wider cards share out the rest.
type Column = { header: string; width: string; cell: (r: ProductRow, i: number) => React.ReactNode }

const COLUMNS: Column[] = [
  { header: 'Sl. No.', width: 'w-15.5', cell: (_, i) => i + 1 },
  { header: 'Product Name', width: 'w-33', cell: (r) => r.productName },
  { header: 'Product Details', width: 'w-48', cell: (r) => r.productDetails },
  { header: 'Packaging Details', width: 'w-28', cell: (r) => r.packaging },
  { header: 'Required Qty', width: 'w-19.5', cell: (r) => r.requiredQty },
  { header: 'Allocated Qty', width: 'w-19.5', cell: (r) => r.allocatedQty },
  { header: 'Pending Qty', width: 'w-19.5', cell: (r) => r.pendingQty },
  { header: 'Available Warehouse Qty', width: 'w-25.5', cell: (r) => (r.warehouseQty == null ? '—' : formatQuantity(r.warehouseQty, r.stockUnit)) },
  { header: 'Unit', width: 'w-16.5', cell: (r) => r.unit },
]

// A closed indent no longer draws on the warehouse, so its stock isn't shown (Figma 5294:44013).
const CLOSED_COLUMNS = COLUMNS.filter((c) => c.header !== 'Available Warehouse Qty')

const cellClass = 'wrap-break-word px-1.5 py-md first:pl-md last:pr-md'

const ProductsTable = ({ rows, columns }: { rows: ProductRow[] | null; columns: Column[] }) => (
  // Scrolls sideways on narrow screens
  <div className="w-full overflow-x-auto">
    <table className="w-full min-w-225 table-fixed border-collapse text-left font-body text-p3 text-pneutral-900">
      <thead className="bg-secondary-50">
        <tr>
          {columns.map((c) => (
            <th key={c.header} scope="col" className={`${c.width} ${cellClass} font-semibold`}>
              {c.header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows?.length ? (
          rows.map((row, index) => (
            <tr key={row.key} className="border-b border-pneutral-200">
              {columns.map((c) => (
                <td key={c.header} className={`${cellClass} font-normal`}>
                  {c.cell(row, index)}
                </td>
              ))}
            </tr>
          ))
        ) : (
          <tr>
            <td colSpan={columns.length} className="p-xlg text-center text-pneutral-700">
              {rows ? 'No products requested' : 'Loading…'}
            </td>
          </tr>
        )}
      </tbody>
    </table>
  </div>
)

const ALLOCATION_STATUS_LABEL: Record<DistributionStatus, string> = {
  DISTRIBUTION_CREATED: 'Ready to Dispatch',
  PRODUCTS_DISPATCHED: 'Pending Receipt',
  STOCK_RECEIVED: 'Completed',
  STOCK_REJECTED: 'Rejected',
}

// yyyy-mm-dd -> mm/yyyy, as on the allocation's Products table
const formatExpiry = (value?: string) => {
  const match = value?.match(/^(\d{4})-(\d{2})/)
  return match ? `${match[2]}/${match[1]}` : value || '—'
}

/** One allocation raised against the indent: its header, then the products it issues. */
const AllocationCard = ({ allocation }: { allocation: WarehouseDistributionData }) => {
  const status = allocation.currentStatus
  return (
    <div className="flex w-full flex-col gap-md rounded-xl border border-pneutral-200 p-md">
      <dl className="grid w-full grid-cols-1 gap-x-xlg gap-y-md sm:grid-cols-2 md:grid-cols-3">
        <DetailPair label="Allocation No" value={allocation.allocationNo || '—'} />
        <DetailPair label="Allocation Date" value={formatDateTime(allocation.allocationDate ?? '')} />
        <DetailPair
          label="Status"
          value={status ? ALLOCATION_STATUS_LABEL[status] ?? status : '—'}
        />
        <DetailPair label="Source" value={allocation.sourceName || allocation.sourceId || '—'} />
        <DetailPair
          label="Destination"
          value={allocation.destinationName || allocation.destinationId || '—'}
        />
        <DetailPair label="Purchase Invoice No." value={allocation.purchaseInvoiceNo || '—'} />
      </dl>

      <div className="w-full overflow-x-auto">
        <table className="w-full min-w-150 border-collapse text-left font-body text-p3 text-pneutral-900">
          <thead className="bg-secondary-50">
            <tr>
              {['Sl. No.', 'Product Name', 'Batch No.', 'Expiry Date', 'Issue Qty', 'Unit'].map((header) => (
                <th key={header} scope="col" className={`${cellClass} font-semibold`}>
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(allocation.lines ?? []).map((line, index) => {
              const unitsPerPack =
                line.packaging?.purchaseUnitContains && line.packaging.purchaseUnitContains > 0
                  ? line.packaging.purchaseUnitContains
                  : 1
              return (
                <tr
                  key={line.warehouseDistributionDetailsId ?? `${line.productId}-${line.batchId}`}
                  className="border-b border-pneutral-200"
                >
                  <td className={`${cellClass} font-normal`}>{index + 1}</td>
                  <td className={`${cellClass} font-normal`}>
                    {line.product?.productName || line.productId}
                  </td>
                  <td className={`${cellClass} font-normal`}>{line.batch?.batchNumber || '—'}</td>
                  <td className={`${cellClass} font-normal`}>{formatExpiry(line.batch?.expiryDate)}</td>
                  <td className={`${cellClass} font-normal`}>
                    {Number(((line.issueQuantity || 0) / unitsPerPack).toFixed(2))}
                  </td>
                  <td className={`${cellClass} font-normal`}>{line.packaging?.purchaseUnit || '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* View                                                                */
/* ------------------------------------------------------------------ */

interface StockIndentViewProps {
  stockIndentId: string
  /** The indent only carries the requester's user id; the list already knows the name. */
  requestedByName?: string
  onBack: () => void
  /** After the indent is closed (Figma: back to the list). */
  onClosed?: () => void
  /** The screens these open (Figma 5294:45406, 5294:46379) aren't built yet. */
  onCreatePurchase?: () => void
  onAllocate?: () => void
}

/** Review Stock Indent — Figma 5294:44639; a closed indent, with Closure Details — 5294:44013. */
const StockIndentView = ({
  stockIndentId,
  requestedByName,
  onBack,
  onClosed,
  onCreatePurchase,
  onAllocate,
}: StockIndentViewProps) => {
  const [indent, setIndent] = useState<StockIndent | null>(null)
  const [rows, setRows] = useState<ProductRow[] | null>(null)
  /** Whether a purchase (Goods Receipt) is already linked to this indent; null while loading. */
  const [hasPurchase, setHasPurchase] = useState<boolean | null>(null)
  /** Null while loading; stays empty if they couldn't be fetched (the indent still opens). */
  const [allocations, setAllocations] = useState<WarehouseDistributionData[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [closeOpen, setCloseOpen] = useState(false)
  const dismissClose = useCallback(() => setCloseOpen(false), [])
  const [closing, setClosing] = useState(false)
  const [closedByName, setClosedByName] = useState<string>()

  const pharmacies = usePharmacyStore((s) => s.pharmacies)
  const warehouse = useCentralWarehouse()

  useEffect(() => {
    let active = true
    const load = async () => {
      // Everything that doesn't need the indent starts alongside it, rather than
      // waiting for it. The extras never reject: if one fails, its part shows
      // empty or "—" and the indent still opens.
      const allocationsReq = getStockIndentAllocations(stockIndentId).catch(() => [] as WarehouseDistributionData[])
      // One indent can be linked to only one purchase. If this can't be read,
      // assume none: the backend still refuses a second purchase on create.
      const linkedIdsReq = PurchaseService.getLinkedStockIndentIds().catch(() => [] as number[])
      try {
        const found = await getStockIndentById(stockIndentId)
        if (!active) return
        setIndent(found)
        // Just the indent's own products, each on its own: one that can't be read
        // only loses its details, the other lines still show theirs.
        const productIds = [...new Set((found.stockIndentDetails ?? []).map((l) => l.productId))]
        const productsReq = Promise.all(
          productIds.map((id) =>
            (ProductService.getProductById(id) as Promise<ProductListItem | null>).catch(() => null)
          )
        ).then((list) => list.filter((p): p is ProductListItem => p != null))
        // The stock is the indent's warehouse's, so it waits for the indent.
        const stockReq = getProductStockSummary(found.toWarehouseId).catch(() => null)

        allocationsReq.then((a) => active && setAllocations(a))
        linkedIdsReq.then(
          (ids) => active && setHasPurchase(ids.includes(Number(found.stockIndentId ?? stockIndentId)))
        )
        const [foundAllocations, products, stock] = await Promise.all([allocationsReq, productsReq, stockReq])
        if (!active) return
        const productRows = await loadProductRows(found, foundAllocations, products, stock)
        if (active) setRows(productRows)
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Failed to fetch stock indent')
      }
    }
    load()
    return () => {
      active = false
    }
  }, [stockIndentId])

  const pharmacyName = pharmacies.find((p) => p.pharmacyId === indent?.fromPharmacyId)?.pharmacyName
  const warehouseName =
    warehouse.warehouseId === indent?.toWarehouseId ? warehouse.warehouseName : undefined
  const isClosed = indent?.stockIndentStatus?.toUpperCase() === 'CLOSED'
  // Only the warehouse side acts on an indent; the raising pharmacy just views it.
  // A super admin acts on it only while switched to the warehouse side.
  const { roleName, isWarehouseManager, actingAsWarehouse } = useAccess()
  const isWarehouseSide = isWarehouseManager || (isSuperAdminRole(roleName) && actingAsWarehouse)
  const showActions = !isClosed && isWarehouseSide
  // A completed indent is already fulfilled, so there is nothing left to close.
  const isCompleted = indent?.stockIndentStatus?.toUpperCase() === 'COMPLETED'
  const canClose = showActions && !isCompleted
  // Once stock has been allocated against the indent it is being fulfilled, so it
  // no longer needs a purchase or a new allocation. Hidden while allocations load,
  // so the buttons don't flash and then disappear.
  const canPurchaseOrAllocate = allocations !== null && allocations.length === 0
  // A pending indent offers only Close and Create Purchase: no allocating yet.
  const isPending = (indent?.stockIndentStatus ?? 'PENDING').toUpperCase() === 'PENDING'
  const canAllocate = !isPending && canPurchaseOrAllocate
  // A purchase already made for this indent can't be made again.
  const canCreatePurchase = (isPending || canPurchaseOrAllocate) && hasPurchase === false

  const router = useRouter()

  // Allocate Products opens Warehouse Distribution's Create Allocation at step 1,
  // with this indent's number ready in step 3's Stock Indent ID.
  const handleAllocate =
    onAllocate ??
    (() => {
      const params = new URLSearchParams({ view: 'create' })
      if (indent?.stockIndentNo) params.set('stockIndentNo', indent.stockIndentNo)
      router.push(`/dashboard/warehouseDistribution?${params.toString()}`)
    })

  // Create Purchase opens a fresh Goods Receipt with this indent already picked.
  const handleCreatePurchase =
    onCreatePurchase ??
    (() => {
      usePurchaseStore.getState().resetPurchase()
      router.push(`/dashboard/purchase?view=add&stockIndentId=${indent?.stockIndentId ?? stockIndentId}`)
    })

  // Closing is the only edit an indent gets, so on a closed one modifiedBy is
  // the user who closed it — a user id, shown by name once known.
  const closedById = isClosed ? indent?.modifiedBy : undefined
  useEffect(() => {
    if (!closedById) return
    let active = true
    getUserNames([])
      .then((users) => {
        const name = users.find((u) => String(u.userId) === closedById)?.userName
        if (active && name) setClosedByName(name)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [closedById])

  const confirmClose = async (reason: string) => {
    if (!indent?.stockIndentId) return
    setClosing(true)
    try {
      const closed = await closeStockIndent(indent.stockIndentId, reason)
      showToast.success(`Stock Indent ${closed?.stockIndentNo ?? indent.stockIndentNo ?? ''} closed successfully`)
      setCloseOpen(false)
      if (onClosed) onClosed()
      else setIndent((prev) => (prev ? { ...prev, ...closed, stockIndentDetails: prev.stockIndentDetails } : prev))
    } catch (err) {
      showToast.error(err instanceof Error ? err.message : 'Failed to close stock indent')
    } finally {
      setClosing(false)
    }
  }

  return (
    <div className="flex w-full flex-col gap-xlg">
      {/* Title row */}
      <div className="flex w-full flex-wrap items-center gap-md">
        <div className="flex min-w-0 flex-1 flex-col gap-xxsm">
          <div className="flex flex-wrap items-center gap-sm">
            <h1 className="text-h5 font-semibold text-pneutral-900">
              {isClosed ? 'Stock Indent Details' : 'Review Stock Indent'}
            </h1>
            {indent && <StockIndentStatusBadge status={indent.stockIndentStatus ?? 'PENDING'} />}
          </div>
          {indent && (
            <p className="font-body text-p3 font-normal text-pneutral-700">{indent.stockIndentNo ?? '—'}</p>
          )}
        </div>
        <button type="button" onClick={onBack} className={`${whiteButtonClass} shrink-0`}>
          Back
        </button>
      </div>

      {!indent ? (
        <section className={cardClass}>
          <p
            role={error ? 'alert' : 'status'}
            className={`w-full py-xlg text-center font-body text-p3 ${error ? 'text-warning-500' : 'text-pneutral-700'}`}
          >
            {error ?? 'Loading…'}
          </p>
        </section>
      ) : (
        <>
          {/* Stock Indent Details */}
          <section className={cardClass}>
            <h2 className="text-h6 font-semibold text-pneutral-900">Stock Indent Details</h2>
            <dl className="grid w-full grid-cols-1 gap-x-xlg gap-y-md sm:grid-cols-2 md:grid-cols-3">
              <DetailPair label="Stock Indent ID" value={indent.stockIndentNo ?? '—'} />
              <DetailPair label="Pharmacy Name" value={pharmacyName ?? '—'} />
              <DetailPair label="Requested By" value={requestedByName || indent.requestedBy || '—'} />
              <DetailPair label="Requested On" value={formatDateTime(indent.stockIndentDate ?? '')} />
              <DetailPair label="Requested To" value={indent.requestedTo || 'Warehouse Manager'} />
              <DetailPair label="Warehouse Name" value={warehouseName ?? '—'} />
              <DetailPair
                label="Total Products"
                value={indent.totalProducts ?? indent.stockIndentDetails?.length ?? 0}
              />
              <DetailPair label="Remarks" value={indent.stockIndentRemarks || '—'} />
              <DetailPair
                label="Last Updated On"
                value={formatDateTime(indent.lastUpdatedOn ?? indent.stockIndentDate ?? '')}
              />
            </dl>
          </section>

          {/* Requested Product Details */}
          <section className={cardClass}>
            <h2 className="text-h6 font-semibold text-pneutral-900">Requested Product Details</h2>
            {error ? (
              <p role="alert" className="font-body text-p3 text-warning-500">
                {error}
              </p>
            ) : (
              <ProductsTable rows={rows} columns={isClosed ? CLOSED_COLUMNS : COLUMNS} />
            )}
          </section>

          {/* Allocation Details */}
          <section className={cardClass}>
            <h2 className="text-h6 font-semibold text-pneutral-900">Allocation Details</h2>
            {allocations === null ? (
              <p role="status" className="w-full py-md text-center font-body text-p3 text-pneutral-700">
                Loading…
              </p>
            ) : allocations.length === 0 ? (
              <div className="w-full rounded-2xl bg-secondary-50 p-xlg text-center">
                <p className="font-body text-p3 font-semibold text-pneutral-900">No products allocated yet</p>
              </div>
            ) : (
              allocations.map((allocation) => (
                <AllocationCard key={allocation.warehouseDistributionId ?? allocation.allocationNo} allocation={allocation} />
              ))
            )}
          </section>

          {/* Closure Details — only once the indent is closed */}
          {isClosed && (
            <section className={cardClass}>
              <h2 className="text-h6 font-semibold text-pneutral-900">Closure Details</h2>
              <dl className="grid w-full grid-cols-1 gap-x-xlg gap-y-md sm:grid-cols-2 md:grid-cols-3">
                <DetailPair label="Closure Reason" value={indent.closureReason || '—'} />
                <DetailPair label="Closed By" value={closedByName || indent.modifiedBy || '—'} />
                <DetailPair label="Closed On" value={formatDateTime(indent.modifiedAt ?? '')} />
              </dl>
            </section>
          )}

          {/* Action row — warehouse manager / super admin only, and not on a closed indent */}
          {showActions && (canClose || canCreatePurchase || canAllocate) && (
            <div className="flex w-full flex-col gap-sm sm:flex-row sm:flex-wrap sm:justify-end">
              {canClose && (
                <button type="button" onClick={() => setCloseOpen(true)} className={whiteButtonClass}>
                  Close Stock Indent
                </button>
              )}
              {canCreatePurchase && (
                <button type="button" onClick={handleCreatePurchase} className={whiteButtonClass}>
                  Create Purchase
                </button>
              )}
              {canAllocate && (
                <Button type="button" onClick={handleAllocate} className={primaryButtonClass}>
                  Allocate Products
                </Button>
              )}
            </div>
          )}

          {closeOpen && canClose && (
            <CloseStockIndent
              stockIndentNo={indent.stockIndentNo ?? '—'}
              pharmacyName={pharmacyName}
              onClose={dismissClose}
              onConfirm={confirmClose}
              submitting={closing}
            />
          )}
        </>
      )}
    </div>
  )
}

export default StockIndentView
