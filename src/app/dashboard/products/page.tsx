"use client";

import Button from "@/app/components/common/Button";
import Dropdown from "@/app/components/common/Dropdown";
import FilterPanel, {
  FilterSection,
  FilterValues,
} from "@/app/components/common/FilterPanel";
import Input from "@/app/components/common/Input";
import StatusBadge, { BadgeStatus } from "@/app/components/common/table/StatusBadge";
import TableWithoutGrid, {
  Chevron,
  TableColumn,
} from "@/app/components/common/table/TableWithoutGrid";
import {
  getProductDetails,
  // getProductExpiryKpi, // old product-level expiry KPI (kept for reference)
  getBatchExpiryKpi,
  getProductStockFilterOptions,
  getProductStockSummaryPage,
} from "@/services/InventoryService";
import { packageSmallestUnitName } from "@/types/ProductData";
import type {
  // ProductExpiryKpi, // old product-level expiry KPI type (kept for reference)
  BatchExpiryKpi,
  ProductBatchDetails,
  ProductDetails,
  ProductPackageDetails,
  ProductStockFilterOptions,
  ProductStockSummary,
  ProductStockSummaryParams,
  StockStatus,
} from "@/types/ProductData";
import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";
import EditProductView from "./component/EditProductView";
import { useModulePermissions } from "@/hooks/useModulePermissions";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";

interface StatCard {
  /** Field on the batch expiry-KPI payload that supplies this card's count. */
  key: keyof BatchExpiryKpi;
  label: string;
  sublabel: string;
  icon?: string;
  iconBg?: string;
  iconColor?: string;
}

// Previous product-level stat cards, kept for reference. These were driven by
// getProductExpiryKpi() / ProductExpiryKpi (product/expiry-kpi):
// const statCards: StatCard[] = [
//   {
//     key: "expired",
//     label: "Expired (Cannot Sell)",
//     sublabel: "Products",
//     icon: "/ProductManagement/Clock.svg",
//     iconBg: "bg-warning-50",
//     iconColor: "text-warning-500",
//   },
//   {
//     key: "expiring0To30Days",
//     label: "Expiring in 0-30 Days",
//     sublabel: "Products",
//     icon: "/ProductManagement/Calendar.svg",
//     iconBg: "bg-danger-50",
//     iconColor: "text-secondary-700",
//   },
//   {
//     key: "expiring31To60Days",
//     label: "Expiring in 31-60 Days",
//     sublabel: "Products",
//     icon: "/ProductManagement/Calendar.svg",
//     iconBg: "bg-danger-50",
//     iconColor: "text-secondary-700",
//   },
//   {
//     key: "healthyAbove60Days",
//     label: "Healthy (> 60 Days)",
//     sublabel: "Products",
//     icon: "/ProductManagement/ShieldCheck.svg",
//     iconBg: "bg-success-50",
//     iconColor: "text-success-900",
//   },
//   {
//     key: "totalProducts",
//     label: "Total Products",
//     sublabel: "Across All Variants",
//   },
// ];

const statCards: StatCard[] = [
  {
    key: "expiredBatches",
    label: "Expired (Cannot Sell)",
    sublabel: "Batches",
    icon: "/ProductManagement/Clock.svg",
    iconBg: "bg-warning-50",
    iconColor: "text-warning-500",
  },
  {
    key: "expiring0To30DaysBatches",
    label: "Expiring in 0-30 Days",
    sublabel: "Batches",
    icon: "/ProductManagement/Calendar.svg",
    iconBg: "bg-danger-50",
    iconColor: "text-secondary-700",
  },
  {
    key: "expiring31To60DaysBatches",
    label: "Expiring in 31-60 Days",
    sublabel: "Batches",
    icon: "/ProductManagement/Calendar.svg",
    iconBg: "bg-danger-50",
    iconColor: "text-secondary-700",
  },
  {
    key: "healthyAbove60DaysBatches",
    label: "Healthy (> 60 Days)",
    sublabel: "Batches",
    icon: "/ProductManagement/ShieldCheck.svg",
    iconBg: "bg-success-50",
    iconColor: "text-success-900",
  },
  {
    key: "totalProducts",
    label: "Total Products",
    sublabel: "Across All Variants",
  },
];

// Status is a fixed enum from the API (Low Stock and Slow Moving are worked out
// on the server too); categories and manufacturers come from
// /stock-summary/filter-options.
const statusOptions = [
  { label: "All Status", value: "all" },
  { label: "Active", value: "ACTIVE" },
  { label: "Near Expiry", value: "NEAR_EXPIRY" },
  { label: "Expired", value: "EXPIRED" },
  { label: "Out of Stock", value: "OUT_OF_STOCK" },
  { label: "Low Stock", value: "LOW_STOCK" },
  { label: "Slow Moving", value: "SLOW_MOVING" },
];

const PAGE_SIZE = 10;
const NEAR_EXPIRY_DAYS = 30;
const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/* ------------------------------ display helpers --------------------------- */

/** "2031-04-09" -> "09-Apr-2031"; null / invalid -> "—". */
const formatDate = (iso: string | null): string => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return `${String(d.getDate()).padStart(2, "0")}-${MONTHS[d.getMonth()]}-${d.getFullYear()}`;
};

/** Whole days from today (midnight) to the given date; negative if past. */
const daysUntil = (iso: string): number => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(iso);
  target.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / 86_400_000);
};

/** Nearest-expiry column text, e.g. "25-Jul-2026 (5 days)". */
const formatNearestExpiry = (iso: string | null): string => {
  if (!iso) return "—";
  const days = daysUntil(iso);
  if (days < 0) return `${formatDate(iso)} (Expired)`;
  return `${formatDate(iso)} (${days} days)`;
};

/** Shelf-life text for a batch based on its expiry date. */
const formatShelfLife = (iso: string): string => {
  const days = daysUntil(iso);
  return days < 0 ? "Expired" : `${days} days`;
};

/** Map the API's overall stock status onto a badge label. */
const STOCK_STATUS_BADGE: Record<StockStatus, BadgeStatus> = {
  ACTIVE: "Active",
  NEAR_EXPIRY: "Near Expiry",
  EXPIRED: "Expired",
  OUT_OF_STOCK: "Out of Stock",
};

/**
 * Status of a single batch, derived from stock + expiry. Low Stock (at or below
 * the batch's minimum stock level) ranks below Expired — an expired batch can't
 * be sold whatever its count — but above Near Expiry.
 */
const batchStatus = (b: ProductBatchDetails): BadgeStatus => {
  if (b.stockQuantity <= 0) return "Out of Stock";
  const days = daysUntil(b.expiryDate);
  if (days < 0) return "Expired";
  // Batches saved before the field existed have no level, so are never low.
  if (b.minimumStockLevel != null && b.minimumStockLevel > 0 && b.stockQuantity <= b.minimumStockLevel)
    return "Low Stock";
  if (days <= NEAR_EXPIRY_DAYS) return "Near Expiry";
  return "Healthy";
};

/**
 * Roll a package's batches up into a single status. Only batches with stock are
 * considered — an out-of-stock batch cannot make the variant look expired or
 * near-expiry.
 *
 * Priority when in-stock batches disagree: Near Expiry > Low Stock >
 * Healthy/Active > Expired > Out of Stock. Near expiry wins so the "sell this soon" signal is
 * never hidden by other stock; a variant with any usable (active) stock reads as
 * Active, and only reads Expired when every in-stock batch is expired.
 */
const packageStatus = (pkg: ProductPackageDetails): BadgeStatus => {
  const withStock = pkg.batches.filter((b) => b.stockQuantity > 0);
  if (withStock.length === 0) return "Out of Stock";

  const isNear = (b: ProductBatchDetails) => {
    const days = daysUntil(b.expiryDate);
    return days >= 0 && days <= NEAR_EXPIRY_DAYS;
  };
  const isActive = (b: ProductBatchDetails) => daysUntil(b.expiryDate) > NEAR_EXPIRY_DAYS;

  if (withStock.some(isNear)) return "Near Expiry Batch";
  if (withStock.some(isActive)) {
    // Usable stock, but a batch of it is at/below its minimum level — flag it
    // rather than reading as plain Active.
    const sellable = withStock.filter((b) => daysUntil(b.expiryDate) >= 0);
    return sellable.some((b) => batchStatus(b) === "Low Stock") ? "Low Stock" : "Active";
  }
  return "Expired batch";
};

const packageStock = (pkg: ProductPackageDetails): number =>
  pkg.batches.reduce((sum, b) => sum + b.stockQuantity, 0);

/** Earliest expiry among a package's in-stock batches (or null). */
const packageNearestExpiry = (pkg: ProductPackageDetails): string | null => {
  const dates = pkg.batches
    .filter((b) => b.stockQuantity > 0)
    .map((b) => b.expiryDate)
    .filter(Boolean);
  if (dates.length === 0) return null;
  return dates.reduce((earliest, d) => (d < earliest ? d : earliest));
};

/* --------------------------------- columns -------------------------------- */

const batchColumns: TableColumn<ProductBatchDetails>[] = [
  {
    header: "Batch No.",
    render: (b) => (
      <span className="text-p3 font-semibold text-pneutral-900">
        {b.batchNumber}
      </span>
    ),
  },
  {
    header: "Mfg. Date",
    render: (b) => (
      <span className="text-p3 font-semibold text-pneutral-900">
        {formatDate(b.manufacturingDate)}
      </span>
    ),
  },
  {
    header: "Expiry Date",
    render: (b) => (
      <span className="text-p3 font-semibold text-pneutral-900">
        {formatDate(b.expiryDate)}
      </span>
    ),
  },
  {
    header: "Stock (Units)",
    render: (b) => (
      <span className="text-label-l4 font-regular text-pneutral-900">
        {b.stockQuantity}
      </span>
    ),
  },
  {
    header: "Shelf Life",
    render: (b) => (
      <span className="text-label-l4 font-regular text-pneutral-900">
        {formatShelfLife(b.expiryDate)}
      </span>
    ),
  },
  {
    header: "Status",
    render: (b) => <StatusBadge status={batchStatus(b)} />,
  },
];

/** `onEdit` is left out when the user may not edit products — no button then. */
const buildPackageColumns = (
  productName: string,
  onEdit?: (pkg: ProductPackageDetails) => void
): TableColumn<ProductPackageDetails>[] => [
    {
      header: "Variant (Pack)",
      render: (pkg) => (
        <div className="flex flex-col gap-1">
          <span className="text-label-l4 font-semibold text-pneutral-900">
            {productName} {packageSmallestUnitName(pkg)}
          </span>
          <span className="text-label-l3 font-regular text-pneutral-900">
            {pkg.purchaseUnitContains === 1
              ? pkg.purchaseUnit
              : `${pkg.purchaseUnit} of ${pkg.purchaseUnitContains}`}
          </span>
        </div>
      ),
    },
    {
      header: "Total Stock",
      render: (pkg) => (
        <span className="text-p3 font-semibold text-pneutral-900">
          {packageStock(pkg)}
        </span>
      ),
    },
    {
      header: "Overall Status",
      render: (pkg) => <StatusBadge status={packageStatus(pkg)} />,
    },
    {
      header: "Nearest Expiry",
      render: (pkg) => (
        <span className="text-label-l4 font-regular text-pneutral-900">
          {formatNearestExpiry(packageNearestExpiry(pkg))}
        </span>
      ),
    },
    {
      header: "Actions",
      width: "w-20",
      align: "center",
      render: (pkg, { expanded, toggle }) => (
        <div className="flex items-center justify-center gap-3">
          {onEdit && (
            <button
              type="button"
              aria-label="Edit variant"
              title="Edit product, variant & batches"
              onClick={() => onEdit(pkg)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md hover:bg-pneutral-100"
            >
              <Image src="/UserManagement/EditIcon.svg" alt="" width={16} height={16} />
            </button>
          )}
          {/* <button type="button" aria-label="View variant">
          <Image
            src="/ProductManagement/ViewIcon.svg"
            alt=""
            width={20}
            height={16}
          />
        </button> */}
          <button
            type="button"
            aria-label={expanded ? "Collapse batches" : "Expand batches"}
            onClick={toggle}
          >
            <Chevron open={expanded} />
          </button>
        </div>
      ),
    },
  ];

/**
 * True when the product has sellable stock and every sellable (in-stock,
 * unexpired) batch is at or below its minimum stock level.
 */
const isProductLowStock = (packages: ProductPackageDetails[]): boolean => {
  const sellable = packages
    .flatMap((pkg) => pkg.batches)
    .filter((b) => b.stockQuantity > 0 && daysUntil(b.expiryDate) >= 0);
  return sellable.length > 0 && sellable.every((b) => batchStatus(b) === "Low Stock");
};

/** `lowStockIds`: products whose every batch is low — they read Low Stock, not Active. */
const buildProductColumns = (
  lowStockIds: Set<string>
): TableColumn<ProductStockSummary>[] => [
    {
      header: "Product Name / Variant",
      render: (p) => (
        <div className="flex flex-col gap-1">
          <span className="text-label-l4 font-semibold text-pneutral-900">
            {p.productName}
          </span>
          <span className="text-label-l3 font-regular text-pneutral-900">
            {p.brandName || "—"}
          </span>
        </div>
      ),
    },
    {
      header: "Total Stock",
      render: (p) => (
        <span className="text-p3 font-semibold text-pneutral-900">
          {p.totalStock}
        </span>
      ),
    },
    {
      header: "Overall Status",
      render: (p) => (
        <StatusBadge
          status={
            p.overallStatus === "ACTIVE" && lowStockIds.has(p.productId)
              ? "Low Stock"
              : STOCK_STATUS_BADGE[p.overallStatus]
          }
        />
      ),
    },
    {
      header: "Nearest Expiry",
      render: (p) => (
        <span className="text-label-l4 font-regular text-pneutral-900">
          {formatNearestExpiry(p.nearestExpiryDate)}
        </span>
      ),
    },
  ];

/* ------------------------------ nested tables ----------------------------- */

/** Batch table shown under an expanded package row. */
const renderPackageBatches = (pkg: ProductPackageDetails) => (
  <div className="pb-3 pl-12 pr-2">
    <TableWithoutGrid
      columns={batchColumns}
      data={pkg.batches}
      rowKey={(b, i) => `${b.batchId}-${i}`}
      headerVariant="muted"
      container="box"
    /* footer={
      <button
        type="button"
        className="flex w-full items-center justify-center gap-2 py-3 text-label-l4 font-medium text-secondary-700"
      >
        <span className="text-p5 leading-none">+</span>
        Add/View More Batches
      </button>
    } */
    />
  </div>
);

/**
 * Package (variant) table shown under an expanded product row.
 * Fetches the product's details on mount so the call only fires when
 * a product row is actually expanded.
 */
const ProductPackages = ({
  productId,
  productName,
  onEditVariant,
}: {
  productId: string;
  productName: string;
  /**
   * Opens the edit view on a variant, with the details already loaded here.
   * Absent when the user lacks PRODUCTS / EDIT, which hides the edit button.
   */
  onEditVariant?: (details: ProductDetails, packagingId: string) => void;
}) => {
  const [details, setDetails] = useState<ProductDetails | null>(null);
  const [packages, setPackages] = useState<ProductPackageDetails[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await getProductDetails(productId);
        if (active) {
          setDetails(data);
          setPackages(data.packages);
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Failed to load product details."
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    load();

    return () => {
      active = false;
    };
  }, [productId]);

  if (error) {
    return (
      <div className="py-6 pl-10 text-label-l4 text-danger-600">{error}</div>
    );
  }

  return (
    <div className="pl-10">
      <TableWithoutGrid
        columns={buildPackageColumns(
          productName,
          onEditVariant
            ? (pkg) => {
              if (details) onEditVariant(details, pkg.packagingId);
            }
            : undefined
        )}
        data={packages}
        rowKey={(pkg) => pkg.packagingId}
        headerVariant="muted"
        container="none"
        loading={loading}
        renderExpanded={renderPackageBatches}
      />
    </div>
  );
};

/* ---------------------------- advanced filters ---------------------------- */

/** Extra filters behind the "Filter" button, applied on top of the dropdowns. */
interface AdvancedFilters extends FilterValues {
  stock: "all" | "low" | "out";
  expiryWithin: "all" | "30" | "60" | "90";
  hasExpired: boolean;
  hasNearExpiry: boolean;
}

const DEFAULT_ADVANCED_FILTERS: AdvancedFilters = {
  stock: "all",
  expiryWithin: "all",
  hasExpired: false,
  hasNearExpiry: false,
};

/** Upper bound (inclusive) for the "Low" stock bucket; the server's LOW_STOCK_MAX. */
const LOW_STOCK_MAX = 10;

/** Config that tells the shared FilterPanel what to render for this table. */
const PRODUCT_FILTER_SECTIONS: FilterSection[] = [
  {
    type: "radio",
    key: "stock",
    title: "Stock level",
    options: [
      { label: "All", value: "all" },
      { label: `Low (1-${LOW_STOCK_MAX})`, value: "low" },
      { label: "Out of stock", value: "out" },
    ],
  },
  {
    type: "radio",
    key: "expiryWithin",
    title: "Expiry within",
    options: [
      { label: "All", value: "all" },
      { label: "30 days", value: "30" },
      { label: "60 days", value: "60" },
      { label: "90 days", value: "90" },
    ],
  },
  {
    type: "checkbox",
    title: "Batch health",
    items: [
      { key: "hasExpired", label: "Has expired batches" },
      { key: "hasNearExpiry", label: "Has near-expiry batches" },
    ],
  },
];

/* ----------------------------------- page --------------------------------- */

const Page = () => {
  const [search, setSearch] = useState<string>("");
  const [category, setCategory] = useState<string>("all");
  const [status, setStatus] = useState<string>("all");
  const [manufacturer, setManufacturer] = useState<string>("all");
  const [advancedFilters, setAdvancedFilters] = useState<AdvancedFilters>(
    DEFAULT_ADVANCED_FILTERS
  );
  const [currentPage, setCurrentPage] = useState<number>(1);

  // The search box queries the server once typing pauses. Whenever the
  // applied term changes, the page goes back to 1 in the same render, so
  // only one request goes out.
  const debouncedSearch = useDebouncedValue(search.trim());
  const [appliedSearch, setAppliedSearch] = useState("");
  if (debouncedSearch !== appliedSearch) {
    setAppliedSearch(debouncedSearch);
    setCurrentPage(1);
  }

  // Any other filter change also collapses the result set, so it jumps back to
  // page 1 too, so the user isn't stranded on a page that no longer exists.
  const changeCategory = (value: string) => {
    setCategory(value);
    setCurrentPage(1);
  };
  const changeStatus = (value: string) => {
    setStatus(value);
    setCurrentPage(1);
  };
  const changeManufacturer = (value: string) => {
    setManufacturer(value);
    setCurrentPage(1);
  };
  const changeAdvancedFilters = (value: AdvancedFilters) => {
    setAdvancedFilters(value);
    setCurrentPage(1);
  };

  // The current page's rows, and how many rows match across all pages.
  const [pageData, setPageData] = useState<ProductStockSummary[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [filterOptions, setFilterOptions] = useState<ProductStockFilterOptions | null>(null);
  const [kpi, setKpi] = useState<BatchExpiryKpi | null>(null);
  // PRODUCTS / PRODUCTS / EDIT — what PUT /product/{id}/edit is guarded by.
  // Super Admin always passes.
  const { canEdit } = useModulePermissions("PRODUCTS");
  // Variant open in the edit view, if any.
  const [editing, setEditing] = useState<{
    product: ProductStockSummary;
    details: ProductDetails;
    packagingId: string;
  } | null>(null);
  // Bumped after an edit so the list and any expanded variant tables reload.
  const [refreshKey, setRefreshKey] = useState(0);
  // A reload after an edit swaps the rows in place instead of blanking the
  // table, so the user keeps their expanded rows.
  const lastRefreshKey = useRef(0);

  const query = useMemo<ProductStockSummaryParams>(() => {
    const { stock, expiryWithin, hasExpired, hasNearExpiry } = advancedFilters;
    return {
      page: currentPage - 1,
      size: PAGE_SIZE,
      search: appliedSearch || undefined,
      categoryId: category !== "all" ? Number(category) : undefined,
      status:
        status !== "all" ? (status as ProductStockSummaryParams["status"]) : undefined,
      manufacturer: manufacturer !== "all" ? manufacturer : undefined,
      stockLevel: stock !== "all" ? stock : undefined,
      expiryWithinDays: expiryWithin !== "all" ? Number(expiryWithin) : undefined,
      hasExpired: hasExpired || undefined,
      hasNearExpiry: hasNearExpiry || undefined,
    };
  }, [currentPage, appliedSearch, category, status, manufacturer, advancedFilters]);

  useEffect(() => {
    let active = true;
    if (refreshKey !== lastRefreshKey.current) lastRefreshKey.current = refreshKey;
    else setLoading(true);

    getProductStockSummaryPage(query)
      .then((res) => {
        if (!active) return;
        setPageData(res.data ?? []);
        setTotalCount(res.count ?? 0);
      })
      .catch((error) => {
        if (active) console.error("Unable to fetch product stock summary", error);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [query, refreshKey]);

  // Category / manufacturer choices; reloaded after an edit, which can change
  // a product's manufacturer.
  useEffect(() => {
    let active = true;
    getProductStockFilterOptions()
      .then((options) => {
        if (active) setFilterOptions(options);
      })
      .catch((error) => console.error("Unable to fetch product filter options", error));
    return () => {
      active = false;
    };
  }, [refreshKey]);

  useEffect(() => {
    const load = async () => {
      try {
        // Previous product-level KPI call, kept for reference:
        // const data = await getProductExpiryKpi();
        const data = await getBatchExpiryKpi();
        setKpi(data);
      } catch (error) {
        console.error("Unable to fetch batch expiry KPIs", error);
      }
    };

    load();
  }, []);

  const categoryOptions = useMemo(
    () => [
      { label: "All Categories", value: "all" },
      ...(filterOptions?.categories ?? []).map((c) => ({
        label: c.productCategoryName,
        value: String(c.productCategoryId),
      })),
    ],
    [filterOptions]
  );

  const manufacturerOptions = useMemo(
    () => [
      { label: "All Manufacturers", value: "all" },
      ...(filterOptions?.manufacturers ?? []).map((name) => ({ label: name, value: name })),
    ],
    [filterOptions]
  );

  // The summary API knows nothing of minimum stock levels, so an Active
  // product's batches are read to see whether every one of them is low. Only
  // the visible page is checked, and each product once.
  const [lowStockChecked, setLowStockChecked] = useState<Record<string, boolean>>({});
  const pageActiveIds = pageData
    .filter((p) => p.overallStatus === "ACTIVE")
    .map((p) => p.productId)
    .join(",");

  useEffect(() => {
    const ids = pageActiveIds
      ? pageActiveIds.split(",").filter((id) => !(id in lowStockChecked))
      : [];
    if (ids.length === 0) return;

    let active = true;
    Promise.all(
      ids.map(async (id) => {
        try {
          const details = await getProductDetails(id);
          return [id, isProductLowStock(details.packages)] as const;
        } catch (error) {
          console.error("Unable to check low stock for product", id, error);
          return [id, false] as const;
        }
      })
    ).then((results) => {
      if (active) setLowStockChecked((prev) => ({ ...prev, ...Object.fromEntries(results) }));
    });

    return () => {
      active = false;
    };
  }, [pageActiveIds, lowStockChecked]);

  const productColumns = useMemo(
    () =>
      buildProductColumns(
        new Set(Object.keys(lowStockChecked).filter((id) => lowStockChecked[id]))
      ),
    [lowStockChecked]
  );

  const renderProductPackages = (product: ProductStockSummary) => (
    <ProductPackages
      // A new key after an edit remounts the table so it refetches.
      key={`${product.productId}-${refreshKey}`}
      productId={product.productId}
      productName={product.productName}
      onEditVariant={
        canEdit
          ? (details, packagingId) => setEditing({ product, details, packagingId })
          : undefined
      }
    />
  );

  const handleProductSaved = () => {
    const id = editing?.product.productId;
    setEditing(null);
    // Batch prices / levels may have moved, so re-check low stock for it.
    if (id)
      setLowStockChecked((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    setRefreshKey((k) => k + 1);
  };

  return (
    <>
      <div className={editing && canEdit ? "hidden" : "flex flex-col gap-4"}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1 text-h4 text-pneutral-900">
            <span className="font-semibold">Inventory</span>
            <span className="font-normal">/ Stock with Expiry Status</span>
          </div>

          {/* <Button
          variant="primary"
          className="h-9! min-w-[108px] gap-2 px-3 bg-primary-800! text-label-l3! font-medium! shadow-[-1px_1px_4px_0px_#00000040]"
        >
          <Image
            src="/ProductManagement/Plus.svg"
            alt="Add"
            width={14}
            height={14}
            className="shrink-0"
          />
          Add Product
        </Button> */}
        </div>

        <div className="flex flex-wrap gap-3">
          {statCards.map(({ key, label, sublabel, icon: Icon, iconBg, iconColor }) => (
            <div
              key={label}
              className={`flex items-center gap-2 flex-1 min-w-[204px] h-[118px] p-3 rounded-xl border border-pneutral-100 bg-white ${!Icon ? "justify-center" : ""
                }`}
            >
              {Icon && (
                <div
                  className={`flex items-center justify-center w-13 h-13 rounded-full shrink-0 ${iconBg}`}
                >
                  {Icon && (
                    <div
                      className={`flex items-center justify-center w-13 h-13 rounded-full shrink-0 ${iconBg}`}
                    >
                      <Image
                        src={Icon}
                        alt={label}
                        width={20}
                        height={20}
                      />
                    </div>
                  )}
                </div>
              )}

              <div
                className="flex flex-col justify-between self-stretch">
                <span className="text-label-l3 font-medium text-pneutral-900">
                  {label}
                </span>
                <span className="text-h4 font-medium text-pneutral-900 leading-9">
                  {kpi ? kpi[key] : 0}
                </span>
                <span className="text-label-l2 font-normal text-base-black">
                  {sublabel}
                </span>
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-row items-start gap-4 w-full">
          <div className="flex items-center w-[286px] shrink-0 h-[43px] rounded-lg border border-pneutral-200 bg-white overflow-hidden">
            <div className="flex-1 min-w-0">
              <Input
                type="text"
                placeholder="Search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-[43px]! border-0! rounded-none bg-transparent"
              />
            </div>
            <Button
              type="button"
              className="h-[43px]! w-[43px] shrink-0 rounded-none! border-l border-pneutral-200 bg-[#E4D6FB]! text-primary-900!"
            >
              <Image
                src="/ProductManagement/Search.svg"
                alt="Search"
                width={18}
                height={18}
              />
            </Button>
          </div>

          <div className="flex-1 min-w-[166px]">
            <Dropdown
              options={categoryOptions}
              value={category}
              onChange={changeCategory}
              placeholder="All Categories"
            />
          </div>

          <div className="flex-1 min-w-[166px]">
            <Dropdown
              options={statusOptions}
              value={status}
              onChange={changeStatus}
              placeholder="All Status"
            />
          </div>

          <div className="flex-1 min-w-[190px]">
            <Dropdown
              options={manufacturerOptions}
              value={manufacturer}
              onChange={changeManufacturer}
              placeholder="All Manufacturers"
            />
          </div>

          <FilterPanel
            sections={PRODUCT_FILTER_SECTIONS}
            value={advancedFilters}
            defaults={DEFAULT_ADVANCED_FILTERS}
            onApply={(v) => changeAdvancedFilters(v as AdvancedFilters)}
            onReset={() => changeAdvancedFilters(DEFAULT_ADVANCED_FILTERS)}
          />
        </div>

        <TableWithoutGrid
          columns={productColumns}
          data={pageData}
          rowKey={(p) => p.productId}
          headerVariant="primary"
          container="card"
          loading={loading}
          renderExpanded={renderProductPackages}
          pagination={{
            page: currentPage,
            pageSize: PAGE_SIZE,
            totalItems: totalCount,
            onPageChange: setCurrentPage,
          }}
        />
      </div>

      {/* Editing takes over the page, laid out like the purchase flow's Add
          Item step. The list above stays mounted (just hidden) so its filters,
          page and expanded rows are as they were on the way back. */}
      {editing && canEdit && (
        <EditProductView
          key={editing.packagingId}
          details={editing.details}
          packagingId={editing.packagingId}
          manufacturerName={editing.product.manufacturerName}
          onCancel={() => setEditing(null)}
          onSaved={handleProductSaved}
        />
      )}
    </>
  );
};

export default Page;
