"use client";

import React, { useState, useRef, useMemo, useCallback, useEffect } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import Button from "@/app/components/common/Button";
import ProductDetails from "@/app/dashboard/products/component/ProductDetails";
import PackagingDetails, { PackagingDetailsRef, PackagingUnits } from "@/app/dashboard/products/component/PackagingDetails";
import BatchDetails, { BatchDetailsRef } from "@/app/dashboard/products/component/BatchDetails";
import { PRODUCT_CATEGORIES } from "@/app/dashboard/products/component/productCategories";
import PurchaseSuccessModal from "@/app/components/common/PurchaseSuccessModal";
import ConfirmDialog from "@/app/components/common/ConfirmDialog";
import InvoiceSummary from "./InvoiceSummary";
import AddStockToProduct from "./AddStockToProduct";
import DataTable from "@/app/components/common/table/DataTable";
import { ColumnDef } from "@tanstack/react-table";
import { ProductService } from "@/services/ProductService";
import { getOrganizationProductStockSummaryPage } from "@/services/InventoryService";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import {
  formatShelfLife,
  toProductStockRow,
  type ProductStockRow,
} from "@/utils/productStock";
import { buildProductAttributes } from "@/utils/productOnboardPayload";
import {
  buildProductUpdatePayload,
  type ProductFormSnapshot,
} from "@/utils/productUpdatePayload";
import { lineKey, type OnboardedLine } from "@/utils/onboardedLines";
import { parseGstPercentage, isGstExempted } from "@/utils/gst";
import { formatMonthYear } from "@/utils/formatDate";
import { usePharmacyStore } from "@/store/pharmacyStore";
import { useWarehouseStore } from "@/store/warehouseStore";
import { usePurchaseStore, type PurchaseDetail } from "@/store/usePurchaseStore";
import { calculatePurchaseTotals } from "@/utils/purchaseTotals";
import axios from "axios";
import toast from "react-hot-toast";

// The product search dropdown loads this many products per request, and asks
// for the next set once scrolled to within this many pixels of the bottom.
const PRODUCT_PAGE_SIZE = 10;
const PRODUCT_SCROLL_THRESHOLD_PX = 40;

// Onboarding errors come back as a plain-string body (e.g. the duplicate-product
// message), so read the response body before falling back to the axios message.
const getApiErrorMessage = (error: unknown, fallback: string): string => {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data;
    if (typeof data === "string" && data.trim().length > 0) return data;
    if (data?.message) return data.message;
    if (data?.error) return data.error;
  }
  if (error instanceof Error && error.message) return error.message;
  return fallback;
};


// A step form counts as "touched" if any of its fields holds a real value.
// Auto-generated row ids (e.g. the blank molecule row's id) are ignored so a
// fresh form still reads as empty.
const hasMeaningfulValue = (value: unknown): boolean => {
  if (value == null) return false;
  if (typeof value === "string") return value.trim() !== "";
  if (typeof value === "number") return value !== 0;
  if (typeof value === "boolean") return value;
  if (Array.isArray(value)) return value.some(hasMeaningfulValue);
  if (typeof value === "object") {
    return Object.entries(value).some(
      ([key, val]) => key !== "id" && hasMeaningfulValue(val)
    );
  }
  return Boolean(value);
};

/** A form field read back as text, with a stand-in for the empty readings. */
const text = (value: unknown, fallback = ""): string => {
  const raw = value === null || value === undefined ? "" : String(value);
  return raw.trim() === "" ? fallback : raw;
};

/**
 * The invoice line the three step forms describe, without the ids the backend
 * assigns. Shared by the two ways a line reaches the store — created after
 * onboarding, and re-costed after the product is edited — so what the invoice
 * shows is worked out one way only.
 */
const buildLineFields = ({
  productData,
  packagingData,
  batchData,
}: ProductFormSnapshot): Omit<
  PurchaseDetail,
  "productId" | "batchId" | "packagingId"
> => {
  const purchaseQuantity = Number(batchData?.purchaseQuantity || 0);
  // Per purchase unit, to match purchaseQuantity — stock is bought by the
  // pack, so the per-smallest-unit price would under-state the line.
  const purchasePrice = Number(batchData?.purchasePricePerBox || 0);
  const gstPercentage = parseGstPercentage(productData?.gst);
  const isExempted = isGstExempted(productData?.gst);

  const grossAmount = purchaseQuantity * purchasePrice;
  const gst = (grossAmount * gstPercentage) / 100;

  const containsVal = text(packagingData?.eachStripContains, "1");
  const unitVal = text(packagingData?.smallestUnit);

  return {
    productName: text(productData?.productName, "Unnamed Product"),
    brandName: text(productData?.brandName),
    batchNumber: text(batchData?.batchNumber),
    expiryDate: text(batchData?.expiryDate),
    hsnCode: text(productData?.hsnCode),
    variant: `1x${containsVal} ${unitVal}`.trim(),
    purchasePrice,
    mrp: Number(batchData?.mrpPerBox || 0),
    gstPercentage,
    isGstExempted: isExempted,
    freeQty: String(Number(batchData?.freeQuantity || 0)),
    freeQtyUnit: text(batchData?.freeUnit),
    purchaseQuantity,
    grossAmount,
    gst,
    netAmount: grossAmount + gst,
  };
};

/**
 * The same for a line whose product was not created here: its name, brand, HSN
 * and GST slab belong to the product master, so they are left exactly as the
 * line already has them and the GST amount is re-worked on that standing slab.
 * Only the package and batch the flow created, and the quantities booked
 * against them, are the line's to restate.
 */
const stockLineFields = (
  after: ProductFormSnapshot,
  index: number
): Partial<PurchaseDetail> => {
  const {
    batchNumber,
    expiryDate,
    variant,
    purchasePrice,
    mrp,
    freeQty,
    freeQtyUnit,
    purchaseQuantity,
    grossAmount,
  } = buildLineFields(after);

  const line = usePurchaseStore.getState().purchaseDetails[index];
  const gstPercentage = Number(line?.gstPercentage || 0);
  const gst = (grossAmount * gstPercentage) / 100;

  return {
    batchNumber,
    expiryDate,
    variant,
    purchasePrice,
    mrp,
    freeQty,
    freeQtyUnit,
    purchaseQuantity,
    grossAmount,
    gst,
    netAmount: grossAmount + gst,
  };
};

/** Identifies a category or medical-device sub-category the user is switching to. */
type PendingSelection = { type: "category" | "subCategory"; id: number };

/** A line being edited: what created it, plus where it sits on the invoice. */
interface EditingLine extends OnboardedLine {
  index: number;
}

interface AddProductsProps {
  onClose?: () => void;
  /** Returns to the supplier details this invoice is being built against. */
  onBack?: () => void;
  /**
   * Where the screen opens. A Goods Receipt linked to a Stock Indent arrives
   * with its lines already built, so it opens straight on the Invoice Summary.
   */
  initialView?: 'search' | 'summary';
}

/** The wizard's three steps, in order. */
const TABS = ["Product Details", "Packaging & Order Details", "Batch & Stock Details"];

/**
 * The steps a line's edit may touch — only what this flow created is the
 * line's to change:
 *
 *  - a product onboarded here: all three steps;
 *  - stock booked on an existing product, package and all: the package and its
 *    batch, but not the product's own details;
 *  - stock booked into a package the product already had: the batch alone,
 *    since the package is shared with whatever else sits under it;
 *  - stock booked against a batch that already existed: the batch step again,
 *    but with every master field locked — see `lockedBatch` on BatchDetails.
 *    Only the purchase quantity and free goods are in play, which is what that
 *    step already collects for a saved batch.
 */
const editableTabs = (line: OnboardedLine | null): string[] => {
  if (!line || line.scope === "product") return TABS;
  return line.packagingCreated ? TABS.slice(1) : TABS.slice(2);
};

const AddProducts: React.FC<AddProductsProps> = ({ onClose, onBack, initialView = 'search' }) => {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState("Product Details");
  const [selectedCategory, setSelectedCategory] = useState(1);
  const [selectedSubCategory, setSelectedSubCategory] = useState(5); // 5: Consumable, 6: Non-Consumable
  // Set while confirming a category switch that would discard entered data.
  const [pendingSelection, setPendingSelection] = useState<PendingSelection | null>(null);
  const [viewState, setViewState] = useState<'search' | 'add' | 'addStock' | 'summary'>(initialView);
  const [stockTarget, setStockTarget] = useState<ProductStockRow | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [showDropdown, setShowDropdown] = useState(false);
  // The search dropdown's rows: the pages of the product master loaded so far
  // for the current search, PRODUCT_PAGE_SIZE at a time (more load on scroll).
  const [productRows, setProductRows] = useState<ProductStockRow[]>([]);
  const [productTotal, setProductTotal] = useState(0);
  const [productPage, setProductPage] = useState(0);
  // The search whose first page has landed; until it matches the current
  // search, the dropdown shows "Loading products…".
  const [settledProductQuery, setSettledProductQuery] = useState<string | null>(null);
  const [isLoadingMoreProducts, setIsLoadingMoreProducts] = useState(false);
  // Bumped per new search so a slow, stale response can't overwrite a newer one.
  const productRequestRef = useRef(0);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Bumped to remount the three step forms with blank state.
  const [formKey, setFormKey] = useState(0);
  // Unit pairing chosen on the packaging step; the batch form labels and derives
  // its price fields from it.
  const [packagingUnits, setPackagingUnits] = useState<PackagingUnits>({
    purchaseUnit: "",
    smallestUnit: "",
    unitContains: "",
  });
  
  // True while the /product/exists check runs, so the Next button can guard
  // against double-clicks and show progress.
  const [isCheckingProduct, setIsCheckingProduct] = useState(false);

  /**
   * Set while an invoice line's product is being edited. Null means the wizard
   * is onboarding a new product, which is the only thing it did before.
   */
  const [editingLine, setEditingLine] = useState<EditingLine | null>(null);
  const isEditing = editingLine !== null;

  /**
   * Every product this session onboarded, by line key. A ref rather than state:
   * nothing renders off it, and it must survive the re-renders that switching
   * view and remounting the step forms cause.
   */
  const onboardedLines = useRef<Map<string, OnboardedLine>>(new Map());

  const productDetailsRef = useRef<any>(null);
  const packagingDetailsRef = useRef<PackagingDetailsRef>(null);
  const batchDetailsRef = useRef<BatchDetailsRef>(null);

  const { selectedPharmacy } = usePharmacyStore();
  const store = usePurchaseStore();

  // A Warehouse Manager operates on a warehouse, not a pharmacy — they have no
  // selected pharmacy. The backend resolves their warehouse from the auth token
  // (LocationContextResolver), so the client just needs to know not to demand a
  // pharmacy for them.
  const [isWarehouseManager, setIsWarehouseManager] = useState(false);

  // A Super Admin who has switched into a warehouse purchases for that warehouse
  // just like a manager does, so the pharmacy requirement is waived for them too.
  const actingAsWarehouse = useWarehouseStore((s) => s.actingAsWarehouse);
  const isWarehouseContext = isWarehouseManager || actingAsWarehouse;

  useEffect(() => {
    let active = true;
    const normalize = (r?: string) => (r || "").toLowerCase().replace(/[^a-z]/g, "");
    (async () => {
      try {
        const res = await fetch("/api/user-info");
        if (!res.ok) return;
        const { userId, role } = await res.json();
        if (normalize(role) === "warehousemanager") {
          if (active) setIsWarehouseManager(true);
          return;
        }
        // The token's role claim isn't always the role name, so confirm against
        // the user record (a warehouse assignment is the decisive signal).
        if (userId) {
          const { getUserById } = await import("@/services/UserManagementService");
          const user = await getUserById(userId).catch(() => null);
          const isWM =
            normalize(user?.pharmaRolesDto?.roleName) === "warehousemanager" ||
            (user?.warehouses?.length ?? 0) > 0;
          if (active) setIsWarehouseManager(isWM);
        }
      } catch (err) {
        console.error("Failed to resolve current user role", err);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  /**
   * Re-opens the wizard on an invoice line, showing only the steps that line is
   * allowed to change (see editableTabs).
   *
   * A line the wizard can't open is one that created nothing: stock booked
   * against a package and batch the product already had. There is no snapshot
   * for it, and editing those rows would reach beyond this invoice. Reads the
   * store through getState() and touches only stable setters, so it stays
   * correct inside the memoised column that renders the button.
   */
  const handleEditLine = useCallback((index: number) => {
    const line = usePurchaseStore.getState().purchaseDetails[index];
    if (!line) return;

    const onboarded = onboardedLines.current.get(
      lineKey(line.productId, line.batchId)
    );
    if (!onboarded) {
      toast.error(
        "This item's details can't be edited from the invoice. Change them from Product Management instead."
      );
      return;
    }

    // The category drives which product form renders and which unit master the
    // packaging step reads, so it has to agree with the product being edited —
    // Medical Devices (5) carries its real category in the sub-category.
    const { productCategoryId, snapshot } = onboarded;
    if (productCategoryId === 5 || productCategoryId === 6) {
      setSelectedCategory(5);
      setSelectedSubCategory(productCategoryId);
    } else {
      setSelectedCategory(productCategoryId);
    }

    // Seeded from the snapshot rather than left to the packaging step: when
    // that step isn't among the editable ones, nothing else would tell the
    // batch form which units its prices are in.
    setPackagingUnits({
      purchaseUnit: text(snapshot.packagingData?.purchaseUnit),
      smallestUnit: text(snapshot.packagingData?.smallestUnit),
      unitContains: text(snapshot.packagingData?.eachStripContains),
    });

    setEditingLine({ ...onboarded, index });
    setActiveTab(editableTabs(onboarded)[0]);
    // Remounts the step forms, which is what makes them pick up the snapshot
    // as their initial state.
    setFormKey((key) => key + 1);
    setViewState("add");
    // Only refs and state setters, so it never has to be rebuilt — which is
    // what lets the memoised column below hold on to it.
  }, []);

  /** Set while confirming the removal of an invoice line. */
  const [pendingDeleteIndex, setPendingDeleteIndex] = useState<number | null>(null);

  /**
   * Drops a line from the invoice. Nothing goes to the server: whatever the
   * line created stays in Product Management, the line just won't be sent to
   * /purchase/create.
   */
  const handleDeleteLine = (index: number) => {
    const line = usePurchaseStore.getState().purchaseDetails[index];
    if (!line) return;

    store.removePurchaseDetail(index);
    onboardedLines.current.delete(lineKey(line.productId, line.batchId));

    // An edit in progress points at its line by position, so it has to follow
    // the lines that moved up — or end, if its own line was the one removed.
    if (editingLine) {
      if (editingLine.index === index) {
        setEditingLine(null);
        setViewState("search");
      } else if (editingLine.index > index) {
        setEditingLine({ ...editingLine, index: editingLine.index - 1 });
      }
    }

    toast.success("Item removed from invoice");
  };

  // Mirrors the tax invoice grid, so the line reads the same here as it does on
  // the summary the user saves.
  const tableColumns = useMemo<ColumnDef<any, any>[]>(() => [
    { accessorKey: 'id', header: 'Sl. No.', cell: (info) => info.row.index + 1 },
    { accessorKey: 'brandName', header: 'Brand Name', cell: (info) => info.getValue() || '-' },
    { accessorKey: 'purchaseQuantity', header: 'QTY', cell: (info) => Number(info.getValue() || 0) },
    { accessorKey: 'freeQty', header: 'Free', cell: (info) => Number(info.getValue() || 0) },
    { accessorKey: 'variant', header: 'Variant', cell: (info) => info.getValue() || '-' },
    { accessorKey: 'productName', header: 'Product Name', cell: (info) => <span className="font-bold text-pneutral-900">{info.getValue() || info.row.original.productId}</span> },
    { accessorKey: 'hsnCode', header: 'HSN', cell: (info) => info.getValue() || '-' },
    { accessorKey: 'batchNumber', header: 'Batch', cell: (info) => info.getValue() || info.row.original.batchId },
    { accessorKey: 'expiryDate', header: 'Expiry', cell: (info) => formatMonthYear(info.getValue()) },
    { accessorKey: 'mrp', header: 'MRP', cell: (info) => Number(info.getValue() || 0).toFixed(2) },
    // What the line is worth before tax — the supplier's rate by the quantity.
    {
      id: 'value',
      header: 'VALUE',
      cell: (info) => Number(info.row.original.grossAmount || 0).toFixed(2),
    },
    { accessorKey: 'discountPercentage', header: 'DIS%', cell: (info) => Number(info.getValue() || 0).toFixed(2) },
    { accessorKey: 'gstPercentage', header: 'GST%', cell: (info) => Number(info.getValue() || 0).toFixed(2) },
    { accessorKey: 'netAmount', header: 'Amount (₹)', cell: (info) => <span className="font-semibold text-secondary-700">{Number(info.getValue() || 0).toFixed(2)}</span> },
    // The line's product is still editable while the invoice is unsaved: the
    // product was created the moment it was added, so a correction goes to
    // PUT /product/{id} rather than waiting for the purchase to be saved.
    {
      id: 'actions',
      header: 'Action',
      cell: (info) => (
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => handleEditLine(info.row.index)}
            aria-label="Edit item details"
            title="Edit item details"
            className="flex h-8 w-8 items-center justify-center rounded-md transition-colors hover:bg-secondary-50"
          >
            <Image
              src="/UserManagement/EditIcon.svg"
              alt="Edit"
              width={16}
              height={16}
            />
          </button>
          {/* Removes the line from the invoice only — confirmed first. */}
          <button
            type="button"
            onClick={() => setPendingDeleteIndex(info.row.index)}
            aria-label="Remove item"
            title="Remove item"
            className="flex h-8 w-8 items-center justify-center rounded-md transition-colors hover:bg-warning-50"
          >
            <Image
              src="/Billing/delete.svg"
              alt="Remove"
              width={16}
              height={16}
            />
          </button>
        </div>
      ),
    },
  ], [handleEditLine]);

  // The search is sent to the server once typing pauses.
  const debouncedProductQuery = useDebouncedValue(searchQuery.trim());
  const isLoadingProducts = settledProductQuery !== debouncedProductQuery;

  // First page of the product master for the current search, fetched whenever
  // the dropdown opens or the (debounced) search changes. Searched on the server
  // by product name, brand name or product id; highest stock first.
  useEffect(() => {
    if (!showDropdown) return;

    const requestId = ++productRequestRef.current;

    getOrganizationProductStockSummaryPage({
      page: 0,
      size: PRODUCT_PAGE_SIZE,
      search: debouncedProductQuery,
    })
      .then((res) => {
        if (requestId !== productRequestRef.current) return;
        setProductRows((res.data ?? []).map(toProductStockRow));
        setProductTotal(res.count ?? 0);
        setProductPage(0);
      })
      .catch((err) => {
        if (requestId !== productRequestRef.current) return;
        // The dropdown falls back to "No matching products".
        console.error("Failed to load products:", err);
        setProductRows([]);
        setProductTotal(0);
      })
      .finally(() => {
        if (requestId === productRequestRef.current) {
          setSettledProductQuery(debouncedProductQuery);
        }
      });
  }, [showDropdown, debouncedProductQuery]);

  // Next page for the same search, appended below the rows already shown.
  const loadMoreProducts = useCallback(() => {
    if (isLoadingProducts || isLoadingMoreProducts || productRows.length >= productTotal) return;

    const requestId = productRequestRef.current;
    const nextPage = productPage + 1;
    setIsLoadingMoreProducts(true);

    getOrganizationProductStockSummaryPage({
      page: nextPage,
      size: PRODUCT_PAGE_SIZE,
      search: debouncedProductQuery,
    })
      .then((res) => {
        // A new search started meanwhile — its first page replaces these rows.
        if (requestId !== productRequestRef.current) return;
        const next = (res.data ?? []).map(toProductStockRow);
        setProductRows((prev) => {
          const seen = new Set(prev.map((row) => row.productId));
          return [...prev, ...next.filter((row) => !seen.has(row.productId))];
        });
        setProductTotal(res.count ?? 0);
        setProductPage(nextPage);
      })
      .catch((err) => console.error("Failed to load more products:", err))
      .finally(() => setIsLoadingMoreProducts(false));
  }, [
    isLoadingProducts,
    isLoadingMoreProducts,
    productRows.length,
    productTotal,
    productPage,
    debouncedProductQuery,
  ]);

  // Scrolling near the bottom of the dropdown loads the next set of products.
  const handleProductListScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - PRODUCT_SCROLL_THRESHOLD_PX) {
      loadMoreProducts();
    }
  };

  const dropdownRows = productRows;
  const hasMoreProducts = productRows.length < productTotal;

  /**
   * The steps this wizard run actually shows: all three when onboarding, and
   * only what the line may change when editing.
   */
  const wizardTabs = editableTabs(editingLine);
  const showsProductStep = wizardTabs.includes("Product Details");
  const showsPackagingStep = wizardTabs.includes("Packaging & Order Details");

  // Each step must pass its own validation before the user can move forward.
  const validateTab = (tab: string): boolean => {
    switch (tab) {
      case "Product Details":
        return productDetailsRef.current?.validate() ?? false;
      case "Packaging & Order Details":
        return packagingDetailsRef.current?.validate() ?? false;
      case "Batch & Stock Details":
        return batchDetailsRef.current?.validate() ?? false;
      default:
        return true;
    }
  };

  const handleNext = async () => {
    // Each field already shows its own inline error — no need to also toast.
    if (!validateTab(activeTab)) {
      return;
    }

    // Leaving the Product Details step: confirm the product isn't already
    // onboarded for this organization before letting the user continue.
    if (activeTab === "Product Details") {
      const productData = productDetailsRef.current?.getFormData();
      const productName = productData?.productName?.trim();
      // While editing, the product under the wizard is itself on record, so the
      // check is only meaningful once the identity actually changes — run on
      // the values it was saved with, it would report the product as its own
      // duplicate and refuse to move on.
      const identityChanged =
        !isEditing ||
        (["productName", "brandName", "hsnCode"] as const).some(
          (field) =>
            String(productData?.[field] ?? "").trim() !==
            String(editingLine?.snapshot.productData?.[field] ?? "").trim()
        );
      if (productName && identityChanged) {
        try {
          setIsCheckingProduct(true);
          const result = await ProductService.checkProductExists(
            productName,
            productData?.brandName?.trim() || undefined,
            productData?.hsnCode?.trim() || undefined
          );
          if (result?.exists) {
            toast.error(
              result.message ||
                "A product with the same name, brand and HSN already exists for this organization"
            );
            return;
          }
        } catch (error) {
          toast.error("Could not verify the product. Please try again.");
          return;
        } finally {
          setIsCheckingProduct(false);
        }
      }
    }

    const currentIndex = wizardTabs.indexOf(activeTab);
    if (currentIndex < wizardTabs.length - 1) {
      setActiveTab(wizardTabs[currentIndex + 1]);
    }
  };

  const handleBack = () => {
    const currentIndex = wizardTabs.indexOf(activeTab);
    if (currentIndex > 0) {
      setActiveTab(wizardTabs[currentIndex - 1]);
    }
  };

  // Jumping via the tab strip is only allowed for steps already completed.
  const handleTabClick = (tab: string) => {
    const targetIndex = wizardTabs.indexOf(tab);
    const currentIndex = wizardTabs.indexOf(activeTab);

    if (targetIndex <= currentIndex) {
      setActiveTab(tab);
      return;
    }

    for (let i = currentIndex; i < targetIndex; i++) {
      if (!validateTab(wizardTabs[i])) {
        setActiveTab(wizardTabs[i]);
        return;
      }
    }
    setActiveTab(tab);
  };

  // Always open the wizard on step 1 with blank forms.
  const handleOpenAddProduct = () => {
    setEditingLine(null);
    setActiveTab(TABS[0]);
    setFormKey((key) => key + 1);
    setPackagingUnits({ purchaseUnit: "", smallestUnit: "", unitContains: "" });
    setViewState('add');
  };

  // Changing category (or medical-device sub-category) starts a different
  // product, so send the wizard back to step 1 with blank forms.
  const resetWizardToStart = () => {
    setActiveTab(TABS[0]);
    setFormKey((key) => key + 1);
    setPackagingUnits({ purchaseUnit: "", smallestUnit: "", unitContains: "" });
  };

  // True when any step form holds data the user would lose on a category switch.
  const hasEnteredData = (): boolean =>
    [
      productDetailsRef.current?.getFormData?.(),
      packagingDetailsRef.current?.getFormData?.(),
      batchDetailsRef.current?.getFormData?.(),
    ].some(hasMeaningfulValue);

  // Apply the switch and send the wizard back to step 1 with blank forms.
  const applySelection = (sel: PendingSelection) => {
    if (sel.type === "category") {
      setSelectedCategory(sel.id);
    } else {
      setSelectedSubCategory(sel.id);
    }
    resetWizardToStart();
  };

  // Switch immediately when nothing is entered; otherwise confirm first, since
  // changing category restarts the product from a blank step 1.
  const requestSelection = (sel: PendingSelection) => {
    const current = sel.type === "category" ? selectedCategory : selectedSubCategory;
    if (sel.id === current) return;

    // A product's category is fixed once it is onboarded — the attributes hang
    // off it, so PUT /product/{id} has no way to move it. Editing a line is
    // therefore locked to the category it was created under.
    if (isEditing) {
      toast.error(
        "A product's category can't be changed after it is created. Remove the item and add it again to use a different category."
      );
      return;
    }

    if (hasEnteredData()) {
      setPendingSelection(sel);
      return;
    }
    applySelection(sel);
  };

  const handleSelectCategory = (id: number) => {
    requestSelection({ type: "category", id });
  };

  const handleSelectSubCategory = (id: number) => {
    requestSelection({ type: "subCategory", id });
  };

  const handleConfirmSelection = () => {
    if (pendingSelection) applySelection(pendingSelection);
    setPendingSelection(null);
  };

  const handleCancel = () => {
    // Leaving the wizard ends the edit; the line keeps whatever is on the
    // server, which is what it already showed.
    setEditingLine(null);
    setViewState('search'); // Go back to search view instead of list page
  };

  // Existing product: skip the product step and go straight to package + batch.
  const handleAddStock = (row: ProductStockRow) => {
    setShowDropdown(false);
    setStockTarget(row);
    setViewState('addStock');
  };

  const handleSubmit = async () => {
    try {
      if (!validateTab(activeTab)) {
        toast.error("Please fill all mandatory fields before submitting");
        return;
      }

      // Warehouse Managers (and a Super Admin acting as one) have no pharmacy;
      // the backend derives the warehouse from the token / X-Warehouse-Id, so
      // only require a pharmacy for everyone else.
      if (!isWarehouseContext && !selectedPharmacy?.pharmacyId) {
        toast.error("Pharmacy ID is required");
        return;
      }

      setIsSubmitting(true);
      const productData = productDetailsRef.current?.getFormData();
      const packagingData = packagingDetailsRef.current?.getFormData();
      const batchData = batchDetailsRef.current?.getFormData();

      console.log("Collected Form Data:", { productData, packagingData, batchData });

      // Medical Devices (5) splits into Consumable (5) / Non-Consumable (6)
      const productCategoryId =
        selectedCategory === 5 ? selectedSubCategory : selectedCategory;

      // Construct Payload for /product/onboard
      const payload = {
        pharmacyId: selectedPharmacy?.pharmacyId || "",
        productCategoryId,
        productName: productData?.productName || "",
        brandName: productData?.brandName || "",
        gstPercentage: text(productData?.gst),
        hsnNo: productData?.hsnCode || "",
        packagingDetails: [
          {
            purchaseUnitContains: Number(packagingData?.eachStripContains || 0),
            // Unit names are implied by this master pairing id.
            purchaseSmallestUnitId: Number(packagingData?.purchaseSmallestUnitId || 0)
          }
        ],
        batchDetails: [
          {
            batchNumber: batchData?.batchNumber || "",
            manufacturingDate: batchData?.manufacturingDate || "",
            expiryDate: batchData?.expiryDate || "",
            purchaseUnit: batchData?.purchaseUnit || "",
            purchasePrice: Number(batchData?.purchasePricePerBox || 0),
            mrp: Number(batchData?.mrpPerBox || 0),
            sellingPrice: Number(batchData?.sellingPricePerBox || 0),
            purchasePricePerUnit: Number(batchData?.purchasePricePerSmallestUnit || 0),
            mrpPerUnit: Number(batchData?.mrpPerSmallestUnit || 0),
            sellingPricePerUnit: Number(batchData?.sellingPricePerSmallestUnit || 0),
            rackLocation: batchData?.rackLocation || "",
            minimumStockLevel: Number(batchData?.minimumStockLevel || 0),
            freeQuantity: Number(batchData?.freeQuantity || 0),
            freeUnit: batchData?.freeUnit || "",
            stockQuantity: Number(batchData?.purchaseQuantity || 0)
          }
        ],
        // Category specific attributes (productAttributeDrugs, ...Cosmetics, etc.)
        ...buildProductAttributes(productCategoryId, productData)
      };

      const response = await ProductService.onboardProduct(payload);
      
      const productId = response?.data?.productId || "";
      const batchId = response?.data?.batchDetails?.[0]?.batchId || "";
      const packagingId = response?.data?.packagingDetails?.[0]?.packagingId || "";

      if (!productId || !batchId) {
        console.warn("Warning: Missing productId or batchId from onboard response:", response?.data);
      }

      const snapshot: ProductFormSnapshot = { productData, packagingData, batchData };

      // Add to Purchase Store
      store.addPurchaseDetail({
        productId,
        batchId,
        packagingId,
        ...buildLineFields(snapshot),
      });

      // What the product was created from, so the line can be edited again
      // before the purchase is saved. Keyed by the very ids the edit will be
      // addressed to.
      onboardedLines.current.set(lineKey(productId, batchId), {
        productId,
        packagingId,
        batchId,
        productCategoryId,
        // The product itself was created here, so all of it stays editable.
        scope: "product",
        packagingCreated: true,
        batchCreated: true,
        snapshot,
      });

      setShowSuccessModal(true);
    } catch (error) {
      console.error("Submission failed:", error);
      toast.error(getApiErrorMessage(error, "Failed to onboard product"));
      // Onboarding usually fails on the product identity (duplicate name/brand/
      // HSN), so return to the first step and surface those inputs for editing.
      setActiveTab("Product Details");
      productDetailsRef.current?.validate?.();
    } finally {
      setIsSubmitting(false);
    }
  };

  /**
   * Saves an edit to a line already on the invoice.
   *
   * What it created exists from the moment the item was added, so this is a PUT
   * against it rather than a second create — and it carries only what the user
   * actually changed, plus the packaging and batch ids, so the backend edits
   * the rows the line points at instead of creating new ones beside them.
   *
   * A step outside this run is read from the snapshot rather than from its (now
   * unmounted) form, so it diffs as unchanged and nothing the line doesn't own
   * can reach the payload. Purchase quantity and free goods are likewise the
   * line's own, not the product's: they never reach the PUT, they just re-cost
   * the line here. The purchase is still created from the store when the
   * invoice is saved.
   */
  const handleUpdate = async () => {
    if (!editingLine) return;

    try {
      if (!validateTab(activeTab)) {
        toast.error("Please fill all mandatory fields before saving");
        return;
      }

      setIsSubmitting(true);

      // Nothing on the server is this line's to change — the batch it books
      // against was already there. Only how much is being bought moves, and
      // that lives on the purchase, which is saved with the invoice.
      if (editingLine.scope === "quantities") {
        const after: ProductFormSnapshot = {
          productData: undefined,
          packagingData: editingLine.snapshot.packagingData,
          batchData: batchDetailsRef.current?.getFormData(),
        };
        store.updatePurchaseDetail(
          editingLine.index,
          stockLineFields(after, editingLine.index)
        );
        // Re-opening the line has to show the quantities just booked, not the
        // ones it was first added with.
        onboardedLines.current.set(
          lineKey(editingLine.productId, editingLine.batchId),
          { ...editingLine, snapshot: after }
        );
        toast.success("Quantities updated");
        setEditingLine(null);
        setViewState("search");
        return;
      }

      const { snapshot } = editingLine;
      const after: ProductFormSnapshot = {
        productData: showsProductStep
          ? productDetailsRef.current?.getFormData()
          : snapshot.productData,
        packagingData: showsPackagingStep
          ? packagingDetailsRef.current?.getFormData()
          : snapshot.packagingData,
        batchData: batchDetailsRef.current?.getFormData(),
      };

      const { payload, hasChanges } = buildProductUpdatePayload(
        editingLine.productCategoryId,
        {
          // Belt and braces alongside the step not being rendered: a package
          // the product already had is not this line's to rewrite, so there is
          // no id to address an edit of it to.
          packagingId: editingLine.packagingCreated
            ? editingLine.packagingId
            : undefined,
          batchId: editingLine.batchId,
        },
        snapshot,
        after
      );

      // Purchase quantity and free goods never reach the PUT, so a quantity-only
      // edit has no product changes — but the line must still be re-costed, or
      // /purchase/create goes out with the quantities it was first added with.
      if (hasChanges) {
        await ProductService.updateProduct(editingLine.productId, payload);
      }

      // The line follows what was saved: batch, prices, quantities and the
      // figures they cost out to — and, where the product itself was edited,
      // its name too.
      store.updatePurchaseDetail(
        editingLine.index,
        editingLine.scope === "product"
          ? buildLineFields(after)
          : stockLineFields(after, editingLine.index)
      );

      // The edit is the new baseline, so editing the same line again diffs
      // against what was last saved rather than against the original.
      onboardedLines.current.set(
        lineKey(editingLine.productId, editingLine.batchId),
        { ...editingLine, snapshot: after }
      );

      toast.success(hasChanges ? "Product updated" : "Quantities updated");
      setEditingLine(null);
      setViewState("search");
    } catch (error) {
      console.error("Update failed:", error);
      toast.error(getApiErrorMessage(error, "Failed to update product"));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePurchaseSubmit = async (discount: number = 0): Promise<boolean> => {
    try {
      const storeState = usePurchaseStore.getState();
      
      let formattedInvoiceDate = storeState.invoiceDate;
      if (formattedInvoiceDate && !formattedInvoiceDate.includes('T')) {
        formattedInvoiceDate = `${formattedInvoiceDate}T00:00:00`;
      }

      // Same costing the summary screen showed: the discount is shared out
      // across the lines, so each line's GST is charged on its discounted value
      // and the line amounts add back up to the net payable.
      const totals = calculatePurchaseTotals(storeState.purchaseDetails, discount);


      if (storeState.purchaseDetails.some(item => !item.batchId || !item.productId)) {
        toast.error("Error: An item is missing its Batch ID or Product ID! Please refresh and re-add the product.");
        return false;
      }

      const payload = {
        pharmacyId: selectedPharmacy?.pharmacyId || "",
        // Optional; the backend derives destinationPharmacyId from the indent.
        stockIndentId: storeState.stockIndentId ?? null,
        destinationPharmacyId: storeState.destinationPharmacyId || null,
        supplierId: storeState.supplierId,
        supplierName: storeState.supplierName || "Default Supplier",
        // grnNo is intentionally omitted — the backend generates it.
        invoiceNo: storeState.invoiceNo,
        invoiceDate: formattedInvoiceDate,
        invoiceAmount: Number(storeState.invoiceAmount || 0),
        paymentType: storeState.paymentType,
        creditDays: storeState.creditDays,
        supplierPaymentStatus: "PENDING",
        totalGrossAmount: totals.grossAmount,
        totalDiscount: totals.discountAmount,
        totalGst: totals.gstAmount,
        totalNetAmount: totals.netAmount,
        purchaseDetails: storeState.purchaseDetails.map((item, idx) => ({
          productId: item.productId,
          productName: item.productName || item.productId,
          batchId: item.batchId,
          batchNumber: item.batchNumber || item.batchId,
          packagingId: item.packagingId || null,
          freeQuantity: Number(item.freeQty || 0),
          freeUnit: item.freeQtyUnit || "",
          purchaseQuantity: Number(item.purchaseQuantity || 0),
          // The invoice discount exactly as typed, repeated on every line —
          // not the line's proportional share used for costing below.
          discount: Number(totals.discountAmount.toFixed(2)),
          // The line's own gross stays undiscounted, so the discount only
          // surfaces in the header total and in the GST and amount below.
          grossAmount: totals.lines[idx].grossAmount,
          gst: totals.lines[idx].gstAmount,
          // The slab itself, in the same "5%"/"Exempted" text the GST master
          // uses — the amount above can't tell an exempt line apart from a
          // genuine 0% one.
          gstPercentage: item.isGstExempted
            ? "Exempted"
            : `${totals.lines[idx].gstPercentage}%`,
          netAmount: totals.lines[idx].netAmount
        }))
      };

      const response = await import('@/services/PurchaseService').then(m =>
        m.PurchaseService.createPurchase(payload)
      );

      // Keep the GRN the backend generated so the summary and the saved-invoice
      // popup can show it.
      const createdGrnNo = response?.data?.grnNo || response?.grnNo || "";
      if (createdGrnNo) {
        usePurchaseStore.getState().setPurchaseHeader({ grnNo: createdGrnNo });
      }

      toast.success("Purchase created successfully!");
      return true;
    } catch (error: any) {
      const respData = error?.response?.data;
      console.error("Error creating purchase (backend error):", respData || error);
      const errMsg = respData?.message || (typeof respData === 'string' ? respData : "Failed to save tax invoice");
      toast.error(String(errMsg || "Failed to save tax invoice"));
      return false;
    }
  };
  
  const handleGoToPurchase = () => {
    usePurchaseStore.getState().resetPurchase();
    if (onClose) {
      onClose();
    } else {
      window.location.href = "/dashboard/purchase";
    }
  };



  return (
    <div className="flex flex-col gap-4 w-full min-h-full">
      {/* Top Header */}
      <div className="flex flex-col gap-1 w-full mb-1">
        <h2 className="font-semibold text-[24px] text-pneutral-900 leading-[32px]">
          {isEditing && viewState === 'add'
            ? editingLine?.scope === "quantities"
              ? "Edit Purchase Quantity"
              : showsProductStep
                ? "Edit Item Details"
                : showsPackagingStep
                  ? "Edit Package & Batch Details"
                  : "Edit Batch Details"
            : viewState === 'search' || viewState === 'add'
              ? "Add Items to Invoice"
              : ""}
        </h2>
      </div>

      {viewState !== 'summary' && store.purchaseDetails.length > 0 && (
        // The DataTable brings its own rounded border, so the rows sit straight
        // on the page rather than inside a second card.
        <div className="flex flex-col gap-3 w-full mb-3">
          <DataTable columns={tableColumns} data={store.purchaseDetails} />
        </div>
      )}

      {viewState === 'summary' ? (
        <InvoiceSummary
          onCancel={() => setViewState('search')}
          onSubmit={handlePurchaseSubmit}
          onSuccessGoToPurchase={handleGoToPurchase}
        />
      ) : viewState === 'addStock' && stockTarget ? (
        <AddStockToProduct
          productId={stockTarget.productId}
          fallbackName={stockTarget.productName}
          // Only fires when the flow actually created a package or batch, so
          // the line's Edit button reaches exactly those.
          onLineCreated={(created) =>
            onboardedLines.current.set(
              lineKey(created.productId, created.batchId),
              created
            )
          }
          onCancel={() => {
            setStockTarget(null);
            setViewState('search');
          }}
          onAdded={() => {
            setStockTarget(null);
            setViewState('search');
            setShowSuccessModal(true);
          }}
        />
      ) : viewState === 'search' ? (
        <>
          <div className="flex w-full items-center gap-4 relative">
            {/* Search Bar Container */}
            <div className="relative flex-1">
              <div className="flex items-center w-full h-[56px] bg-[#FFFFFF] rounded-lg border-[2.5px] border-[#E1E1E1] px-4 gap-4 shadow-sm focus-within:border-primary-500">
                <Image
                  src="/BusinessSetup/SearchIcon.svg"
                  alt="Search"
                  width={24}
                  height={24}
                  className="shrink-0"
                />
                <input
                  type="text"
                  placeholder="Search product by name, generic, code..."
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setShowDropdown(e.target.value.length > 0);
                  }}
                  className="flex-1 bg-transparent outline-none text-pneutral-900 text-[14px]"
                />
                <Image
                  src="/ProductManagement/ScanIcon.svg"
                  alt="Scan"
                  width={24}
                  height={24}
                  className="shrink-0 cursor-pointer"
                />
              </div>

              {/* Search Dropdown */}
              {showDropdown && (
                <div className="absolute top-[60px] left-0 w-full bg-white rounded-lg border border-pneutral-200 shadow-[0px_4px_12px_rgba(0,0,0,0.1)] z-50 overflow-hidden flex flex-col">
                  {/* Header Row */}
                  <div className="flex w-full bg-[#EAEAE9] text-[14px] font-semibold text-pneutral-900 h-[72px]">
                    <div className="flex-1 border-r border-b border-pneutral-200 p-[16px_8px] flex items-center justify-center">Product Name</div>
                    <div className="flex-1 border-r border-b border-pneutral-200 p-[16px_8px] flex items-center justify-center">Shelf Life</div>
                    <div className="flex-1 border-r border-b border-pneutral-200 p-[16px_8px] flex items-center justify-center">Stock(Units)</div>
                    <div className="flex-1 border-b border-pneutral-200 p-[16px_8px] flex items-center justify-center">Action</div>
                  </div>
                  {/* Matches from the product master, PRODUCT_PAGE_SIZE at a
                      time; scrolling to the bottom loads the next set. */}
                  {isLoadingProducts ? (
                    <div className="flex items-center justify-center h-[68px] text-[14px] text-pneutral-500">
                      Loading products…
                    </div>
                  ) : dropdownRows.length === 0 ? (
                    <div className="flex items-center justify-center h-[68px] text-[14px] text-pneutral-500">
                      No matching products
                    </div>
                  ) : (
                    <div
                      className="max-h-[340px] overflow-y-auto"
                      onScroll={handleProductListScroll}
                    >
                    {dropdownRows.map((row) => (
                      <div key={row.productId} className="flex w-full bg-white text-[14px] font-normal text-pneutral-900 h-[68px] hover:bg-gray-50">
                        <div className="flex-1 border-r border-b border-pneutral-200 p-[16px_8px] flex flex-col items-center justify-center text-center">
                          <span className="font-semibold">{row.productName}</span>
                          <span className="text-[12px] text-pneutral-600">{row.productId}</span>
                        </div>
                        <div className="flex-1 border-r border-b border-pneutral-200 p-[16px_8px] flex items-center justify-center text-center">{formatShelfLife(row.nearestExpiryDate)}</div>
                        <div className="flex-1 border-r border-b border-pneutral-200 p-[16px_8px] flex items-center justify-center">{row.totalStock}</div>
                        <div className="flex-1 border-b border-pneutral-200 p-[16px_8px] flex items-center justify-center">
                          <button
                            onClick={() => handleAddStock(row)}
                            className="flex items-center justify-center bg-[#7D32FC] hover:bg-[#6823df] text-white rounded-[4px] px-[16px] h-[36px] min-w-[108px] w-[119px] max-h-[44px] transition-all duration-300 ease-out text-[14px] font-medium"
                          >
                            Add stock
                          </button>
                        </div>
                      </div>
                    ))}
                    {isLoadingMoreProducts && (
                      <div className="flex items-center justify-center h-[48px] text-[14px] text-pneutral-500">
                        Loading more products…
                      </div>
                    )}
                    {!isLoadingMoreProducts && !hasMoreProducts && productTotal > PRODUCT_PAGE_SIZE && (
                      <div className="flex items-center justify-center h-[40px] text-[12px] text-pneutral-500">
                        All {productTotal} products shown
                      </div>
                    )}
                    </div>
                  )}
                </div>
              )}
            </div>
            
            <button 
              onClick={handleOpenAddProduct}
              className="flex items-center justify-center gap-2 bg-[#9851f5] hover:bg-[#8645d9] text-white rounded-[8px] px-[16px] h-[48px] min-w-[108px] w-[141px] max-h-[52px] transition-all duration-300 ease-out text-[16px] font-medium leading-[20px] shrink-0"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 5v14M5 12h14" />
              </svg>
              Add Item
            </button>
          </div>

          {/* The step's footer: Back to the supplier details this invoice is
              being built against on the left, and the way out of the step on
              the right. Both live on one rule so the two exits read as a pair
              rather than the action floating loose against the grid. */}
          {(onBack || store.purchaseDetails.length > 0) && (
            <div className="flex justify-between items-center w-full mt-auto pt-4 border-t border-gray-100 pb-8">
              {onBack && (
                <Button variant="outline" onClick={onBack} className="w-[120px]">
                  Back
                </Button>
              )}

              {/* Only once something is on the invoice — there is no summary to
                  view before the first line is added.
                  ml-auto, not justify-end on the row: without a Back button it
                  still has to sit right, and justify-between would push a lone
                  child to the left. */}
              {store.purchaseDetails.length > 0 && (
                <Button
                  variant="primary"
                  onClick={() => setViewState('summary')}
                  // Twice the Back button's 120px, and the brand purple rather
                  // than the variant's secondary-700.
                  className="ml-auto w-[240px] bg-primary-800!"
                >
                  View Summary & Save Invoice
                </Button>
              )}
            </div>
          )}
        </>
      ) : (
        <>
          {/* Product Category Selection — only while the product's own details
              are in play. Editing stock booked on an existing product cannot
              touch them, so the picker would be a row of dead cards. */}
          {showsProductStep && (
          <div className="flex flex-col p-[16px] gap-[16px] w-full min-w-0 h-[194px] bg-white rounded-xl border-[0.89px] border-pneutral-200 overflow-hidden">
            <div className="flex flex-col gap-1">
              <h3 className="font-semibold text-[18px] text-[#1E1E1D] leading-[28px]">
                Select Product Category
              </h3>
              <p className="font-normal text-[16px] text-[#1E1E1D] leading-[24px]">
                {isEditing
                  ? "The category is fixed once a product is created, so it can't be changed here."
                  : "Choose the category that best describes your product."}
              </p>
            </div>
            <div className="w-full flex flex-nowrap overflow-x-auto gap-[16px] h-[90px] pb-2">
              {PRODUCT_CATEGORIES.map((cat) => {
                const isSelected = selectedCategory === cat.id;
                return (
                  <div
                    key={cat.id}
                    onClick={() => handleSelectCategory(cat.id)}
                    // While editing, the one the product was created under is
                    // still shown selected; the rest read as unavailable rather
                    // than inviting a click that can only be refused.
                    className={`shrink-0 flex items-center gap-[4px] p-[8px] h-[74px] rounded-[20px] border transition-all ${cat.width} ${
                      isSelected
                        ? "border-secondary-700 bg-secondary-50 shadow-[0px_4px_6px_-2px_#00000008,0px_12px_16px_-4px_#00000014]"
                        : "border-[#D5D5D4] bg-white hover:border-gray-400"
                    } ${
                      isEditing && !isSelected
                        ? "cursor-not-allowed opacity-50"
                        : "cursor-pointer"
                    }`}
                  >
                    <Image src={cat.iconPath} alt={cat.label} width={58} height={58} className="shrink-0 object-contain" />
                    <span className="text-[14px] font-semibold text-gray-800 whitespace-pre-line leading-tight">
                      {cat.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
          )}

          {/* Medical Device Sub-Category Selection */}
          {showsProductStep && selectedCategory === 5 && (
            <div className="flex flex-col p-[16px] gap-[16px] w-full min-w-0 h-[150px] bg-white rounded-xl border-[0.89px] border-pneutral-200 overflow-hidden">
              <div className="flex flex-col gap-1">
                <h3 className="font-semibold text-[18px] text-[#1E1E1D] leading-[28px]">
                  Select Medical Device and Equipment Sub Category
                </h3>
              </div>
              <div className="w-full flex gap-[16px] h-[60px]">
                <div
                  onClick={() => handleSelectSubCategory(5)}
                  className={`flex-1 flex items-center justify-center p-[8px] rounded-[12px] border transition-all ${
                    selectedSubCategory === 5
                      ? "border-secondary-700 bg-secondary-50 shadow-sm"
                      : "border-[#D5D5D4] bg-white hover:border-gray-400"
                  } ${
                    isEditing && selectedSubCategory !== 5
                      ? "cursor-not-allowed opacity-50"
                      : "cursor-pointer"
                  }`}
                >
                  <span className="text-[14px] font-semibold text-gray-800">
                    Consumable Medical Devices
                  </span>
                </div>
                <div
                  onClick={() => handleSelectSubCategory(6)}
                  className={`flex-1 flex items-center justify-center p-[8px] rounded-[12px] border transition-all ${
                    selectedSubCategory === 6
                      ? "border-secondary-700 bg-secondary-50 shadow-sm"
                      : "border-[#D5D5D4] bg-white hover:border-gray-400"
                  } ${
                    isEditing && selectedSubCategory !== 6
                      ? "cursor-not-allowed opacity-50"
                      : "cursor-pointer"
                  }`}
                >
                  <span className="text-[14px] font-semibold text-gray-800">
                    Non-Consumable Medical Devices
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Details Tabs */}
          <div className="flex items-center gap-4 w-full max-w-[600px] h-[46px] border-b border-gray-200 mt-2">
            {wizardTabs.map((tab) => (
              <button
                key={tab}
                onClick={() => handleTabClick(tab)}
                className={`h-full px-1 text-[14px] font-medium transition-colors relative ${
                  activeTab === tab
                    ? "text-secondary-700 font-semibold"
                    : "text-pneutral-500 hover:text-pneutral-700"
                }`}
              >
                {tab}
                {activeTab === tab && (
                  <span className="absolute bottom-0 left-0 w-full h-[2px] bg-secondary-700 rounded-t-md"></span>
                )}
              </button>
            ))}
          </div>

          {/* Every step in play stays mounted, inactive ones hidden, so refs and
              entered values survive tab switches. A step outside this run isn't
              rendered at all — its ref stays null, and handleUpdate reads the
              snapshot for it instead.
              Editing hands each form back the snapshot it was submitted from —
              the forms only read it on mount, which the formKey bump in
              handleEditLine is what triggers. */}
          {showsProductStep && (
          <div className={activeTab === "Product Details" ? "block w-full" : "hidden"}>
            <ProductDetails key={`product-${formKey}-${selectedCategory === 5 ? selectedSubCategory : selectedCategory}`} categoryId={selectedCategory === 5 ? selectedSubCategory : selectedCategory} ref={productDetailsRef} initialData={editingLine?.snapshot.productData} />
          </div>
          )}
          {showsPackagingStep && (
          <div className={activeTab === "Packaging & Order Details" ? "block w-full" : "hidden"}>
            <PackagingDetails
              key={`packaging-${formKey}-${selectedCategory === 5 ? selectedSubCategory : selectedCategory}`}
              categoryId={selectedCategory === 5 ? selectedSubCategory : selectedCategory}
              ref={packagingDetailsRef}
              onUnitsChange={setPackagingUnits}
              initialData={editingLine?.snapshot.packagingData}
            />
          </div>
          )}
          <div className={activeTab === "Batch & Stock Details" ? "block w-full" : "hidden"}>
            <BatchDetails
              key={`batch-${formKey}`}
              ref={batchDetailsRef}
              {...packagingUnits}
              productId={editingLine?.productId}
              packagingId={editingLine?.packagingId}
              initialData={editingLine?.snapshot.batchData}
              // An existing batch keeps its number, dates, prices and rack —
              // only the quantities booked against it are this line's.
              lockedBatch={editingLine?.scope === "quantities"}
            />
          </div>
          
          {/* Navigation Buttons */}
          <div className="flex justify-between items-center w-full mt-4 pt-4 border-t border-gray-100 pb-8">
            {/* On the first step Back leaves the wizard for the search view;
                after that it steps through the tabs. */}
            <div>
              <Button
                variant="outline"
                onClick={activeTab === wizardTabs[0] ? handleCancel : handleBack}
                className="w-[120px]"
              >
                Back
              </Button>
            </div>
            <div className="flex gap-4">
              <Button variant="outline" onClick={handleCancel} className="w-[120px]">
                Cancel
              </Button>
              {activeTab === wizardTabs[wizardTabs.length - 1] ? (
                // Editing saves the changes against the product that already
                // exists; onboarding creates it.
                <Button
                  variant="primary"
                  onClick={isEditing ? handleUpdate : handleSubmit}
                  className={isEditing ? "w-[150px]" : "w-[120px]"}
                  disabled={isSubmitting}
                >
                  {isSubmitting
                    ? isEditing ? 'Saving...' : 'Submitting...'
                    : isEditing ? 'Save Changes' : 'Submit'}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  onClick={handleNext}
                  className="w-[120px]"
                  disabled={isCheckingProduct}
                >
                  {isCheckingProduct ? 'Checking...' : 'Next'}
                </Button>
              )}
            </div>
          </div>
        </>
      )}

      <ConfirmDialog
        isOpen={pendingSelection !== null}
        title="Change product category?"
        message="Switching category will clear the details you've entered and restart from Step 1. Do you want to continue?"
        confirmLabel="Yes, start over"
        cancelLabel="Keep editing"
        destructive
        onConfirm={handleConfirmSelection}
        onCancel={() => setPendingSelection(null)}
      />

      <ConfirmDialog
        isOpen={pendingDeleteIndex !== null}
        title="Remove item?"
        message={`Remove ${
          (pendingDeleteIndex !== null &&
            store.purchaseDetails[pendingDeleteIndex]?.productName) ||
          "this item"
        } from the invoice? It won't be included when the purchase is saved.`}
        confirmLabel="Remove"
        cancelLabel="Keep"
        destructive
        onConfirm={() => {
          if (pendingDeleteIndex !== null) handleDeleteLine(pendingDeleteIndex);
          setPendingDeleteIndex(null);
        }}
        onCancel={() => setPendingDeleteIndex(null)}
      />

      <PurchaseSuccessModal
        isOpen={showSuccessModal}
        onClose={() => setShowSuccessModal(false)}
        onAddProduct={() => {
          setShowSuccessModal(false);
          setViewState('search');
        }}
        onViewSummary={() => {
          setShowSuccessModal(false);
          setViewState('summary');
        }}
        invoiceNo={usePurchaseStore.getState().invoiceNo}
        totalItems={usePurchaseStore.getState().purchaseDetails.length}
        totalPurchaseQty={usePurchaseStore.getState().purchaseDetails.reduce((sum, item) => sum + item.purchaseQuantity, 0)}
        totalFreeQty={usePurchaseStore.getState().purchaseDetails.reduce((sum, item) => sum + Number(item.freeQty || 0), 0)}
      />
    </div>
  );
};

export default AddProducts;
