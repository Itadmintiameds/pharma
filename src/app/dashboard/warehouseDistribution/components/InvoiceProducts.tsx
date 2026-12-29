'use client'

import { useEffect, useState } from 'react'
import { getStockIndentInvoiceProducts } from '@/services/WarehouseDistributionService'
import { StockIndentInvoiceProduct } from '@/types/WarehouseDistributionData'
import { AllocationDraft, AllocationDraftLine } from '@/app/dashboard/warehouseDistribution/allocationDraft'

// Same identity AddProducts gives a cart line: a batch within a packaging.
const rowKey = (row: StockIndentInvoiceProduct) =>
  `${row.productId}-${row.batchId ?? ''}-${row.packagingId ?? ''}`

const unitsPerPack = (row: StockIndentInvoiceProduct) =>
  row.unitContains > 0 ? row.unitContains : 1

// The API sends base units; the table shows purchase units, as the indent does.
const toPurchaseUnits = (row: StockIndentInvoiceProduct, baseQty: number) =>
  Number((baseQty / unitsPerPack(row)).toFixed(2))

// yyyy-mm-dd -> mm/yyyy
const formatExpiry = (value?: string | null) => {
  const match = value?.match(/^(\d{4})-(\d{2})-\d{2}/)
  return match ? `${match[2]}/${match[1]}` : value || '—'
}

type IssueQtyMap = Record<string, number>

// Most that may be issued from one row, in purchase units: no more than the batch has
// in stock, and no more than the product's pending qty left after its other rows.
const maxIssueQty = (
  rows: StockIndentInvoiceProduct[],
  row: StockIndentInvoiceProduct,
  qtyByRow: IssueQtyMap
) => {
  const usedByOtherRows = rows
    .filter((other) => other.productId === row.productId && rowKey(other) !== rowKey(row))
    .reduce((sum, other) => sum + (qtyByRow[rowKey(other)] ?? 0) * unitsPerPack(other), 0)
  const remainingPending = Math.max(0, row.pendingQty - usedByOtherRows)
  return Math.floor(Math.min(row.availableQty, remainingPending) / unitsPerPack(row))
}

// Issue Qty starts at the pending qty, capped by stock; when a product has several
// batches, the pending qty is filled from them in order.
const defaultIssueQty = (rows: StockIndentInvoiceProduct[]): IssueQtyMap => {
  const qtyByRow: IssueQtyMap = {}
  rows.forEach((row) => {
    qtyByRow[rowKey(row)] = maxIssueQty(rows, row, qtyByRow)
  })
  return qtyByRow
}

const toDraftLines = (
  rows: StockIndentInvoiceProduct[],
  qtyByRow: IssueQtyMap
): AllocationDraftLine[] =>
  rows
    .filter((row) => row.batchId && (qtyByRow[rowKey(row)] ?? 0) > 0)
    .map((row) => ({
      id: rowKey(row),
      productId: row.productId,
      productName: row.productName,
      packagingId: row.packagingId ?? '',
      batchId: row.batchId ?? '',
      batchNo: row.batchNo ?? '—',
      purchaseUnit: row.purchaseUnit ?? '',
      smallestUnit: row.unitContains > 0 ? row.smallestUnit ?? '' : '',
      unitContains: unitsPerPack(row),
      availableQuantity: row.availableQty,
      // Entered in purchase units, stored in base units like the rest of the flow.
      issueQuantity: (qtyByRow[rowKey(row)] ?? 0) * unitsPerPack(row),
    }))

type InvoiceProductsProps = {
  draft: AllocationDraft
  onChange: (patch: Partial<AllocationDraft>) => void
}

const InvoiceProducts = ({ draft, onChange }: InvoiceProductsProps) => {
  const stockIndentId = draft.stockIndentId
  const sourceId = draft.sourceId
  const requestKey = `${stockIndentId}|${sourceId}`

  // Tagged with the request it answers, so "loading" is just "no result for it yet".
  const [result, setResult] = useState<{
    key: string
    rows: StockIndentInvoiceProduct[]
    error?: string
  } | null>(null)
  const [qtyByRow, setQtyByRow] = useState<IssueQtyMap>({})

  useEffect(() => {
    if (stockIndentId == null || !sourceId) return
    let active = true
    const key = `${stockIndentId}|${sourceId}`
    getStockIndentInvoiceProducts(stockIndentId, sourceId)
      .then((rows) => {
        if (!active) return
        // Coming back from Review keeps what was entered; otherwise prefill.
        const kept = new Map(draft.lines.map((line) => [line.id, line]))
        const initial = rows.some((row) => kept.has(rowKey(row)))
          ? Object.fromEntries(
              rows.map((row) => [
                rowKey(row),
                Math.round((kept.get(rowKey(row))?.issueQuantity ?? 0) / unitsPerPack(row)),
              ])
            )
          : defaultIssueQty(rows)
        setResult({ key, rows })
        setQtyByRow(initial)
        onChange({ lines: toDraftLines(rows, initial) })
      })
      .catch((err) => {
        if (!active) return
        setResult({
          key,
          rows: [],
          error: err instanceof Error ? err.message : 'Failed to fetch the purchase invoice products.',
        })
      })
    return () => {
      active = false
    }
    // Only refetch when the indent or source changes — not on every line edit.
  }, [stockIndentId, sourceId])

  const current = result?.key === requestKey ? result : null
  const rows = current?.rows ?? []

  const handleQtyChange = (row: StockIndentInvoiceProduct, raw: string) => {
    const typed = Number(raw.replace(/[^0-9]/g, '')) || 0
    const qty = Math.min(typed, maxIssueQty(rows, row, qtyByRow))
    const next = { ...qtyByRow, [rowKey(row)]: qty }
    setQtyByRow(next)
    onChange({ lines: toDraftLines(rows, next) })
  }

  const headers = [
    'Product Name',
    'Batch No.',
    'Expiry Date',
    'Requested Qty',
    'Allocated Qty',
    'Pending Qty',
    'Available Qty',
    'Issue Qty',
    'Unit',
  ]

  return (
    <div className="flex w-full flex-col gap-3 rounded-2xl bg-white p-4 shadow-xsm">
      <p className="text-h6 font-semibold text-pneutral-900">Products from Purchase Invoice</p>
      <p className="text-p2 font-normal text-pneutral-700">
        Issue Qty is filled from the pending quantity and available stock. You can reduce it if
        required.
      </p>

      {!current ? (
        <p className="py-6 text-center text-p3 text-pneutral-500">Loading products...</p>
      ) : current.error ? (
        <p className="py-6 text-center text-p3 text-warning-500">{current.error}</p>
      ) : rows.length === 0 ? (
        <p className="py-6 text-center text-p3 text-pneutral-500">
          No products found on purchase invoice {draft.purchaseInvoiceNo}.
        </p>
      ) : (
        <div className="w-full overflow-x-auto">
          <table className="w-full min-w-180 border-collapse text-left">
            <thead>
              <tr className="bg-secondary-50">
                {headers.map((header) => (
                  <th key={header} className="p-3 text-p3 font-semibold text-pneutral-900">
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const key = rowKey(row)
                const max = maxIssueQty(rows, row, qtyByRow)
                return (
                  <tr key={key} className="border-b border-pneutral-200">
                    <td className="p-3 text-p3 text-pneutral-900">{row.productName}</td>
                    <td className="p-3 text-p3 text-pneutral-900">{row.batchNo || '—'}</td>
                    <td className="p-3 text-p3 text-pneutral-900">{formatExpiry(row.expiryDate)}</td>
                    <td className="p-3 text-p3 text-pneutral-900">
                      {toPurchaseUnits(row, row.requestedQty)}
                    </td>
                    <td className="p-3 text-p3 text-pneutral-900">
                      {toPurchaseUnits(row, row.allocatedQty)}
                    </td>
                    <td className="p-3 text-p3 text-pneutral-900">
                      {toPurchaseUnits(row, row.pendingQty)}
                    </td>
                    <td className="p-3 text-p3 text-pneutral-900">
                      {toPurchaseUnits(row, row.availableQty)}
                    </td>
                    <td className="p-3">
                      <input
                        type="number"
                        min={0}
                        max={max}
                        step={1}
                        inputMode="numeric"
                        aria-label={`Issue quantity for ${row.productName} ${row.batchNo ?? ''}`}
                        value={qtyByRow[key] ?? 0}
                        disabled={!row.batchId}
                        onKeyDown={(e) => {
                          if (['.', 'e', 'E', '+', '-'].includes(e.key)) e.preventDefault()
                        }}
                        onChange={(e) => handleQtyChange(row, e.target.value)}
                        className="w-20 rounded-lg border border-pneutral-200 bg-white p-2 text-p3 text-pneutral-900 outline-none transition-all focus:border-secondary-300 focus:ring-1 focus:ring-secondary-300 disabled:bg-pneutral-50"
                      />
                    </td>
                    <td className="p-3 text-p3 text-pneutral-900">{row.purchaseUnit || '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export default InvoiceProducts
