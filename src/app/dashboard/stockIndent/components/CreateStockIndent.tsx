'use client'

import { useCallback, useEffect, useState } from 'react'
import Image from 'next/image'
import { CalendarDays } from 'lucide-react'
import Button from '@/app/components/common/Button'
import Input from '@/app/components/common/Input'
import TableWithoutGrid, { type TableColumn } from '@/app/components/common/table/TableWithoutGrid'
import { usePharmacyStore } from '@/store/pharmacyStore'
import { useWarehouseStore } from '@/store/warehouseStore'
import { getUserOrganization } from '@/services/SetupBusinessService'
import { getWarehousesByOrganizationId } from '@/services/SetupWarehouseService'
import { createStockIndent } from '@/services/StockIndentService'
import type { StockIndent } from '@/types/StockIndentData'
import { showToast } from '@/app/components/common/Toast'
import { useCurrentUserName } from '../../wearhouseStockReturn/useCurrentUserName'
import AddProducts, {
  ModalShell,
  actionsClass,
  formatQuantity,
  primaryButtonClass,
  whiteButtonClass,
  type StockIndentProductLine,
} from './AddProducts'

export const cardClass =
  'flex w-full flex-col gap-md rounded-2xl bg-white p-md shadow-[4px_4px_12px_-2px_#d5d5d433,-4px_-4px_12px_0px_#d5d5d433,0px_0px_12px_4px_#c0c1be33] sm:p-xlg'

// Figma field: 8px radius, no gap between label and box, label inset 4px.
const fieldClass = 'rounded-lg!'
const labelClass = 'mb-0! px-xxsm'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Today as "05-Aug-2026". */
const todayLabel = (): string => {
  const d = new Date()
  return `${String(d.getDate()).padStart(2, '0')}-${MONTHS[d.getMonth()]}-${d.getFullYear()}`
}

interface CentralWarehouse {
  warehouseId?: string
  warehouseName?: string
}

/**
 * The organization's Central Warehouse — every indent goes there. Uses the
 * warehouses already in the store, otherwise asks the backend (as Stock Return does).
 */
export const useCentralWarehouse = (): CentralWarehouse => {
  const storeId = useWarehouseStore((s) => s.warehouses[0]?.warehouseId)
  const storeName = useWarehouseStore((s) => s.warehouses[0]?.warehouseName)
  const [fetched, setFetched] = useState<CentralWarehouse | null>(null)

  useEffect(() => {
    if (storeId) return
    let active = true
    getUserOrganization()
      .then((org) =>
        org?.organizationId ? getWarehousesByOrganizationId(org.organizationId) : []
      )
      .then((warehouses) => {
        const wh = warehouses.find((w) => !!w.warehouseId)
        if (active && wh) setFetched({ warehouseId: wh.warehouseId, warehouseName: wh.warehouseName })
      })
      .catch((err) => console.error('Failed to fetch the Central Warehouse:', err))
    return () => {
      active = false
    }
  }, [storeId])

  return storeId ? { warehouseId: storeId, warehouseName: storeName } : (fetched ?? {})
}

/** Two lines are the same request when product and packaging match. */
const sameLine = (a: StockIndentProductLine, b: StockIndentProductLine) =>
  a.productId === b.productId && (a.packagingId ?? '') === (b.packagingId ?? '')

const cellText = 'text-p3 font-normal text-pneutral-900 break-words'

/**
 * Requested Products table (Figma 5294:43060). Widths are Figma's column
 * widths (+ the shared table's cell padding) as minimums, shared out in
 * proportion when the card is wider.
 */
const buildProductColumns = (
  onEdit: (index: number) => void,
  onDelete: (index: number) => void
): TableColumn<StockIndentProductLine & { index: number }>[] => [
  {
    header: 'Sl. No.',
    width: 'min-w-14 flex-[56_0_0px]',
    render: (r) => <span className={cellText}>{r.index + 1}</span>,
  },
  {
    header: 'Product Category',
    width: 'min-w-28 flex-[112_0_0px]',
    render: (r) => <span className={cellText}>{r.productCategoryName || '—'}</span>,
  },
  {
    header: 'Product Name',
    width: 'min-w-30.5 flex-[122_0_0px]',
    render: (r) => <span className={cellText}>{r.productName}</span>,
  },
  {
    header: 'Product Details',
    width: 'min-w-45.5 flex-[182_0_0px]',
    render: (r) => <span className={cellText}>{r.productDetails || '—'}</span>,
  },
  {
    header: 'Packaging Details',
    width: 'min-w-28 flex-[112_0_0px]',
    render: (r) => <span className={cellText}>{r.packagingLabel}</span>,
  },
  {
    header: 'Available Qty',
    width: 'min-w-19 flex-[76_0_0px]',
    render: (r) => (
      <span className={cellText}>{formatQuantity(r.availableQuantity, r.availableUnit)}</span>
    ),
  },
  {
    header: 'Required Qty',
    width: 'min-w-19 flex-[76_0_0px]',
    render: (r) => <span className={cellText}>{r.requiredQuantity}</span>,
  },
  {
    header: 'Unit',
    width: 'min-w-17 flex-[68_0_0px]',
    render: (r) => <span className={cellText}>{r.unit}</span>,
  },
  {
    header: 'Action',
    width: 'min-w-27 flex-[108_0_0px]',
    render: (r) => (
      <div className="flex items-center gap-xsm">
        <button
          type="button"
          aria-label={`Edit ${r.productName}`}
          title="Edit"
          onClick={() => onEdit(r.index)}
          className="shrink-0 cursor-pointer transition-opacity hover:opacity-70"
        >
          <Image src="/stockIndent/Edit.svg" alt="" width={24} height={24} />
        </button>
        <button
          type="button"
          aria-label={`Remove ${r.productName}`}
          title="Remove"
          onClick={() => onDelete(r.index)}
          className="shrink-0 cursor-pointer transition-opacity hover:opacity-70"
        >
          <Image src="/stockIndent/Delete.svg" alt="" width={24} height={24} />
        </button>
      </div>
    ),
  },
]

/**
 * Cancel Stock Indent? confirmation (Figma 5294:43147 / modal 5294:43325).
 * ✕, Keep Editing, Esc and the scrim stay on the form; Yes, Cancel leaves it.
 */
const CancelStockIndentDialog = ({
  onKeepEditing,
  onConfirm,
}: {
  onKeepEditing: () => void
  onConfirm: () => void
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onKeepEditing()
    document.addEventListener('keydown', onKey)
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
    }
  }, [onKeepEditing])

  return (
    <ModalShell title="Cancel Stock Indent?" widthClass="max-w-115" onClose={onKeepEditing}>
      <p className="w-full text-p3 font-normal text-pneutral-700">
        Are you sure you want to cancel this Stock Indent? The products you added will be discarded.
      </p>
      <div className={actionsClass}>
        <button type="button" onClick={onKeepEditing} className={whiteButtonClass} autoFocus>
          Keep Editing
        </button>
        <Button type="button" onClick={onConfirm} className={primaryButtonClass}>
          Yes, Cancel
        </Button>
      </div>
    </ModalShell>
  )
}

const REQUESTED_TO = 'Warehouse Manager'

interface CreateStockIndentProps {
  /** Back to the Stock Indent list (Figma: Cancel). */
  onCancel: () => void
  /** Called with the saved indent after a successful submit. */
  onSubmitted: (indent: StockIndent) => void
}

const CreateStockIndent = ({ onCancel, onSubmitted }: CreateStockIndentProps) => {
  const pharmacyName = usePharmacyStore((s) => s.selectedPharmacy?.pharmacyName) || '—'
  const requestedBy = useCurrentUserName()
  const { warehouseId, warehouseName = '—' } = useCentralWarehouse()
  const [submitting, setSubmitting] = useState(false)
  const [requestDate] = useState(todayLabel)
  const [addProductOpen, setAddProductOpen] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)
  /** Index of the line being edited, or null when adding a new one. */
  const [editIndex, setEditIndex] = useState<number | null>(null)

  const [products, setProducts] = useState<StockIndentProductLine[]>([])
  const [remarks, setRemarks] = useState('')
  const canSubmit = products.length > 0

  const openAdd = () => {
    setEditIndex(null)
    setAddProductOpen(true)
  }

  const closeCancel = useCallback(() => setCancelOpen(false), [])

  const closeModal = () => {
    setAddProductOpen(false)
    setEditIndex(null)
  }

  /** Add a line, or replace the edited one. Adding a product + packaging already in the list adds to its quantity. */
  const saveLine = (line: StockIndentProductLine) => {
    setProducts((prev) => {
      if (editIndex != null) {
        const rest = prev.filter((_, i) => i !== editIndex)
        const dup = rest.findIndex((p) => sameLine(p, line))
        if (dup === -1) return prev.map((p, i) => (i === editIndex ? line : p))
        // Edited into a line that already exists: fold them together.
        return rest.map((p, i) =>
          i === dup ? { ...line, requiredQuantity: p.requiredQuantity + line.requiredQuantity } : p
        )
      }
      const dup = prev.findIndex((p) => sameLine(p, line))
      if (dup === -1) return [...prev, line]
      return prev.map((p, i) =>
        i === dup ? { ...line, requiredQuantity: p.requiredQuantity + line.requiredQuantity } : p
      )
    })
    closeModal()
  }

  const submit = async () => {
    if (!canSubmit || submitting) return
    if (!warehouseId) {
      showToast.error('No Central Warehouse found for this organization.')
      return
    }
    setSubmitting(true)
    try {
      const saved = await createStockIndent({
        toWarehouseId: warehouseId,
        requestedTo: REQUESTED_TO,
        stockIndentRemarks: remarks.trim() || undefined,
        stockIndentDetails: products.map((p) => ({
          productId: p.productId,
          packagingId: p.packagingId,
          requestedQty: p.requiredQuantity,
        })),
      })
      showToast.success(
        saved?.stockIndentNo
          ? `Stock Indent ${saved.stockIndentNo} raised successfully`
          : 'Stock Indent raised successfully'
      )
      onSubmitted(saved)
    } catch (err) {
      showToast.error(err instanceof Error ? err.message : 'Failed to create stock indent')
      setSubmitting(false)
    }
  }

  const productColumns = buildProductColumns(
    (index) => {
      setEditIndex(index)
      setAddProductOpen(true)
    },
    (index) => setProducts((prev) => prev.filter((_, i) => i !== index))
  )

  return (
    <div className="flex w-full flex-col gap-xlg">
      {/* Title row */}
      <div className="flex w-full flex-col gap-xxsm">
        <h1 className="text-h5 font-semibold text-pneutral-900">Raise Stock Indent</h1>
        <p className="text-p3 font-normal text-pneutral-700">
          Add the products your pharmacy needs
        </p>
      </div>

      {/* Stock Indent Information */}
      <section className={cardClass}>
        <h2 className="text-h6 font-semibold text-pneutral-900">Stock Indent Information</h2>

        <div className="grid w-full grid-cols-1 gap-md sm:grid-cols-2">
          <Input
            label="Pharmacy Name"
            value={pharmacyName}
            readOnly
            className={fieldClass}
            labelClassName={labelClass}
          />
          <Input
            label="Requested By"
            value={requestedBy}
            readOnly
            className={fieldClass}
            labelClassName={labelClass}
          />
          <Input
            label="Request Date"
            value={requestDate}
            readOnly
            leftIcon={<CalendarDays size={20} className="text-pneutral-900" />}
            className={fieldClass}
            labelClassName={labelClass}
          />
          <Input
            label="Requested To"
            value={REQUESTED_TO}
            readOnly
            className={fieldClass}
            labelClassName={labelClass}
          />
          <Input
            label="Warehouse Name"
            value={warehouseName}
            readOnly
            className={fieldClass}
            labelClassName={labelClass}
            containerClassName="sm:col-span-2"
          />
        </div>
      </section>

      {/* Requested Products */}
      <section className={cardClass}>
        <div className="flex w-full flex-wrap items-center gap-md">
          <h2 className="min-w-0 flex-1 text-h6 font-semibold text-pneutral-900">
            Requested Products
          </h2>
          <Button
            type="button"
            onClick={openAdd}
            className="min-w-27 shrink-0 bg-primary-800! px-md font-medium! text-pneutral-50! drop-shadow-[-1px_1px_2px_#00000040]"
          >
            Add Product
          </Button>
        </div>

        {products.length === 0 ? (
          <div className="flex w-full flex-col items-center gap-xsm rounded-2xl bg-secondary-50 p-xlg text-center">
            <p className="text-h6 font-semibold text-pneutral-900">No products added yet</p>
            <p className="text-p3 font-normal text-pneutral-700">
              Select Add Product to start your stock requirement.
            </p>
          </div>
        ) : (
          <>
            {/* Table — scrolls sideways on narrow screens */}
            <div className="w-full overflow-x-auto">
              <div className="min-w-233">
                <TableWithoutGrid
                  columns={productColumns}
                  data={products.map((p, index) => ({ ...p, index }))}
                  rowKey={(r) => `${r.productId}-${r.packagingId ?? ''}`}
                  headerVariant="light"
                  container="none"
                />
              </div>
            </div>

            {/* Submit Details */}
            <div className="flex w-full flex-col gap-md">
              <Input
                label="Total Products"
                value={String(products.length)}
                readOnly
                className={fieldClass}
                labelClassName={labelClass}
              />
              <div className="flex w-full flex-col">
                <label
                  htmlFor="stock-indent-remarks"
                  className="px-xxsm text-label-l4 font-medium text-pneutral-800"
                >
                  Remarks (Optional)
                </label>
                <textarea
                  id="stock-indent-remarks"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="Add any additional information"
                  rows={4}
                  className="min-h-25 w-full resize-y rounded-lg border border-pneutral-300 bg-white p-sm text-p4 font-normal text-pneutral-900 outline-none placeholder:text-pneutral-500 focus:border-secondary-300 focus:ring-1 focus:ring-secondary-300"
                />
              </div>
            </div>
          </>
        )}
      </section>

      {/* Action row */}
      <div className="flex w-full flex-col-reverse gap-sm sm:flex-row sm:justify-end">
        <button
          type="button"
          onClick={() => setCancelOpen(true)}
          className="flex h-12 w-full min-w-27 items-center justify-center rounded-lg bg-white px-md text-label-l4 font-medium text-pneutral-900 drop-shadow-[-1px_1px_2px_#00000040] transition-colors hover:bg-pneutral-50 sm:w-35.25"
        >
          Cancel
        </button>
        <Button
          type="button"
          onClick={submit}
          disabled={!canSubmit || submitting}
          className="w-full min-w-27 px-md font-medium! drop-shadow-[-1px_1px_2px_#00000040] disabled:opacity-100! sm:w-auto bg-primary-800! text-pneutral-50! disabled:bg-primary-200! disabled:text-sneutral-300!"
        >
          {submitting ? 'Submitting…' : 'Submit Stock Indent'}
        </Button>
      </div>

      {addProductOpen && (
        <AddProducts
          key={editIndex ?? 'new'}
          initial={editIndex != null ? products[editIndex] : undefined}
          onClose={closeModal}
          onAdd={saveLine}
        />
      )}

      {cancelOpen && (
        <CancelStockIndentDialog onKeepEditing={closeCancel} onConfirm={onCancel} />
      )}
    </div>
  )
}

export default CreateStockIndent
