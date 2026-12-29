'use client'

import { useEffect, useId, useMemo, useState } from 'react'
import Image from 'next/image'
import clsx from 'clsx'
import { X } from 'lucide-react'
import Button from '@/app/components/common/Button'
import Dropdown, { type DropdownOption } from '@/app/components/common/Dropdown'
import Input from '@/app/components/common/Input'
import { ProductMasterService } from '@/services/ProductMasterService'
import { ProductService } from '@/services/ProductService'
import { getProductStockSummary } from '@/services/InventoryService'
import { PRODUCT_CATEGORY_IDS as CAT } from '@/utils/productOnboardPayload'

/* ------------------------------------------------------------------ */
/* Types                                                              */
/* ------------------------------------------------------------------ */

interface ProductCategory {
  productCategoryId: number
  productCategoryName: string
  isActive?: boolean
}

interface ProductPackaging {
  packagingId: string
  purchaseUnit?: string
  purchaseUnitContains?: number
  purchaseSmallestUnitName?: string
}

/** One product from GET /product (only the fields used here). */
export interface ProductListItem {
  productId: string
  productCategoryId: number
  productName: string
  brandName?: string
  productAttributeDrugs?: {
    productMolecules?: { moleculeId: number; moleculeStrength?: string }[]
  }[]
  productAttributeSupplements?: {
    strengthComposition?: string
    dosageFormId?: number
    flavourId?: number
    netQuantity?: number
    netQuantityUnitId?: number
    manufacturerName?: string
  }[]
  productAttributeConsumableMedicals?: {
    deviceCategoryId?: number
    deviceSubCategoryId?: number
    dimensionSize?: string
    sterileOrNonSterile?: string
    disposalOrNonDisposal?: string
    manufacturerName?: string
  }[]
  productAttributeNonConsumableMedicals?: {
    deviceCategoryId?: number
    deviceSubCategoryId?: number
    modelName?: string
    dimensionSize?: string
    manufacturerName?: string
  }[]
  productAttributeCosmetics?: { variantName?: string; manufacturerName?: string }[]
  productAttributeFoodInfants?: { variantName?: string; manufacturerName?: string }[]
  packagingDetails?: ProductPackaging[]
}

interface ProductOption extends ProductListItem {
  /** "Dolo 650 Tablet – Micro Labs" */
  label: string
}

/** A product line added to the stock indent (Figma: Add Product). */
export interface StockIndentProductLine {
  productId: string
  productName: string
  brandName?: string
  productCategoryId: number
  /** As shown in the Requested Products table, e.g. "Medical Devices & Equipment". */
  productCategoryName: string
  packagingId?: string
  /** "Strip of 15 tablets" */
  packagingLabel: string
  /** "Dolo · Paracetamol 650 mg · Tablet · Micro Labs Ltd" */
  productDetails: string
  /** Package unit the quantity is requested in, e.g. "Strip" */
  unit: string
  /** Stock on hand, in the smallest unit (`availableUnit`), e.g. 690 */
  availableQuantity: number
  /** Smallest unit the stock is counted in, e.g. "Tablet" */
  availableUnit: string
  /** In package units (`unit`), e.g. 10 strips */
  requiredQuantity: number
}

/* ------------------------------------------------------------------ */
/* Categories                                                         */
/* ------------------------------------------------------------------ */

/**
 * The backend keeps consumable (5) and non-consumable (6) devices as two
 * categories; the design shows one "Medical Devices & Equipment" category
 * with a Device Type under it (Figma 5294:42610).
 */
const DEVICE_GROUP = 'MEDICAL_DEVICES'
const DEVICE_GROUP_LABEL = 'Medical Devices & Equipment'
const DEVICE_TYPE_LABELS: Record<number, string> = {
  [CAT.CONSUMABLE]: 'Consumable Medical Devices',
  [CAT.NON_CONSUMABLE]: 'Non-Consumable Medical Devices',
}
const isDeviceCategory = (id: number) => id === CAT.CONSUMABLE || id === CAT.NON_CONSUMABLE

/* ------------------------------------------------------------------ */
/* Shared styling                                                     */
/* ------------------------------------------------------------------ */

// Figma field: 8px radius, label sits on the box (no gap), label inset 4px,
// required star 4px from the label.
const fieldLabelClass = 'mb-0! px-xxsm [&>span]:ml-1!'
const dropdownClass = '[&>div:first-child]:mb-0! [&_[role=combobox]]:rounded-lg!'

const modalClass =
  'relative flex max-h-full w-full flex-col gap-md overflow-y-auto rounded-2xl bg-white p-md shadow-[4px_4px_12px_-2px_#d5d5d433,-4px_-4px_12px_0px_#d5d5d433,0px_0px_12px_4px_#c0c1be33] sm:p-xlg'

export const actionsClass = 'flex w-full flex-col-reverse gap-sm sm:flex-row sm:justify-end'

export const whiteButtonClass =
  'flex h-12 w-full min-w-27 items-center justify-center rounded-lg bg-white px-md text-label-l4 font-medium text-pneutral-900 drop-shadow-[-1px_1px_2px_#00000040] transition-colors hover:bg-pneutral-50 sm:w-35.25'

export const primaryButtonClass =
  'w-full min-w-27 bg-primary-800! px-md font-medium! text-pneutral-50! drop-shadow-[-1px_1px_2px_#00000040] disabled:bg-primary-200! disabled:text-sneutral-300! disabled:opacity-100! sm:w-auto'

/* ------------------------------------------------------------------ */
/* Helpers                                                            */
/* ------------------------------------------------------------------ */

const productLabel = (p: ProductListItem): string =>
  p.brandName && p.brandName !== p.productName ? `${p.productName} – ${p.brandName}` : p.productName

/** "Tablet" → "Tablets" when there's more than one. */
const pluralize = (count: number, unit: string) =>
  count === 1 || /s$/i.test(unit) ? unit : `${unit}s`

/** 690 + "Tablet" → "690 Tablets"; just the number when the unit is unknown. */
export const formatQuantity = (count: number, unit?: string) =>
  unit && unit !== '—' ? `${count} ${pluralize(count, unit)}` : String(count)

/** The package a quantity is requested in ("Strip"), else the smallest unit. */
export const packageUnit = (pkg?: ProductPackaging): string =>
  pkg?.purchaseUnit || pkg?.purchaseSmallestUnitName || '—'

/** "Strip" + 15 + "Tablet" → "Strip of 15 tablets" */
export const packagingLabel = (pkg?: ProductPackaging): string => {
  if (!pkg?.purchaseUnit) return '—'
  const count = pkg.purchaseUnitContains ?? 0
  const unit = (pkg.purchaseSmallestUnitName ?? '').toLowerCase()
  if (!count || !unit) return pkg.purchaseUnit
  return `${pkg.purchaseUnit} of ${count} ${pluralize(count, unit)}`
}

/** "NON_STERILE" → "Non Sterile" for values the maps below don't know. */
const titleCase = (value?: string) =>
  (value ?? '')
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())

const STERILITY_LABELS: Record<string, string> = { STERILE: 'Sterile', NON_STERILE: 'Non-Sterile' }
const USAGE_TYPE_LABELS: Record<string, string> = { DISPOSAL: 'Single use', NON_DISPOSAL: 'Reusable' }

/** Names looked up from the master lists for the product's ids. */
interface MasterNames {
  molecules: Record<string, string>
  dosageForm?: string
  flavour?: string
  netQuantityUnit?: string
  deviceCategory?: string
  deviceSubCategory?: string
}

interface DetailField {
  label: string
  value: string
}

/**
 * The Product Details fields for the product's category (Figma 5294:42818
 * Drugs, 5294:47528 Supplements, 5294:42941 Consumable and 5294:47906
 * Non-Consumable devices), and the one-line summary the Requested Products
 * table shows ("Dolo · Paracetamol 650 mg · Tablet · Micro Labs Ltd").
 */
export const buildDetails = (
  product: ProductListItem,
  names: MasterNames,
  fallback: { dosageForm?: string; manufacturer?: string }
): { fields: DetailField[]; summary: string } => {
  const base: DetailField[] = [
    { label: 'Product Name', value: product.productName },
    { label: 'Brand Name', value: product.brandName ?? '' },
  ]
  let fields: DetailField[]
  let summary: (string | undefined)[]

  switch (product.productCategoryId) {
    case CAT.DRUG: {
      const molecules = product.productAttributeDrugs?.[0]?.productMolecules ?? []
      const moleculeNames = molecules.map((m) => names.molecules[String(m.moleculeId)]).filter(Boolean)
      const strengths = molecules.map((m) => m.moleculeStrength).filter(Boolean)
      // "Paracetamol 650 mg" — each molecule with its own strength
      const withStrength = molecules
        .map((m) => [names.molecules[String(m.moleculeId)], m.moleculeStrength].filter(Boolean).join(' '))
        .filter(Boolean)
        .join(' + ')
      const manufacturer = fallback.manufacturer
      fields = [
        ...base,
        { label: 'Molecule', value: moleculeNames.join(' + ') },
        { label: 'Molecule Strength', value: strengths.join(' + ') },
        { label: 'Dosage Form', value: fallback.dosageForm ?? '' },
        { label: 'Manufacturer Name', value: manufacturer ?? '' },
      ]
      summary = [product.brandName, withStrength, fallback.dosageForm, manufacturer]
      break
    }
    case CAT.SUPPLEMENT: {
      const a = product.productAttributeSupplements?.[0]
      const manufacturer = a?.manufacturerName || fallback.manufacturer
      const dosageForm = names.dosageForm || fallback.dosageForm
      const netQuantity =
        a?.netQuantity != null ? [a.netQuantity, names.netQuantityUnit].filter(Boolean).join(' ') : ''
      fields = [
        ...base,
        { label: 'Strength / Composition', value: a?.strengthComposition ?? '' },
        { label: 'Dosage Form', value: dosageForm ?? '' },
        { label: 'Flavor', value: names.flavour ?? '' },
        { label: 'Net Quantity and Unit', value: netQuantity },
        { label: 'Manufacturer Name', value: manufacturer ?? '' },
      ]
      summary = [product.brandName, a?.strengthComposition, dosageForm, names.flavour, manufacturer]
      break
    }
    case CAT.CONSUMABLE: {
      const a = product.productAttributeConsumableMedicals?.[0]
      const sterility = STERILITY_LABELS[a?.sterileOrNonSterile ?? ''] ?? titleCase(a?.sterileOrNonSterile)
      const usage = USAGE_TYPE_LABELS[a?.disposalOrNonDisposal ?? ''] ?? titleCase(a?.disposalOrNonDisposal)
      fields = [
        ...base,
        { label: 'Device Category', value: names.deviceCategory ?? '' },
        { label: 'Device Sub-Category', value: names.deviceSubCategory ?? '' },
        { label: 'Size / Dimension / Gauge', value: a?.dimensionSize ?? '' },
        { label: 'Sterility Classification', value: sterility },
        { label: 'Usage Type', value: usage },
        { label: 'Manufacturer Name', value: a?.manufacturerName || fallback.manufacturer || '' },
      ]
      summary = [product.brandName, names.deviceSubCategory, a?.dimensionSize, sterility, usage]
      break
    }
    case CAT.NON_CONSUMABLE: {
      const a = product.productAttributeNonConsumableMedicals?.[0]
      const manufacturer = a?.manufacturerName || fallback.manufacturer
      fields = [
        ...base,
        { label: 'Device Category', value: names.deviceCategory ?? '' },
        { label: 'Device Sub-Category', value: names.deviceSubCategory ?? '' },
        { label: 'Model Name', value: a?.modelName ?? '' },
        { label: 'Technical Dimensions / Capacity / Configuration', value: a?.dimensionSize ?? '' },
        { label: 'Manufacturer Name', value: manufacturer ?? '' },
      ]
      summary = [product.brandName, names.deviceSubCategory, a?.modelName, a?.dimensionSize, manufacturer]
      break
    }
    default: {
      // Food & Infant, Cosmetics — no design yet: the fields they share.
      const a = product.productAttributeCosmetics?.[0] ?? product.productAttributeFoodInfants?.[0]
      const manufacturer = a?.manufacturerName || fallback.manufacturer
      fields = [
        ...base,
        ...(a?.variantName ? [{ label: 'Variant Name', value: a.variantName }] : []),
        { label: 'Manufacturer Name', value: manufacturer ?? '' },
      ]
      summary = [product.brandName, a?.variantName, manufacturer]
    }
  }

  return { fields, summary: summary.filter(Boolean).join(' · ') }
}

/**
 * Shares master-list requests between several loadMasterNames calls, so a list
 * of products fetches e.g. the molecules once rather than once per product.
 */
export type MasterRequestCache = Map<string, Promise<{ data?: unknown }>>

/** Looks up the master-list names the product's category shows. */
export const loadMasterNames = async (
  product: ProductListItem,
  cache?: MasterRequestCache
): Promise<MasterNames> => {
  const found: MasterNames = { molecules: {} }
  const tasks: Promise<unknown>[] = []
  const c = product.productCategoryId
  const once = (key: string, request: () => Promise<{ data?: unknown }>) => {
    if (!cache) return request()
    let pending = cache.get(key)
    if (!pending) {
      pending = request()
      cache.set(key, pending)
    }
    return pending
  }
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const M = {
    getMolecules: () => once('molecules', ProductMasterService.getMolecules) as Promise<any>,
    getDosageForms: () => once('dosageForms', ProductMasterService.getDosageForms) as Promise<any>,
    getFlavours: () => once('flavours', ProductMasterService.getFlavours) as Promise<any>,
    getSupplementNetQuantityUnits: () =>
      once('netQuantityUnits', ProductMasterService.getSupplementNetQuantityUnits) as Promise<any>,
    getDeviceCategories: (id: string | number) =>
      once(`deviceCategories:${id}`, () => ProductMasterService.getDeviceCategories(id)) as Promise<any>,
    getDeviceSubCategories: (id: string | number) =>
      once(`deviceSubCategories:${id}`, () => ProductMasterService.getDeviceSubCategories(id)) as Promise<any>,
  }
  /* eslint-enable @typescript-eslint/no-explicit-any */

  if (c === CAT.DRUG) {
    tasks.push(
      M.getMolecules().then((res) => {
        for (const m of (res.data ?? []) as { moleculeId: number; moleculeName: string }[]) {
          found.molecules[String(m.moleculeId)] = m.moleculeName
        }
      })
    )
  }

  if (c === CAT.SUPPLEMENT) {
    const a = product.productAttributeSupplements?.[0]
    if (a?.dosageFormId != null)
      tasks.push(
        M.getDosageForms().then((res) => {
          found.dosageForm = ((res.data ?? []) as { dosageId: number; dosageName: string }[]).find(
            (d) => d.dosageId === a.dosageFormId
          )?.dosageName
        })
      )
    if (a?.flavourId != null)
      tasks.push(
        M.getFlavours().then((res) => {
          found.flavour = ((res.data ?? []) as { flavourId: number; flavourName: string }[]).find(
            (f) => f.flavourId === a.flavourId
          )?.flavourName
        })
      )
    if (a?.netQuantityUnitId != null)
      tasks.push(
        M.getSupplementNetQuantityUnits().then((res) => {
          found.netQuantityUnit = (
            (res.data ?? []) as { netQuantityUnitId: number; netQuantityUnitName: string }[]
          ).find((u) => u.netQuantityUnitId === a.netQuantityUnitId)?.netQuantityUnitName
        })
      )
  }

  if (isDeviceCategory(c)) {
    const a =
      c === CAT.CONSUMABLE
        ? product.productAttributeConsumableMedicals?.[0]
        : product.productAttributeNonConsumableMedicals?.[0]
    if (a?.deviceCategoryId != null) {
      tasks.push(
        M.getDeviceCategories(c).then((res) => {
          found.deviceCategory = (
            (res.data ?? []) as { deviceCategoryId: number; deviceCategoryName: string }[]
          ).find((d) => d.deviceCategoryId === a.deviceCategoryId)?.deviceCategoryName
        })
      )
      if (a.deviceSubCategoryId != null)
        tasks.push(
          M.getDeviceSubCategories(a.deviceCategoryId).then((res) => {
            found.deviceSubCategory = (
              (res.data ?? []) as { deviceSubCategoryId: number; deviceSubCategoryName: string }[]
            ).find((d) => d.deviceSubCategoryId === a.deviceSubCategoryId)?.deviceSubCategoryName
          })
        )
    }
  }

  // A failed lookup leaves just that field empty.
  await Promise.allSettled(tasks)
  return found
}

const useMasterNames = (product: ProductListItem): MasterNames | null => {
  const [names, setNames] = useState<MasterNames | null>(null)

  useEffect(() => {
    let active = true
    loadMasterNames(product).then((found) => {
      if (active) setNames(found)
    })
    return () => {
      active = false
    }
  }, [product])

  return names
}

/* ------------------------------------------------------------------ */
/* Modal shell: scrim + card                                          */
/* ------------------------------------------------------------------ */

interface ModalShellProps {
  title: string
  subtitle?: string
  /** Figma: 620px Select, 760px Details, 460px Cancel confirmation. */
  widthClass: string
  onClose: () => void
  children: React.ReactNode
}

/** Scrim + white card + title row with ✕ — shared by the Stock Indent popups. */
export const ModalShell = ({ title, subtitle, widthClass, onClose, children }: ModalShellProps) => {
  const titleId = useId()
  return (
  <div
    className="fixed inset-0 z-60 flex items-center justify-center p-md"
    role="dialog"
    aria-modal="true"
    aria-labelledby={titleId}
  >
    {/* Scrim (Figma 5294:42594) */}
    <button
      type="button"
      aria-label="Close"
      tabIndex={-1}
      onClick={onClose}
      className="absolute inset-0 block cursor-pointer bg-pneutral-900 opacity-45"
    />

    <div className={clsx(modalClass, widthClass)}>
      {/* Modal Header */}
      <div className="flex w-full items-start gap-md">
        <div className="flex min-w-0 flex-1 flex-col gap-xxsm">
          <h2 id={titleId} className="text-h6 font-semibold text-pneutral-900">
            {title}
          </h2>
          {subtitle && <p className="font-body text-p3 font-normal text-pneutral-700">{subtitle}</p>}
        </div>
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="shrink-0 cursor-pointer text-pneutral-900 transition-colors hover:text-pneutral-600"
        >
          <X size={24} strokeWidth={1.5} />
        </button>
      </div>

      {children}
    </div>
  </div>
  )
}

/* ------------------------------------------------------------------ */
/* Step 2 — Details and Quantity                                      */
/* ------------------------------------------------------------------ */

interface ProductDetailsStepProps {
  product: ProductOption
  /** Category as the table shows it, e.g. "Medical Devices & Equipment". */
  categoryName: string
  /** Header line, e.g. "Medical Devices & Equipment · Consumable Medical Devices". */
  subtitle: string
  /** Set when editing a line already in the indent. */
  initial?: StockIndentProductLine
  onClose: () => void
  onBack: () => void
  onAdd: (line: StockIndentProductLine) => void
}

const ProductDetailsStep = ({
  product,
  categoryName,
  subtitle,
  initial,
  onClose,
  onBack,
  onAdd,
}: ProductDetailsStepProps) => {
  const packages = useMemo(() => product.packagingDetails ?? [], [product])
  const names = useMasterNames(product)

  const [stock, setStock] = useState<{ manufacturerName?: string; totalStock: number }>()
  const [stockLoading, setStockLoading] = useState(true)

  const [packagingId, setPackagingId] = useState(
    initial?.packagingId ?? packages[0]?.packagingId ?? ''
  )
  const [requiredQuantity, setRequiredQuantity] = useState(
    initial ? String(initial.requiredQuantity) : ''
  )

  // This pharmacy's stock of the product + its manufacturer
  useEffect(() => {
    let active = true
    getProductStockSummary()
      .then((rows) => {
        const row = rows.find((r) => r.productId === product.productId)
        if (active)
          setStock({ manufacturerName: row?.manufacturerName ?? undefined, totalStock: row?.totalStock ?? 0 })
      })
      .catch((err) => console.error('Unable to fetch product stock', err))
      .finally(() => active && setStockLoading(false))
    return () => {
      active = false
    }
  }, [product.productId])

  const selectedPackage = packages.find((p) => p.packagingId === packagingId) ?? packages[0]
  // Stock is counted in the smallest unit (tablets); the request is made in packages (strips).
  const unit = packageUnit(selectedPackage)
  const availableUnit = selectedPackage?.purchaseSmallestUnitName || '—'
  const loading = !names || stockLoading

  const { fields, summary } = buildDetails(product, names ?? { molecules: {} }, {
    dosageForm: selectedPackage?.purchaseSmallestUnitName,
    manufacturer: stock?.manufacturerName,
  })

  const quantity = Number(requiredQuantity)
  const canAdd = Number.isInteger(quantity) && quantity > 0 && !loading

  const handleAdd = () => {
    if (!canAdd) return
    onAdd({
      productId: product.productId,
      productName: product.productName,
      brandName: product.brandName,
      productCategoryId: product.productCategoryId,
      productCategoryName: categoryName,
      packagingId: selectedPackage?.packagingId,
      packagingLabel: packagingLabel(selectedPackage),
      productDetails: summary,
      unit,
      availableQuantity: stock?.totalStock ?? 0,
      availableUnit,
      requiredQuantity: quantity,
    })
  }

  return (
    <ModalShell title="Add Product" subtitle={subtitle} widthClass="max-w-190" onClose={onClose}>
      {/* Product Details — two per row; an odd last field takes the full row */}
      <section className="flex w-full flex-col gap-sm rounded-2xl bg-secondary-50 p-md">
        <h3 className="text-p3 font-semibold text-pneutral-900">Product Details</h3>
        <div className="grid w-full grid-cols-1 gap-x-md gap-y-sm sm:grid-cols-2">
          {fields.map((f, i) => {
            const value = f.value || (loading ? 'Loading...' : '—')
            return (
              <Input
                key={f.label}
                label={f.label}
                value={value}
                readOnly
                title={value}
                className="rounded-lg!"
                labelClassName={`${fieldLabelClass} truncate`}
                containerClassName={
                  fields.length % 2 === 1 && i === fields.length - 1 ? 'sm:col-span-2' : undefined
                }
              />
            )
          })}
        </div>
      </section>

      {/* Quantity Row */}
      <div className="grid w-full grid-cols-1 gap-md min-[480px]:grid-cols-2 md:grid-cols-4">
        {packages.length > 1 ? (
          <Dropdown
            label="Packaging Details"
            options={packages.map((p) => ({ label: packagingLabel(p), value: p.packagingId }))}
            value={packagingId}
            onChange={(v) => setPackagingId(String(v ?? ''))}
            className={dropdownClass}
            labelClassName={fieldLabelClass}
            menuStrategy="fixed"
          />
        ) : (
          <Input
            label="Packaging Details"
            value={packagingLabel(selectedPackage)}
            readOnly
            title={packagingLabel(selectedPackage)}
            className="rounded-lg!"
            labelClassName={fieldLabelClass}
          />
        )}
        <Input
          label="Available Quantity"
          value={stockLoading ? 'Loading...' : formatQuantity(stock?.totalStock ?? 0, availableUnit)}
          readOnly
          className="rounded-lg!"
          labelClassName={fieldLabelClass}
        />
        <Input
          label="Required Quantity"
          type="number"
          inputMode="numeric"
          min={1}
          step={1}
          value={requiredQuantity}
          onChange={(e) => setRequiredQuantity(e.target.value.replace(/[^\d]/g, ''))}
          onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
          placeholder="Enter quantity"
          autoFocus
          className="rounded-lg!"
          labelClassName={fieldLabelClass}
        />
        <Input label="Unit" value={unit} readOnly className="rounded-lg!" labelClassName={fieldLabelClass} />
      </div>

      {/* Modal Actions */}
      <div className={actionsClass}>
        <button type="button" onClick={onClose} className={whiteButtonClass}>
          Cancel
        </button>
        <button type="button" onClick={onBack} className={whiteButtonClass}>
          Back
        </button>
        <Button type="button" disabled={!canAdd} onClick={handleAdd} className={primaryButtonClass}>
          {initial ? 'Update Product' : 'Add Product'}
        </Button>
      </div>
    </ModalShell>
  )
}

/* ------------------------------------------------------------------ */
/* Add Product modal                                                  */
/* ------------------------------------------------------------------ */

interface AddProductsProps {
  /** Close the modal (Figma: ✕, Cancel, click on the scrim). */
  onClose: () => void
  /** Figma: Add Product on the details step — the line goes into Requested Products. */
  onAdd: (line: StockIndentProductLine) => void
  /** Edit an existing line: opens straight on the details step, prefilled. */
  initial?: StockIndentProductLine
}

/**
 * Add Product modal, two steps:
 *  1. Select Category and Product — Figma 5294:42498 (scrim 5294:42594, modal
 *     5294:42595); Medical Devices with Device Type and no match: 5294:42610
 *  2. Details and Quantity — Drugs 5294:42721, Consumable devices 5294:42844,
 *     Supplements 5294:47431, Non-Consumable devices 5294:47809
 */
const AddProducts = ({ onClose, onAdd, initial }: AddProductsProps) => {
  const [step, setStep] = useState<'select' | 'details'>(initial ? 'details' : 'select')

  const [categories, setCategories] = useState<ProductCategory[]>([])
  const [categoriesLoading, setCategoriesLoading] = useState(true)
  const [products, setProducts] = useState<ProductOption[]>([])
  const [productsLoading, setProductsLoading] = useState(true)

  const initialIsDevice = !!initial && isDeviceCategory(initial.productCategoryId)
  // Category dropdown value: a category id, or DEVICE_GROUP for both device categories.
  const [categoryId, setCategoryId] = useState(
    initial ? (initialIsDevice ? DEVICE_GROUP : String(initial.productCategoryId)) : ''
  )
  const [deviceTypeId, setDeviceTypeId] = useState(
    initialIsDevice ? String(initial!.productCategoryId) : ''
  )
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<ProductOption | null>(null)
  // When editing, the line's product once the product list has loaded.
  const editProduct = useMemo(
    () => (initial ? products.find((p) => p.productId === initial.productId) ?? null : null),
    [initial, products]
  )
  const selected = picked ?? (step === 'details' ? editProduct : null)

  // Product categories
  useEffect(() => {
    let active = true
    ProductMasterService.getProductCategories()
      .then((res) => {
        if (active) setCategories(((res.data ?? []) as ProductCategory[]).filter((c) => c.isActive !== false))
      })
      .catch((err) => console.error('Unable to fetch product categories', err))
      .finally(() => active && setCategoriesLoading(false))
    return () => {
      active = false
    }
  }, [])

  // Products
  useEffect(() => {
    let active = true
    ProductService.getAllProducts()
      .then((data: ProductListItem[]) => {
        if (!active) return
        setProducts(
          (data ?? [])
            .filter((p) => p.productId && p.productName)
            .map((p) => ({ ...p, label: productLabel(p) }))
        )
      })
      .catch((err) => console.error('Unable to fetch products', err))
      .finally(() => active && setProductsLoading(false))
    return () => {
      active = false
    }
  }, [])

  // Esc closes, and the page behind does not scroll while the modal is open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
    }
  }, [onClose])

  // Both device categories collapse into one "Medical Devices & Equipment" option.
  const { categoryOptions, deviceTypeOptions } = useMemo(() => {
    const options: DropdownOption[] = []
    const deviceTypes: DropdownOption[] = []
    for (const c of categories) {
      if (isDeviceCategory(c.productCategoryId)) {
        if (!deviceTypes.length) options.push({ label: DEVICE_GROUP_LABEL, value: DEVICE_GROUP })
        deviceTypes.push({
          label: DEVICE_TYPE_LABELS[c.productCategoryId] ?? c.productCategoryName,
          value: String(c.productCategoryId),
        })
      } else {
        options.push({ label: c.productCategoryName, value: String(c.productCategoryId) })
      }
    }
    return { categoryOptions: options, deviceTypeOptions: deviceTypes }
  }, [categories])

  const isDeviceGroup = categoryId === DEVICE_GROUP
  /** The backend category products are filtered by. */
  const effectiveCategoryId = isDeviceGroup ? deviceTypeId : categoryId

  const categoryName = isDeviceGroup
    ? DEVICE_GROUP_LABEL
    : (categoryOptions.find((c) => c.value === categoryId)?.label ?? initial?.productCategoryName ?? '')
  const deviceTypeName = DEVICE_TYPE_LABELS[Number(deviceTypeId)]
  const detailsSubtitle =
    isDeviceGroup && deviceTypeName ? `${DEVICE_GROUP_LABEL} · ${deviceTypeName}` : categoryName

  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!effectiveCategoryId || !q || selected) return []
    return products.filter(
      (p) => String(p.productCategoryId) === effectiveCategoryId && p.label.toLowerCase().includes(q)
    )
  }, [products, effectiveCategoryId, query, selected])

  const showResults = !!effectiveCategoryId && !!query.trim() && !selected

  const resetProduct = () => {
    setQuery('')
    setPicked(null)
  }

  const changeCategory = (value: string) => {
    setCategoryId(value)
    setDeviceTypeId('')
    resetProduct()
  }

  const changeDeviceType = (value: string) => {
    setDeviceTypeId(value)
    resetProduct()
  }

  const pickProduct = (product: ProductOption) => {
    setPicked(product)
    setQuery(product.label)
  }

  if (step === 'details' && selected) {
    return (
      <ProductDetailsStep
        product={selected}
        categoryName={categoryName}
        subtitle={detailsSubtitle}
        initial={initial?.productId === selected.productId ? initial : undefined}
        onClose={onClose}
        onBack={() => {
          setQuery(selected.label)
          setPicked(selected)
          setStep('select')
        }}
        onAdd={onAdd}
      />
    )
  }

  // Editing, but the product list has not arrived yet.
  if (step === 'details' && initial) {
    return (
      <ModalShell title="Add Product" subtitle={detailsSubtitle} widthClass="max-w-190" onClose={onClose}>
        <p className="py-xlg text-center text-p4 text-pneutral-500">
          {productsLoading ? 'Loading...' : 'This product is no longer available.'}
        </p>
      </ModalShell>
    )
  }

  const productNamePlaceholder = !categoryId
    ? 'Select a product category first'
    : isDeviceGroup && !deviceTypeId
      ? 'Select a device type first'
      : 'Search product name'

  return (
    <ModalShell
      title="Add Product"
      subtitle="Select the product category and product"
      widthClass="max-w-155"
      onClose={onClose}
    >
      {/* Product Category */}
      <Dropdown
        label="Product Category"
        required
        options={categoryOptions}
        value={categoryId}
        onChange={(v) => changeCategory(String(v ?? ''))}
        placeholder="Select product category"
        isLoading={categoriesLoading}
        className={dropdownClass}
        labelClassName={fieldLabelClass}
        menuStrategy="fixed"
      />

      {/* Device Type — Medical Devices & Equipment only (Figma 5294:42714) */}
      {isDeviceGroup && (
        <Dropdown
          label="Device Type"
          required
          options={deviceTypeOptions}
          value={deviceTypeId}
          onChange={(v) => changeDeviceType(String(v ?? ''))}
          placeholder="Select device type"
          className={dropdownClass}
          labelClassName={fieldLabelClass}
          menuStrategy="fixed"
        />
      )}

      {/* Product Name */}
      <Input
        label="Product Name"
        required
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setPicked(null)
        }}
        placeholder={productNamePlaceholder}
        disabled={!effectiveCategoryId}
        autoComplete="off"
        className="rounded-lg!"
        labelClassName={fieldLabelClass}
        rightIcon={
          <Image
            src="/ProductManagement/ChevronDouble.svg"
            alt=""
            width={14}
            height={8}
            className={clsx('shrink-0 transition-transform duration-200', showResults && 'rotate-180')}
          />
        }
      />

      {/* Product Results / No Results (Figma 5294:42716) */}
      {showResults &&
        (!productsLoading && results.length === 0 ? (
          <div className="w-full rounded-2xl bg-secondary-50 p-md">
            <p className="text-p3 font-semibold text-pneutral-900">No matching products found</p>
          </div>
        ) : (
          <div
            role="listbox"
            aria-label="Products"
            className="flex max-h-38 w-full flex-col overflow-y-auto rounded-2xl border border-pneutral-200 bg-white"
          >
            {productsLoading ? (
              <p className="px-md py-sm text-p4 text-pneutral-500">Loading...</p>
            ) : (
              results.map((p) => (
                <button
                  key={p.productId}
                  type="button"
                  role="option"
                  aria-selected={false}
                  onClick={() => pickProduct(p)}
                  className="flex w-full shrink-0 cursor-pointer items-center gap-sm border-b border-pneutral-200 bg-white px-md py-sm text-left transition-colors last:border-b-0 hover:bg-secondary-50"
                >
                  <span className="p-0.5 text-p4 font-normal tracking-[-0.02em] text-pneutral-900">
                    {p.label}
                  </span>
                </button>
              ))
            )}
          </div>
        ))}

      {/* Modal Actions */}
      <div className={actionsClass}>
        <button type="button" onClick={onClose} className={whiteButtonClass}>
          Cancel
        </button>
        <Button
          type="button"
          disabled={!selected}
          onClick={() => selected && setStep('details')}
          className={primaryButtonClass}
        >
          Next
        </Button>
      </div>
    </ModalShell>
  )
}

export default AddProducts
