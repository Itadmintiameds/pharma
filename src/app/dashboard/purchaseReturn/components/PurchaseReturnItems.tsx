import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, Info, Search, X } from 'lucide-react'
import Button from '@/app/components/common/Button'
import Input from '@/app/components/common/Input'
import Dropdown, { type DropdownOption } from '@/app/components/common/Dropdown'
import { getPurchaseById } from '@/services/PurchaseServiceNew'
import type { PurchaseData, PurchaseDetailsData } from '@/types/PurchaseData'
import { formatMonthYear } from '@/utils/formatDate'
import { formatPackQty } from '@/utils/formatPackQty'
import { eligibleForLine, returnedForLine, returnLineKey } from '@/utils/purchaseReturnTotals'
import WizardHeader from './WizardHeader'
import PurchaseReturnView from './PurchaseReturnView'
import type { InvoiceRow } from './AddPurchaseReturn'
import { buildDraftLine, describeUnit, type ReturnDraftLine } from './returnDraft'

interface PurchaseReturnItemsProps {
  /** The invoice picked in step 1 — Figma node 3543:32805 ("Selected Invoice Card"). */
  invoice?: InvoiceRow
  /**
   * Quantities from a saved DRAFT being reopened, keyed the same way as a
   * product card. Each is clamped to what is still returnable before it is
   * shown — stock may have moved since the draft was parked.
   */
  initialEntries?: Record<string, ReturnEntry>
  /** Set when reopening a DRAFT, so step 3 updates it instead of creating. */
  editingReturnId?: number
  /** Back to step 1 (Select Purchase Invoice) of the wizard. */
  onBack?: () => void
  /** Out of the wizard entirely, back to the Purchase Return list. */
  onClose?: () => void
}

const InvoiceField = ({
  label,
  value,
  valueClassName = '',
}: {
  label: string
  value: string
  valueClassName?: string
}) => (
  <div className="flex flex-1 flex-col gap-1">
    <p className="text-p3 font-regular text-pneutral-500">{label}</p>
    <p className={`text-label-l4 font-semibold text-pneutral-900 ${valueClassName}`}>{value}</p>
  </div>
)

interface ProductReturnItem {
  /** product + batch, matching how a return line is keyed. */
  id: string
  name: string
  batch: string
  exp: string
  unit: string
  purchasedQty: number
  freeQty: number
  prevReturnedPurch: number
  prevReturnedFree: number
  /** Stock on hand, converted from smallest units to the purchase unit the
   *  quantities on this card are counted in. */
  availStock: number
  /** Purchased less already returned, before stock is considered. */
  unreturnedPurch: number
  unreturnedFree: number
  /** The most each field may hold on its own: what is left unreturned of that
   *  kind, and never more than the stock on hand. */
  maxReturnPurch: number
  maxReturnFree: number
  /** The cap on the two together — stock is one pool per batch, so the fields
   *  cannot each take the full amount. */
  eligibleReturn: number
  /** The purchase line this card was built from, for pricing the return. */
  detail: PurchaseDetailsData
}

/**
 * Stock is held in smallest units (tablets) while everything on this card is
 * counted in purchase units (blisters), so it is divided by the pack size.
 * Rounded down: half a pack cannot go back to the supplier.
 */
const availableInPurchaseUnits = (detail: PurchaseDetailsData): number => {
  const stock = Number(detail.availableStock) || 0
  const perPack = Number(detail.unitContains) || 0
  return perPack > 0 ? Math.floor(stock / perPack) : stock
}

/**
 * The products shown on this step are the lines of the purchase picked on step
 * 1, netted off against everything already returned on that purchase and
 * capped by what is still in stock — you cannot send back goods you have
 * already sold.
 */
const buildProductItems = (
  invoice: InvoiceRow | undefined,
  purchase: PurchaseData | undefined
): ProductReturnItem[] => {
  if (!invoice || !purchase) return []

  return (purchase.purchaseDetails ?? []).map((detail) => {
    const returned = returnedForLine(invoice.returnedLines, detail)
    const unreturned = eligibleForLine(detail, returned)
    const availStock = availableInPurchaseUnits(detail)

    return {
      id: returnLineKey(detail.productId, detail.batchId),
      name: detail.productName ?? detail.productId,
      batch: detail.batchNumber ?? detail.batchId,
      exp: formatMonthYear(detail.expiryDate),
      unit: describeUnit(detail.purchaseUnit, detail.unitContains, detail.smallestUnit),
      purchasedQty: Number(detail.purchaseQuantity) || 0,
      freeQty: Number(detail.freeQuantity) || 0,
      prevReturnedPurch: returned.paid,
      prevReturnedFree: returned.free,
      availStock,
      unreturnedPurch: unreturned.paid,
      unreturnedFree: unreturned.free,
      // Neither kind can exceed what was received of it — a purchase return of
      // 60 against 50 purchased is not a return, it is an invention.
      maxReturnPurch: Math.min(unreturned.paid, availStock),
      maxReturnFree: Math.min(unreturned.free, availStock),
      // Stock is held per batch, not split into paid and free, so one pool
      // caps the two together.
      eligibleReturn: Math.min(unreturned.paid + unreturned.free, availStock),
      detail,
    }
  })
}

/**
 * Preset reasons for sending stock back to the supplier. The label itself is
 * stored as the line's returnReason, so the view, reports and older free-text
 * reasons all read the same way.
 */
const PRESET_REASONS = [
  'Damaged',
  'Expired',
  'Near Expiry',
  'Wrong Product Received',
  'Excess Quantity',
  'Quality Issue',
  'Product Recalled',
]

// Not "OTHER": the shared Dropdown reserves that value for its own allowOther
// mode and swallows the selection.
const OTHER_REASON = 'OTHER_REASON'

const RETURN_REASON_OPTIONS: DropdownOption[] = [
  ...PRESET_REASONS.map((reason) => ({ label: reason, value: reason })),
  { label: 'Other', value: OTHER_REASON },
]

const emptyEntry = (): ReturnEntry => ({
  selected: false,
  returnPurchaseQty: 0,
  returnFreeQty: 0,
  returnReason: '',
})

export interface ReturnEntry {
  selected: boolean
  returnPurchaseQty: number
  returnFreeQty: number
  returnReason: string
}

type ProductStatus = 'Eligible' | 'Not Selected' | 'No Stock' | 'Fully Returned'

/** No API-driven status field exists, so it's derived from the same numbers
 * the card itself displays. */
const statusOf = (item: ProductReturnItem, selected: boolean): ProductStatus => {
  if (item.eligibleReturn <= 0) {
    // Nothing can go back either because it already has, or because the stock
    // is gone — two different things to tell the viewer.
    const fullyReturned =
      item.prevReturnedPurch >= item.purchasedQty && item.prevReturnedFree >= item.freeQty
    return fullyReturned ? 'Fully Returned' : 'No Stock'
  }
  return selected ? 'Eligible' : 'Not Selected'
}

const STATUS_BADGE_STYLES: Record<ProductStatus, string> = {
  Eligible: 'bg-success-50 border-success-600 text-success-800',
  'Fully Returned': 'bg-success-50 border-success-600 text-success-800',
  // The project's "danger" tokens are this Figma file's yellow scale, and its
  // "warning" tokens are the red scale — matched by hex, not by name (see
  // figma-design-to-code-project memory).
  'Not Selected': 'bg-danger-50 border-danger-600 text-danger-600',
  'No Stock': 'bg-warning-50 border-warning-600 text-warning-600',
}

const StatBlock = ({
  label,
  value,
  highlight = false,
}: {
  label: string
  value: number | string
  highlight?: boolean
}) => (
  <div className="flex flex-1 flex-col gap-1">
    <p className="text-label-l2 font-regular uppercase text-pneutral-500">{label}</p>
    <p className={`text-label-l4 font-semibold ${highlight ? 'text-success-600' : 'text-pneutral-900'}`}>
      {value}
    </p>
  </div>
)

/** Per-field messages for one card; absent keys mean that field is fine. */
interface EntryErrors {
  purchase?: string
  free?: string
}

/**
 * Three separate limits apply, and each needs its own message:
 *   - the paid quantity cannot exceed what was purchased, less earlier returns
 *   - the free quantity cannot exceed what came free, less earlier returns
 *   - the two together cannot exceed the stock still on hand
 * Only a selected card is validated — an unticked one is not being returned.
 */
const validateEntry = (item: ProductReturnItem, entry: ReturnEntry): EntryErrors => {
  if (!entry.selected) return {}

  const errors: EntryErrors = {}
  const paid = entry.returnPurchaseQty
  const free = entry.returnFreeQty

  if (paid < 0) {
    errors.purchase = 'Quantity cannot be negative.'
  } else if (paid > item.maxReturnPurch) {
    errors.purchase =
      item.availStock < item.unreturnedPurch
        ? `Only ${item.availStock} left in stock.`
        : `Cannot exceed ${item.maxReturnPurch} — ${item.purchasedQty} purchased, ${item.prevReturnedPurch} already returned.`
  }

  if (free < 0) {
    errors.free = 'Quantity cannot be negative.'
  } else if (free > item.maxReturnFree) {
    errors.free =
      item.availStock < item.unreturnedFree
        ? `Only ${item.availStock} left in stock.`
        : `Cannot exceed ${item.maxReturnFree} — ${item.freeQty} free, ${item.prevReturnedFree} already returned.`
  }

  // Only worth saying once both fields are individually valid, otherwise it
  // piles a second message on top of the real problem.
  if (!errors.purchase && !errors.free && paid + free > item.eligibleReturn) {
    errors.purchase = `Purchase and free together cannot exceed ${item.eligibleReturn}.`
  }

  return errors
}

const hasErrors = (errors: EntryErrors) => Boolean(errors.purchase || errors.free)

/** Empty string clears the field; anything else is read as a number. */
const toQty = (value: string): number => (value === '' ? 0 : Number(value) || 0)

const ProductCard = ({
  item,
  entry,
  onToggle,
  onChange,
}: {
  item: ProductReturnItem
  entry: ReturnEntry
  onToggle: () => void
  onChange: (patch: Partial<ReturnEntry>) => void
}) => {
  const status = statusOf(item, entry.selected)
  const disabled = status === 'No Stock' || status === 'Fully Returned'
  const errors = validateEntry(item, entry)
  // Set when "Other" is picked, before anything has been typed.
  const [otherPicked, setOtherPicked] = useState(false)
  // Derived as well as stored: a draft's saved reasons arrive after the cards
  // mount, and one that isn't a preset (typed under "Other", or from before the
  // list existed) has to reopen in the text input.
  const isCustomReason =
    otherPicked || (entry.returnReason !== '' && !PRESET_REASONS.includes(entry.returnReason))
  // Only "No Stock" mutes the whole card — "Fully Returned" is still live
  // information, it just has nothing left to return.
  const muted = status === 'No Stock'

  return (
    <div
      className={`flex w-full flex-col gap-sm rounded-lg bg-white p-md shadow-[4px_4px_12px_0px_#d5d5d433,-4px_-4px_12px_0px_#d5d5d433,0px_0px_12px_0px_#c0c1be33] ${
        muted ? 'opacity-50' : ''
      }`}
    >
      <div className="flex w-full flex-col items-start gap-sm sm:flex-row sm:items-center">
        <button
          type="button"
          role="checkbox"
          aria-checked={entry.selected}
          aria-label={`Select ${item.name}`}
          disabled={disabled}
          onClick={onToggle}
          className={`flex size-6 shrink-0 items-center justify-center rounded-xsm border-2 ${
            entry.selected
              ? 'border-primary-900 bg-primary-900'
              : disabled
                ? 'cursor-not-allowed border-pneutral-200 bg-pneutral-100'
                : 'cursor-pointer border-pneutral-300 bg-white'
          }`}
        >
          {entry.selected && <Check size={16} className="text-base-white" />}
        </button>

        <div className="flex flex-1 flex-col gap-1">
          <p className="text-label-l4 font-semibold text-pneutral-900">{item.name}</p>
          <p className="text-p2 font-regular text-pneutral-500">
            Batch {item.batch} · Exp {item.exp} · Unit: {item.unit}
          </p>
        </div>

        <span
          className={`inline-flex shrink-0 items-center justify-center gap-1 rounded-sm border px-sm py-0.5 text-label-l3 font-medium ${STATUS_BADGE_STYLES[status]}`}
        >
          {status}
        </span>
      </div>

      {/* Stock is one pool per batch, so the design's separate AVAIL. STOCK
          (PURCH.) / (FREE) tiles collapse into the single figure the API
          reports. */}
      <div className="grid w-full grid-cols-2 gap-md sm:grid-cols-3">
        <StatBlock label="PURCHASED QTY" value={item.purchasedQty} />
        <StatBlock label="FREE QTY" value={item.freeQty} />
        <StatBlock label="PREV. RETURNED (PURCH.)" value={item.prevReturnedPurch} />
        <StatBlock label="PREV. RETURNED (FREE)" value={item.prevReturnedFree} />
        {/* Whole packs plus loose units, short so it fits the stat column. */}
        <StatBlock
          label="AVAIL. STOCK"
          value={formatPackQty(
            Number(item.detail.availableStock) || 0,
            Number(item.detail.unitContains) || 1,
            item.detail.purchaseUnit,
            item.detail.smallestUnit,
            { short: true }
          )}
        />
        <StatBlock
          label="ELIGIBLE RETURN"
          value={item.eligibleReturn}
          highlight={item.eligibleReturn > 0}
        />
      </div>

      <div className="h-px w-full bg-pneutral-200" />

      {/* The shared Input at its `sm` preset — same 36px field the card used
          before, now with the app's standard label and error treatment. */}
      <div className="flex w-full flex-col gap-md sm:flex-row sm:items-start">
        <Input
          label="Return Purchase Qty"
          type="number"
          min={0}
          max={item.maxReturnPurch}
          sizeVariant="sm"
          // Blank rather than a literal 0, so the field reads as "nothing
          // entered yet" instead of an entered zero.
          value={entry.returnPurchaseQty || ''}
          onChange={(e) => onChange({ returnPurchaseQty: toQty(e.target.value) })}
          disabled={disabled}
          error={errors.purchase}
          labelClassName="text-p3! font-medium!"
          containerClassName="flex-1"
        />
        <Input
          label="Return Free Qty"
          type="number"
          min={0}
          max={item.maxReturnFree}
          sizeVariant="sm"
          value={entry.returnFreeQty || ''}
          onChange={(e) => onChange({ returnFreeQty: toQty(e.target.value) })}
          disabled={disabled}
          error={errors.free}
          labelClassName="text-p3! font-medium!"
          containerClassName="flex-1"
        />
        {/* Picking "Other" turns this same field into a text input; whatever is
            typed is saved as the line's returnReason, like a preset would be.
            The ✕ inside it goes back to the list. */}
        {isCustomReason ? (
          <Input
            label="Return Reason"
            sizeVariant="sm"
            value={entry.returnReason}
            onChange={(e) => onChange({ returnReason: e.target.value })}
            disabled={disabled}
            placeholder="Enter reason"
            maxLength={255}
            autoFocus
            rightIcon={
              <button
                type="button"
                aria-label="Choose a reason from the list instead"
                title="Choose from list"
                disabled={disabled}
                onClick={() => {
                  setOtherPicked(false)
                  onChange({ returnReason: '' })
                }}
                className="flex items-center text-pneutral-500 transition-colors hover:text-pneutral-900"
              >
                <X size={16} />
              </button>
            }
            labelClassName="text-p3! font-medium!"
            containerClassName="flex-1"
          />
        ) : (
          // The combobox is pulled down to the 36px of the `sm` inputs beside it.
          <Dropdown
            label="Return Reason"
            options={RETURN_REASON_OPTIONS}
            value={entry.returnReason}
            onChange={(value) => {
              if (value === OTHER_REASON) {
                setOtherPicked(true)
                onChange({ returnReason: '' })
              } else {
                onChange({ returnReason: String(value ?? '') })
              }
            }}
            disabled={disabled}
            placeholder="Select reason"
            menuStrategy="fixed"
            className="flex-1 [&_[role=combobox]]:h-9 [&_[role=combobox]]:rounded-[4px] [&_[role=combobox]]:text-p3"
            labelClassName="text-p3! font-medium!"
          />
        )}
      </div>
    </div>
  )
}

const PurchaseReturnItems = ({
  invoice,
  initialEntries,
  editingReturnId,
  onBack,
  onClose,
}: PurchaseReturnItemsProps) => {
  const [search, setSearch] = useState('')
  const [entries, setEntries] = useState<Record<string, ReturnEntry>>({})
  const [step, setStep] = useState<1 | 2>(1)
  // /purchase/allPurchase carries no stock, so the picked purchase is re-read
  // on its own to find out what is still on hand per batch.
  // Left undefined until it arrives: the step-1 copy has no stock on it, and
  // showing cards from it would flash every line as "No Stock".
  // Names of the draft lines whose saved quantity no longer fits.
  const [reducedItems, setReducedItems] = useState<string[]>([])
  const [purchase, setPurchase] = useState<PurchaseData>()
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  const purchaseId = invoice?.purchase.purchaseId

  useEffect(() => {
    if (purchaseId === undefined) {
      setIsLoading(false)
      return
    }

    let active = true
    setIsLoading(true)

    getPurchaseById(purchaseId)
      .then((data) => {
        if (!active) return
        setPurchase(data)
        setLoadError('')
      })
      .catch((err) => {
        if (!active) return
        console.error('Failed to fetch the purchase for its stock:', err)
        setLoadError(err?.message || 'Failed to fetch stock for this invoice.')
      })
      .finally(() => {
        if (active) setIsLoading(false)
      })

    return () => {
      active = false
    }
  }, [purchaseId])

  const productItems = useMemo(
    () => buildProductItems(invoice, purchase),
    [invoice, purchase]
  )

  // One entry per line of the selected invoice, rebuilt if the viewer goes
  // back to step 1 and picks a different one. A reopened draft seeds its saved
  // quantities here, clamped to what is still returnable today.
  useEffect(() => {
    const reduced: string[] = []

    setEntries(
      Object.fromEntries(
        productItems.map((item) => {
          const saved = initialEntries?.[item.id]
          if (!saved) return [item.id, emptyEntry()]

          const paid = Math.min(saved.returnPurchaseQty, item.maxReturnPurch, item.eligibleReturn)
          const free = Math.min(
            saved.returnFreeQty,
            item.maxReturnFree,
            Math.max(item.eligibleReturn - paid, 0)
          )
          if (paid !== saved.returnPurchaseQty || free !== saved.returnFreeQty) {
            reduced.push(item.name)
          }

          return [item.id, { ...saved, returnPurchaseQty: paid, returnFreeQty: free }]
        })
      )
    )
    setReducedItems(reduced)
  }, [productItems, initialEntries])

  const filteredItems = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) return productItems
    return productItems.filter((item) =>
      [item.name, item.batch].some((field) => field.toLowerCase().includes(query))
    )
  }, [productItems, search])

  const handleReturnAllEligible = () => {
    setEntries((prev) => {
      const next = { ...prev }
      productItems.forEach((item) => {
        if (item.eligibleReturn <= 0) return
        // Fill the paid side first, then give the free side whatever is left
        // of the shared stock allowance — never more than either kind's own
        // outstanding quantity.
        const paid = Math.min(item.maxReturnPurch, item.eligibleReturn)
        next[item.id] = {
          ...(next[item.id] ?? emptyEntry()),
          selected: true,
          returnPurchaseQty: paid,
          returnFreeQty: Math.min(item.maxReturnFree, item.eligibleReturn - paid),
        }
      })
      return next
    })
  }

  // Only the lines with something actually being returned reach step 3, priced
  // once here so the review screen and the POST body cannot disagree.
  // Anything still failing validation is held back, and blocks the step.
  const isInvalid = productItems.some((item) => {
    const entry = entries[item.id]
    return entry ? hasErrors(validateEntry(item, entry)) : false
  })

  const draftLines: ReturnDraftLine[] = productItems.flatMap((item) => {
    const entry = entries[item.id]
    if (!entry?.selected) return []
    if (entry.returnPurchaseQty <= 0 && entry.returnFreeQty <= 0) return []
    if (hasErrors(validateEntry(item, entry))) return []

    return [buildDraftLine(item.detail, entry)]
  })

  if (step === 2) {
    return (
      <PurchaseReturnView
        invoice={invoice}
        lines={draftLines}
        editingReturnId={editingReturnId}
        onBack={() => setStep(1)}
        onClose={onClose}
      />
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Figma node 3543:32800 ("SPI Header Row"): step 2 of the wizard —
          Select Invoice is now complete, Return Items is active. */}
      <WizardHeader
        title="Select Return Items & Quantities"
        subtitle="Choose the products and batches to return. Enter the return quantities for purchase and free items."
        currentStep={2}
      />

      {reducedItems.length > 0 && (
        <p
          role="alert"
          className="w-full rounded-lg bg-danger-50 p-md text-p3 font-regular text-danger-600"
        >
          Stock or earlier returns have changed since this draft was saved, so
          the quantities on {reducedItems.join(', ')} were reduced to what is
          still returnable. Review them before continuing.
        </p>
      )}

      {invoice && (
        <div className="flex w-full flex-col gap-sm rounded-lg bg-white p-md shadow-[0px_0px_12px_4px_#c0c1be33,-4px_-4px_12px_0px_#d5d5d433,4px_4px_12px_-2px_#d5d5d433]">
          <p className="text-label-l5 font-semibold text-pneutral-900">
            Selected Purchase Invoice
          </p>

          <div className="grid w-full grid-cols-2 gap-md sm:grid-cols-3 lg:flex lg:items-start">
            <InvoiceField label="Supplier" value={invoice.supplier} />
            <InvoiceField label="Invoice No." value={invoice.invoiceNo} />
            <InvoiceField label="GRN No." value={invoice.grnNo} />
            <InvoiceField label="Invoice Date" value={invoice.invoiceDate} />
            <InvoiceField label="Payment Type" value={invoice.paymentType} />
            <InvoiceField
              label="Invoice Amount (₹)"
              value={invoice.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
            />
            <InvoiceField
              label="Outstanding (₹)"
              value={invoice.outstanding.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              valueClassName={invoice.outstanding > 0 ? 'text-warning-600' : 'text-success-600'}
            />
          </div>
        </div>
      )}

      {/* Figma node 3543:32829 ("Products Received Card"). */}
      <div className="flex w-full flex-col gap-md rounded-lg bg-white p-md shadow-[4px_4px_12px_0px_#d5d5d433,-4px_-4px_12px_0px_#d5d5d433,0px_0px_12px_0px_#c0c1be33]">
        <div className="flex w-full flex-col items-start gap-sm sm:flex-row sm:items-center sm:justify-between">
          <p className="text-label-l5 font-semibold text-pneutral-900">
            Products Received in this Invoice
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={handleReturnAllEligible}
            className="h-12! w-full! min-w-27 shrink-0 gap-2 rounded-lg! border-2! border-secondary-700! bg-transparent! px-4 text-label-l4! font-medium! text-secondary-700! sm:w-auto!"
          >
            Return All Eligible Items
          </Button>
        </div>

        <div className="flex w-full flex-col gap-sm sm:flex-row sm:items-center">
          <Input
            placeholder="Search product, batch no. or composition..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            leftIcon={<Search size={20} className="text-pneutral-500" />}
            className="rounded-lg border-[1.5px]! border-sneutral-100!"
            containerClassName="flex-1"
          />
          <div className="flex items-start gap-2 text-pneutral-500 sm:flex-1">
            <Info size={15} className="mt-1 shrink-0" />
            <p className="text-p3 font-regular">
              This will select all items with available returnable stock and set the maximum
              eligible quantities.
            </p>
          </div>
        </div>

        <div className="flex w-full flex-col gap-md">
          {filteredItems.length === 0 ? (
            <p className="py-8 text-center text-label-l4 text-pneutral-500">
              {isLoading
                ? 'Loading products...'
                : loadError ||
                  (productItems.length === 0
                    ? 'This invoice has no products recorded against it.'
                    : 'No products match your search.')}
            </p>
          ) : (
            filteredItems.map((item) => (
              <ProductCard
                key={item.id}
                item={item}
                entry={entries[item.id] ?? emptyEntry()}
                onToggle={() =>
                  setEntries((prev) => {
                    const current = prev[item.id] ?? emptyEntry()
                    return { ...prev, [item.id]: { ...current, selected: !current.selected } }
                  })
                }
                onChange={(patch) =>
                  setEntries((prev) => ({
                    ...prev,
                    [item.id]: { ...(prev[item.id] ?? emptyEntry()), ...patch },
                  }))
                }
              />
            ))
          )}
        </div>
      </div>

      {/* Figma node 3543:33015 ("Return Info Box"). */}
      <div className="flex w-full items-start gap-sm rounded-lg bg-secondary-100 p-md text-secondary-700">
        <Info size={16} className="shrink-0" />
        <div className="flex flex-1 flex-col gap-1">
          <p className="text-p3 font-semibold">You can return purchased and/or free quantities.</p>
          <p className="text-p3 font-regular">Returnable quantity is limited to the lower of:</p>
          <p className="text-p3 font-regular">• Remaining unreturned purchase quantity, and</p>
          <p className="text-p3 font-regular">• Available stock for the batch.</p>
        </div>
      </div>

      {/* Figma node 3543:33022 ("SRI Footer Row"). */}
      <div className="flex w-full items-center justify-between gap-sm">
        <Button
          type="button"
          variant="outline"
          onClick={onBack}
          className="h-12! w-35.25! min-w-27 gap-2 rounded-lg! border-2! border-secondary-700! bg-transparent! px-4 text-label-l4! font-medium! text-secondary-700!"
        >
          <ArrowLeft size={20} className="shrink-0" />
          Back
        </Button>

        <Button
          type="button"
          variant="primary"
          disabled={draftLines.length === 0 || isInvalid}
          onClick={() => setStep(2)}
          className="h-12! w-auto! min-w-27 gap-2 rounded-lg! bg-primary-800! px-4 text-label-l4! font-medium! text-pneutral-50!"
        >
          Next: Return Details
          <ArrowRight size={20} className="shrink-0" />
        </Button>
      </div>
    </div>
  )
}

export default PurchaseReturnItems
