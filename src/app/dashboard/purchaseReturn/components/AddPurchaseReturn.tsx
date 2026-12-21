import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, Info, Search } from 'lucide-react'
import { ColumnDef } from '@tanstack/react-table'
import Button from '@/app/components/common/Button'
import Input from '@/app/components/common/Input'
import Dropdown from '@/app/components/common/Dropdown'
import DataTable from '@/app/components/common/table/DataTable'
import { getAllSupplier } from '@/services/SupplierService'
import { getPurchasePage } from '@/services/PurchaseServiceNew'
import type { SupplierData } from '@/types/SupplierData'
import type { PurchaseData } from '@/types/PurchaseData'
import { formatDate } from '@/utils/formatDate'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import {
  deriveReturnStatus,
  returnedLinesFromApi,
  type ReturnedQuantities,
  type ReturnStatus,
} from '@/utils/purchaseReturnTotals'
import PurchaseReturnItems from './PurchaseReturnItems'
import WizardHeader from './WizardHeader'

interface AddPurchaseReturnProps {
  onClose?: () => void
}

export type PaymentType = 'Cash' | 'Credit'

/** One row of the invoice-picker table — Figma node 3543:32579 ("SPI Table Card"). */
export interface InvoiceRow {
  id: string
  invoiceDate: string
  /** The `yyyy-mm-dd` part of the API value, for the date-range filter. */
  invoiceDateIso: string
  supplier: string
  supplierId: number
  invoiceNo: string
  grnNo: string
  paymentType: PaymentType
  amount: number
  outstanding: number
  /** What the supplier owes back on a posted return — set on the view screen
   *  from the API's supplierCreditAmount; undefined while creating. */
  supplierCredit?: number
  returnStatus: ReturnStatus
  /** "Fully Returned" invoices can't be picked for another return. */
  selectable: boolean
  /** The purchase this row was built from — step 2 reads its purchaseDetails. */
  purchase: PurchaseData
  /** What has already gone back to the supplier on this purchase, keyed by
   *  product+batch, so step 2 can net each line off against it. */
  returnedLines: Map<string, ReturnedQuantities>
}

/** The API writes payment type in caps ("CASH"); the badge wants "Cash". */
const toPaymentType = (value?: string): PaymentType =>
  (value ?? '').toUpperCase() === 'CREDIT' ? 'Credit' : 'Cash'

export const buildInvoiceRow = (
  purchase: PurchaseData,
  returnedLines: Map<string, ReturnedQuantities> | undefined,
  /** Net value of returns already raised against this purchase. */
  returnedAmount = 0
): InvoiceRow => {
  // The net of the purchase lines, not the total printed on the supplier's own
  // invoice — a return is credited against what was actually received.
  const amount = Number(purchase.totalNetAmount) || 0
  const paymentType = toPaymentType(purchase.paymentType)
  // The backend's outstandingAmount: net − supplier payments − confirmed
  // returns. Only for an older response without it, fall back to the local
  // estimate — a cash purchase owes nothing, a credit one its net value less
  // what has been returned (payments unknown), floored at zero.
  const apiOutstanding = purchase.outstandingAmount
  const outstanding =
    apiOutstanding !== undefined && apiOutstanding !== null
      ? Number(apiOutstanding) || 0
      : paymentType === 'Cash'
        ? 0
        : Math.max(amount - returnedAmount, 0)
  const returnStatus = deriveReturnStatus(purchase, returnedLines)

  return {
    id: String(purchase.purchaseId ?? purchase.invoiceNo),
    invoiceDate: formatDate(purchase.invoiceDate),
    invoiceDateIso: (purchase.invoiceDate ?? '').split('T')[0],
    supplier: purchase.supplierName ?? '—',
    supplierId: purchase.supplierId,
    invoiceNo: purchase.invoiceNo,
    grnNo: purchase.grnNo,
    paymentType,
    amount,
    outstanding,
    returnStatus,
    selectable: returnStatus !== 'Fully Returned',
    purchase,
    returnedLines: returnedLines ?? new Map(),
  }
}


const PAYMENT_TYPE_BADGE_STYLES: Record<PaymentType, string> = {
  Cash: 'bg-success-50 border-success-600 text-success-800',
  // The project's "danger" tokens are this Figma file's yellow scale (see
  // figma-design-to-code-project memory) — matched by hex, not by name.
  Credit: 'bg-danger-50 border-danger-600 text-danger-600',
}

const RETURN_STATUS_BADGE_STYLES: Record<'Partially Returned' | 'Fully Returned', string> = {
  'Partially Returned': 'bg-danger-50 border-danger-600 text-danger-600',
  'Fully Returned': 'bg-success-50 border-success-600 text-success-800',
}

const InlineBadge = ({ label, styles }: { label: string; styles: string }) => (
  <span
    className={`inline-flex items-center justify-center gap-1 rounded-sm border px-sm py-0.5 text-label-l3 font-medium ${styles}`}
  >
    {label}
  </span>
)

const buildInvoiceColumns = (
  selectedId: string,
  onSelect: (id: string) => void
): ColumnDef<InvoiceRow, any>[] => [
  {
    id: 'select',
    header: 'SELECT',
    cell: ({ row }) => {
      const invoice = row.original
      const isSelected = invoice.id === selectedId
      return (
        <div className="flex justify-center">
          <button
            type="button"
            role="radio"
            aria-checked={isSelected}
            aria-label={`Select invoice ${invoice.invoiceNo}`}
            disabled={!invoice.selectable}
            onClick={() => invoice.selectable && onSelect(invoice.id)}
            className={`flex size-6 shrink-0 items-center justify-center rounded-full border-2 ${
              isSelected ? 'border-secondary-700' : 'border-pneutral-300'
            } ${!invoice.selectable ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
          >
            {isSelected && <span className="size-3 rounded-full bg-secondary-700" />}
          </button>
        </div>
      )
    },
  },
  { accessorKey: 'invoiceDate', header: 'INVOICE DATE' },
  {
    accessorKey: 'supplier',
    header: 'SUPPLIER',
    cell: ({ row }) => <span className="font-semibold">{row.original.supplier}</span>,
  },
  { accessorKey: 'invoiceNo', header: 'INVOICE NO.' },
  { accessorKey: 'grnNo', header: 'GRN NO.' },
  {
    accessorKey: 'paymentType',
    header: 'PAYMENT TYPE',
    cell: ({ row }) => (
      <InlineBadge
        label={row.original.paymentType}
        styles={PAYMENT_TYPE_BADGE_STYLES[row.original.paymentType]}
      />
    ),
  },
  {
    accessorKey: 'amount',
    header: 'INVOICE AMT (₹)',
    cell: ({ row }) => (
      <span className="font-semibold">
        {row.original.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
      </span>
    ),
  },
  {
    accessorKey: 'outstanding',
    header: 'OUTSTANDING (₹)',
    cell: ({ row }) => (
      <div className="flex flex-col gap-1">
        <span className="font-semibold">
          {row.original.outstanding.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
        </span>
        {row.original.outstanding === 0 && (
          <span className="text-p2 text-success-600">(Paid)</span>
        )}
      </div>
    ),
  },
  {
    accessorKey: 'returnStatus',
    header: 'RETURN STATUS',
    cell: ({ row }) => {
      const { returnStatus, selectable } = row.original
      if (returnStatus === 'Not Returned') {
        return <span className="text-pneutral-500">{returnStatus}</span>
      }
      return (
        <div className="flex flex-col gap-1">
          <InlineBadge label={returnStatus} styles={RETURN_STATUS_BADGE_STYLES[returnStatus]} />
          {!selectable && <span className="text-p2 text-pneutral-500">Cannot select</span>}
        </div>
      )
    },
  },
]

const PAYMENT_TYPE_OPTIONS = [
  { label: 'Cash', value: 'Cash' },
  { label: 'Credit', value: 'Credit' },
]

// Matches the RETURN STATUS column, which is derived from the returns already
// raised against each invoice — not an approval workflow.
const RETURN_STATUS_OPTIONS = [
  { label: 'Not Returned', value: 'Not Returned' },
  { label: 'Partially Returned', value: 'Partially Returned' },
  { label: 'Fully Returned', value: 'Fully Returned' },
]

/** Invoices per page in the picker. */
const INVOICE_PAGE_SIZE = 5

/** One page of the picker as loaded, tagged with the request it answers. */
interface LoadedInvoicePage {
  key: string
  rows: InvoiceRow[]
  total: number
  error: string
}

const AddPurchaseReturn = ({ onClose }: AddPurchaseReturnProps) => {
  const [search, setSearch] = useState('')
  const [supplierId, setSupplierId] = useState<string | number>('')
  const [paymentType, setPaymentType] = useState<string | number>('')
  const [returnStatus, setReturnStatus] = useState<string | number>('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [suppliers, setSuppliers] = useState<SupplierData[]>([])
  const [loaded, setLoaded] = useState<LoadedInvoicePage | null>(null)
  // The row itself, not just its id: the picked invoice must survive a move to
  // another page, which replaces the loaded rows.
  const [selectedInvoice, setSelectedInvoice] = useState<InvoiceRow | undefined>()
  const [step, setStep] = useState<1 | 2>(1)
  const [page, setPage] = useState(1)

  useEffect(() => {
    getAllSupplier()
      .then(setSuppliers)
      .catch((err) => console.error('Failed to fetch suppliers for the filter row:', err))
  }, [])

  // Search goes to the server once typing pauses; a new search starts at page 1.
  const debouncedSearch = useDebouncedValue(search.trim())
  const [appliedSearch, setAppliedSearch] = useState('')
  if (debouncedSearch !== appliedSearch) {
    setAppliedSearch(debouncedSearch)
    setPage(1)
  }

  // Back to page 1 whenever a filter changes: a narrowed list may no longer
  // have the page that was open.
  const withPageReset =
    <T,>(setter: (value: T) => void) =>
    (value: T) => {
      setter(value)
      setPage(1)
    }

  const numericSupplierId = supplierId === '' ? null : Number(supplierId)
  const requestKey = JSON.stringify([
    page,
    appliedSearch,
    numericSupplierId,
    paymentType,
    returnStatus,
    dateFrom,
    dateTo,
  ])
  // Loading until the page for the current page + filters has come back.
  const isLoading = loaded?.key !== requestKey

  // One page at a time, filtered on the server. Each row carries what has
  // already been returned on it per product + batch (returnedLines), which is
  // what the RETURN STATUS column and step 2's "previously returned" figures
  // are built from; the return status filter is applied by the backend with the
  // same rule (PurchaseServiceImpl.returnStatusPredicate).
  useEffect(() => {
    let active = true

    getPurchasePage({
      page: page - 1,
      size: INVOICE_PAGE_SIZE,
      search: appliedSearch,
      supplierId:
        numericSupplierId !== null && Number.isFinite(numericSupplierId)
          ? numericSupplierId
          : null,
      paymentType: paymentType === '' ? undefined : String(paymentType),
      returnStatus: returnStatus === '' ? undefined : String(returnStatus),
      fromDate: dateFrom || undefined,
      toDate: dateTo || undefined,
    })
      .then((result) => {
        if (!active) return
        const purchases = result?.content ?? []
        const total = result?.totalElements ?? 0

        // A refetch can shrink the result past the current page; go to the last one.
        if (purchases.length === 0 && total > 0 && page > 1) {
          setPage(Math.max(1, result?.totalPages ?? 1))
          return
        }

        setLoaded({
          key: requestKey,
          rows: purchases.map((purchase) =>
            buildInvoiceRow(purchase, returnedLinesFromApi(purchase.returnedLines))
          ),
          total,
          error: '',
        })
      })
      .catch((err) => {
        if (!active) return
        console.error('Failed to fetch purchase invoices:', err)
        setLoaded({
          key: requestKey,
          rows: [],
          total: 0,
          error: err?.message || 'Failed to fetch purchase invoices.',
        })
      })

    return () => {
      active = false
    }
  }, [
    requestKey,
    page,
    appliedSearch,
    numericSupplierId,
    paymentType,
    returnStatus,
    dateFrom,
    dateTo,
  ])

  const invoices = loaded?.rows ?? []
  const totalInvoices = loaded?.total ?? 0
  const loadError = loaded?.error ?? ''
  const selectedInvoiceId = selectedInvoice?.id ?? ''
  const selectInvoice = (id: string) =>
    setSelectedInvoice(invoices.find((invoice) => invoice.id === id))

  const supplierOptions = useMemo(
    () =>
      suppliers.map((supplier) => ({
        label: supplier.supplierName,
        value: supplier.supplierId ?? supplier.supplierName,
      })),
    [suppliers]
  )

  if (step === 2) {
    return (
      <PurchaseReturnItems
        invoice={selectedInvoice}
        onBack={() => setStep(1)}
        onClose={onClose}
      />
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <WizardHeader
        title="Select Purchase Invoice"
        subtitle="Select the Purchase Invoice against which products are being returned to the supplier."
        currentStep={1}
      />

      <div className="flex w-full flex-col gap-sm sm:flex-row sm:items-start">
        <Input
          placeholder="Search by Invoice No., GRN No., Supplier Name..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          leftIcon={<Search size={20} className="text-pneutral-500" />}
          className="rounded-lg border-[1.5px]! border-sneutral-100!"
          containerClassName="flex-1"
        />

        <Dropdown
          options={supplierOptions}
          value={supplierId}
          onChange={withPageReset(setSupplierId)}
          placeholder="All Suppliers"
          clearable
          className="w-full sm:w-42.5"
        />

        <Dropdown
          options={PAYMENT_TYPE_OPTIONS}
          value={paymentType}
          onChange={withPageReset(setPaymentType)}
          placeholder="All Payment Types"
          clearable
          className="w-full sm:w-50"
        />

        <Dropdown
          options={RETURN_STATUS_OPTIONS}
          value={returnStatus}
          onChange={withPageReset(setReturnStatus)}
          placeholder="All Return Statuses"
          clearable
          className="w-full sm:w-47.5"
        />
      </div>

      {/* Figma node 3543:32577 ("Input Field"): no left icon, a 22px text
          inset in place of an icon slot. */}
      <div className="flex min-h-12 w-92.5 items-center rounded-lg border border-pneutral-300 bg-base-white p-sm">
        <div className="flex flex-1 items-center gap-sm pl-5.5">
          <input
            type="date"
            value={dateFrom}
            max={dateTo || undefined}
            onChange={(e) => withPageReset(setDateFrom)(e.target.value)}
            aria-label="Invoice date from"
            className="w-full min-w-0 flex-1 bg-transparent text-label-l4 font-regular text-pneutral-900 outline-none"
          />
          <span className="shrink-0 text-label-l4 text-pneutral-500">–</span>
          <input
            type="date"
            value={dateTo}
            min={dateFrom || undefined}
            onChange={(e) => withPageReset(setDateTo)(e.target.value)}
            aria-label="Invoice date to"
            className="w-full min-w-0 flex-1 bg-transparent text-label-l4 font-regular text-pneutral-900 outline-none"
          />
        </div>
      </div>

      <div className="flex w-full flex-col gap-md rounded-lg border border-pneutral-200 bg-white p-md shadow-[0px_0px_12px_4px_#c0c1be33,-4px_-4px_12px_0px_#d5d5d433,4px_4px_12px_-2px_#d5d5d433]">
        <DataTable
          columns={buildInvoiceColumns(selectedInvoiceId, selectInvoice)}
          data={invoices}
          pagination={{
            page,
            pageSize: INVOICE_PAGE_SIZE,
            totalItems: totalInvoices,
            onPageChange: setPage,
          }}
          emptyState={
            <div className="flex h-40 items-center justify-center text-label-l4 text-pneutral-500">
              {isLoading
                ? 'Loading purchase invoices...'
                : loadError || 'No purchase invoices found.'}
            </div>
          }
        />
      </div>

      <div className="flex w-full items-start gap-sm rounded-lg bg-secondary-100 p-md text-secondary-700">
        <Info size={24} className="shrink-0" />
        <div className="flex flex-1 flex-col gap-1">
          <p className="text-label-l5 font-semibold">Important:</p>
          <p className="text-p3 font-regular">
            • You can select a purchase invoice to return products received
            against it.
          </p>
          <p className="text-p3 font-regular">
            • For cash/fully paid invoices, the return amount will be
            recorded as supplier credit / refund receivable.
          </p>
          <p className="text-p3 font-regular">
            • For credit invoices, the return amount will be adjusted
            against the supplier payable. If the return amount exceeds the
            outstanding, the excess will be recorded as supplier credit.
          </p>
        </div>
      </div>

      <div className="flex w-full items-center justify-between gap-sm">
        <Button
          type="button"
          variant="outline"
          onClick={onClose}
          className="h-12! w-35.25! min-w-27 gap-2 rounded-lg! border-2! border-secondary-700! bg-transparent! px-4 text-label-l4! font-medium! text-secondary-700!"
        >
          <ArrowLeft size={20} className="shrink-0" />
          Back
        </Button>

        <Button
          type="button"
          variant="primary"
          disabled={!selectedInvoice}
          onClick={() => setStep(2)}
          className="h-12! w-auto! min-w-27 gap-2 rounded-lg! bg-primary-800! px-4 text-label-l4! font-medium! text-pneutral-50!"
        >
          Next: Select Return Items
          <ArrowRight size={20} className="shrink-0" />
        </Button>
      </div>
    </div>
  )
}

export default AddPurchaseReturn
