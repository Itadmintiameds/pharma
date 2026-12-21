'use client'

import { useCallback, useEffect, useState } from 'react'
import { isSuperAdminRole } from '@/access/accessControl'
import Button from '@/app/components/common/Button'
import { useAccess } from '@/app/components/providers/AccessProvider'
import { showToast } from '@/app/components/common/Toast'
import { getProductStockSummary } from '@/services/InventoryService'
import { ProductService } from '@/services/ProductService'
import { closeStockIndent, getStockIndentById } from '@/services/StockIndentService'
import { getUserNames } from '@/services/UserManagementService'
import { usePharmacyStore } from '@/store/pharmacyStore'
import type { StockIndent } from '@/types/StockIndentData'
import {
  buildDetails,
  formatQuantity,
  loadMasterNames,
  packageUnit,
  packagingLabel,
  primaryButtonClass,
  type ProductListItem,
} from './AddProducts'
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

/** The indent's lines, completed with product master data and the warehouse's stock. */
const loadProductRows = async (indent: StockIndent): Promise<ProductRow[]> => {
  // Both are extras: if one fails, its columns show "—" and the indent still opens.
  const [products, stock] = await Promise.all([
    ProductService.getAllProducts().catch(() => []) as Promise<ProductListItem[]>,
    getProductStockSummary(indent.toWarehouseId).catch(() => null),
  ])

  return Promise.all(
    (indent.stockIndentDetails ?? []).map(async (line, index) => {
      const product = products.find((p) => p.productId === line.productId)
      const pkg = product?.packagingDetails?.find((p) => p.packagingId === line.packagingId)
      const stockRow = stock?.find((s) => s.productId === line.productId)
      const details = product
        ? buildDetails(product, await loadMasterNames(product), {
            dosageForm: pkg?.purchaseSmallestUnitName,
            manufacturer: stockRow?.manufacturerName ?? undefined,
          }).summary
        : ''
      // The backend can't allocate yet, so nothing on any indent has been
      // allocated: every requested unit is still pending.
      const allocatedQty = 0

      return {
        key: String(line.stockIndentDetailsId ?? index),
        productName: line.productName || product?.productName || '—',
        productDetails: details || '—',
        packaging: packagingLabel(pkg),
        requiredQty: line.requestedQty,
        allocatedQty,
        pendingQty: line.requestedQty - allocatedQty,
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
      try {
        const found = await getStockIndentById(stockIndentId)
        if (!active) return
        setIndent(found)
        const productRows = await loadProductRows(found)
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
  const { roleName, isWarehouseManager } = useAccess()
  const showActions = !isClosed && (isWarehouseManager || isSuperAdminRole(roleName))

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
            <div className="w-full rounded-2xl bg-secondary-50 p-xlg text-center">
              <p className="font-body text-p3 font-semibold text-pneutral-900">No products allocated yet</p>
            </div>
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
          {showActions && (
            <div className="flex w-full flex-col gap-sm sm:flex-row sm:flex-wrap sm:justify-end">
              <button type="button" onClick={() => setCloseOpen(true)} className={whiteButtonClass}>
                Close Stock Indent
              </button>
              <button type="button" onClick={onCreatePurchase} className={whiteButtonClass}>
                Create Purchase
              </button>
              <Button type="button" onClick={onAllocate} className={primaryButtonClass}>
                Allocate Products
              </Button>
            </div>
          )}

          {closeOpen && showActions && (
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
