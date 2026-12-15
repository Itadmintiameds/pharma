"use client";

import { Suspense, useMemo, useState, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Image from "next/image";
import { CalendarDays, Clipboard, Info, Search } from "lucide-react";
import { ColumnDef } from "@tanstack/react-table";
import Button from "@/app/components/common/Button";
import Input from "@/app/components/common/Input";
import Dropdown from "@/app/components/common/Dropdown";
import DataTable from "@/app/components/common/table/DataTable";
import { useModulePermissions } from "@/hooks/useModulePermissions";
import StockReturnType, { type StockReturnSource } from "./components/StockReturnType";
import CreateStockReturn from "./components/CreateStockReturn";
import StockReturnReview from "./components/StockReturnReview";
import CreateDamagedStockReturn from "./components/CreateDamagedStockReturn";
import DamagedStockReturnReview from "./components/DamagedStockReturnReview";
import StockReturnView from "./components/StockReturnView";
import {
  damagedItemToLine,
  returnBaseQty,
  toPurchaseQty,
  type StockReturnDraft,
  type StockReturnLine,
} from "./stockReturnDraft";
import { getDamagedStockNotReturned } from "@/services/WarehouseDistributionService";
import { getUserOrganization } from "@/services/SetupBusinessService";
import { getWarehousesByOrganizationId } from "@/services/SetupWarehouseService";
import { useWarehouseStore } from "@/store/warehouseStore";

const LIST_PATH = "/dashboard/wearhouseStockReturn";

/** One row of the stock-return list — Figma node 3658:42265 ("SRL Table Card"). */
interface StockReturnRow {
  id: string;
  returnNo: string;
  returnType: StockReturnType;
  to: string;
  products: number;
  /** Purchase units, as the column header in the design says. */
  returnQty: number;
  /** Already formatted for display (dd-mm-yyyy). */
  returnDate: string;
  /** `yyyy-mm-dd`, kept for the date-range filter. */
  returnDateIso: string;
  status: StockReturnStatus;
}

type StockReturnType = "Pharmacy Inventory" | "Damaged – Inter-Store Transfer";

type StockReturnStatus = "Draft" | "Pending Receipt" | "Completed";

const RETURN_TYPES: StockReturnType[] = [
  "Pharmacy Inventory",
  "Damaged – Inter-Store Transfer",
];

const RETURN_STATUSES: StockReturnStatus[] = ["Draft", "Pending Receipt", "Completed"];

const STATUS_STYLES: Record<StockReturnStatus, string> = {
  // The project's "danger" tokens are this Figma file's yellow scale — matched
  // by hex, not by name.
  Draft: "bg-danger-50 border-danger-600 text-danger-600",
  "Pending Receipt": "bg-success-50 border-success-600 text-success-800",
  Completed: "bg-success-50 border-success-600 text-success-800",
};

// TODO: replace with the stock-return list endpoint once the backend has one.
const SAMPLE_RETURNS: StockReturnRow[] = [
  {
    id: "8",
    returnNo: "STR-2026-00008",
    returnType: "Pharmacy Inventory",
    to: "Central Warehouse",
    products: 3,
    returnQty: 95,
    returnDate: "08-09-2026",
    returnDateIso: "2026-09-08",
    status: "Draft",
  },
  {
    id: "7",
    returnNo: "STR-2026-00007",
    returnType: "Damaged – Inter-Store Transfer",
    to: "Central Warehouse",
    products: 1,
    returnQty: 15,
    returnDate: "05-09-2026",
    returnDateIso: "2026-09-05",
    status: "Pending Receipt",
  },
  {
    id: "6",
    returnNo: "STR-2026-00006",
    returnType: "Pharmacy Inventory",
    to: "Central Warehouse",
    products: 2,
    returnQty: 40,
    returnDate: "28-08-2026",
    returnDateIso: "2026-08-28",
    status: "Completed",
  },
  {
    id: "5",
    returnNo: "STR-2026-00005",
    returnType: "Pharmacy Inventory",
    to: "Central Warehouse",
    products: 1,
    returnQty: 10,
    returnDate: "20-08-2026",
    returnDateIso: "2026-08-20",
    status: "Completed",
  },
];

const StatusBadge = ({ status }: { status: StockReturnStatus }) => (
  <span
    className={`inline-flex items-center justify-center rounded-lg border px-sm py-1 text-label-l4 font-medium whitespace-nowrap ${STATUS_STYLES[status]}`}
  >
    {status}
  </span>
);

const buildColumns = (
  rowOffset: number,
  onView: (id: string) => void
): ColumnDef<StockReturnRow>[] => [
  {
    id: "slNo",
    header: "SL. NO.",
    cell: ({ row }) => rowOffset + row.index + 1,
  },
  {
    accessorKey: "returnNo",
    header: "STOCK RETURN NO.",
    cell: ({ row }) => (
      <span className="font-semibold text-primary-800 whitespace-nowrap">
        {row.original.returnNo}
      </span>
    ),
  },
  {
    accessorKey: "returnType",
    header: "STOCK RETURN TYPE",
    cell: ({ row }) => {
      const typeStr = row.original.returnType;
      if (typeStr === "Damaged – Inter-Store Transfer" || (typeStr && typeStr.includes("Damaged"))) {
        return (
          <div className="flex flex-col text-pneutral-900 leading-tight">
            <span>Damaged –</span>
            <span>Inter-Store Transfer</span>
          </div>
        );
      }
      return <span>{typeStr}</span>;
    },
  },
  {
    accessorKey: "to",
    header: "TO",
    cell: ({ row }) => <span className="whitespace-nowrap">{row.original.to}</span>,
  },
  {
    accessorKey: "products",
    header: "PRODUCTS",
    cell: ({ row }) => <span className="font-semibold">{row.original.products}</span>,
  },
  {
    accessorKey: "returnQty",
    header: "RETURN QTY (PURCHASE UNITS)",
    cell: ({ row }) => <span className="font-semibold">{row.original.returnQty}</span>,
  },
  {
    accessorKey: "returnDate",
    header: "DATE",
    cell: ({ row }) => (
      <span className="whitespace-nowrap">{row.original.returnDate}</span>
    ),
  },
  {
    accessorKey: "status",
    header: "STATUS",
    cell: ({ row }) => <StatusBadge status={row.original.status} />,
  },
  {
    id: "actions",
    header: "ACTION",
    cell: ({ row }) => (
      <button
        type="button"
        aria-label={`View ${row.original.returnNo}`}
        onClick={() => onView(row.original.id)}
        className="flex items-center"
      >
        <Image src="/Supplier/EyeIcon.svg" alt="" width={24} height={24} />
      </button>
    ),
  },
];

import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import {
  getWarehouseReturnPage,
  createWarehouseReturn,
  submitWarehouseReturn, 
  getWarehouseReturnById 
} from "@/services/WarehouseStockReturnService";
import { usePharmacyStore } from "@/store/pharmacyStore";
import { ProductService } from "@/services/ProductService";

const PAGE_SIZE = 10;

/**
 * The organization's Central Warehouse — where every stock return goes. Uses the
 * warehouses already loaded into the store when there are any, otherwise asks
 * the backend for the organization's warehouses.
 */
const resolveCentralWarehouseId = async (): Promise<string> => {
  const loaded = useWarehouseStore.getState().warehouses;
  if (loaded[0]?.warehouseId) return loaded[0].warehouseId;

  const org = await getUserOrganization();
  if (org?.organizationId) {
    const orgWarehouses = await getWarehousesByOrganizationId(org.organizationId);
    const id = orgWarehouses.find((w) => !!w.warehouseId)?.warehouseId;
    if (id) return id;
  }
  throw new Error("No Central Warehouse found for this organization.");
};

/**
 * Saved return details don't carry the transfer they came from, so match each
 * damaged line back to its damaged-not-returned row (same batch, preferring the
 * row whose damaged qty equals the return qty). That restores the transfer no.,
 * pack size and the row id the Create screen uses to hide already-added rows.
 * Lines with no match (e.g. already dispatched) are kept as they are.
 */
const withTransferOrigin = async (
  lines: StockReturnLine[],
  /** warehouseDistributionDetailsId per line (same order), when the backend returns it. */
  detailIds: (number | undefined)[],
  allBatches: any[]
): Promise<StockReturnLine[]> => {
  let candidates: StockReturnLine[] = [];
  try {
    const items = await getDamagedStockNotReturned();
    candidates = items.map((item) => damagedItemToLine(item, allBatches));
  } catch (err) {
    console.error("Failed to fetch damaged stock for draft", err);
    return lines;
  }

  const used = new Set<string>();
  return lines.map((line, index) => {
    const base = returnBaseQty(line);
    const detailId = detailIds[index];
    const exact =
      detailId != null
        ? candidates.find((c) => !used.has(c.id) && c.transfer?.distributionDetailsId === Number(detailId))
        : undefined;
    if (exact) {
      used.add(exact.id);
      return {
        ...exact,
        returnQty: String(toPurchaseQty(exact, base)),
        reason: line.reason || exact.reason,
      };
    }

    const sameBatch = candidates.filter(
      (c) =>
        !used.has(c.id) &&
        c.batchNo === line.batchNo &&
        (!line.productName || c.productName === line.productName)
    );
    const match =
      sameBatch.find((c) => (c.transfer?.damagedBase ?? 0) === base) ?? sameBatch[0];
    if (!match) return line;
    used.add(match.id);
    return {
      ...match,
      returnQty: String(toPurchaseQty(match, base)),
      reason: line.reason || match.reason,
    };
  });
};

const WarehouseStockReturnContent = () => {
  const router = useRouter();
  const searchParams = useSearchParams();
  const view = searchParams.get("view");
  const editId = searchParams.get("id");
  const { canCreate } = useModulePermissions("WAREHOUSE_STOCK_RETURN");

  const [search, setSearch] = useState("");
  const [returnType, setReturnTypeValue] = useState<string | number>("");
  const [status, setStatusValue] = useState<string | number>("");
  const [dateFrom, setDateFromValue] = useState("");
  const [dateTo, setDateToValue] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  // Only the page on screen; totalCount is every match on the server.
  const [returnsData, setReturnsData] = useState<StockReturnRow[]>([]);
  const [totalCount, setTotalCount] = useState(0);

  // The search goes to the server once typing pauses. When the applied term
  // changes, the page goes back to 1 in the same render, so only one request
  // goes out.
  const debouncedSearch = useDebouncedValue(search.trim());
  const [appliedSearch, setAppliedSearch] = useState("");
  if (debouncedSearch !== appliedSearch) {
    setAppliedSearch(debouncedSearch);
    setCurrentPage(1);
  }

  // The page stays mounted across ?view= changes, so refetch every time we land
  // back on the list — that is how a saved draft or a confirmed return shows up.
  // Search, type, status and dates are applied on the server.
  useEffect(() => {
    if (view) return;
    let active = true;
    const fetchReturns = async () => {
      try {
        const data = await getWarehouseReturnPage({
          page: currentPage - 1,
          size: PAGE_SIZE,
          search: appliedSearch,
          stockReturnType: returnType !== "" ? String(returnType) : undefined,
          // The list labels it "Completed"; the server's value is "Complete".
          status:
            status === ""
              ? undefined
              : status === "Completed"
                ? "Complete"
                : String(status),
          fromDate: dateFrom || undefined,
          toDate: dateTo || undefined,
        });
        if (!active) return;
        const mapped: StockReturnRow[] = (data.content ?? []).map((item: any) => {
          const date = item.stockReturnDate ? new Date(item.stockReturnDate) : new Date();
          const day = String(date.getDate()).padStart(2, "0");
          const month = String(date.getMonth() + 1).padStart(2, "0");
          const year = date.getFullYear();
          const isoDate = `${year}-${month}-${day}`;
          const formattedDate = `${day}-${month}-${year}`;
          
          let returnType: StockReturnType = "Pharmacy Inventory";
          if (
            item.stockReturnType === "Damaged – Inter-Store Transfer" ||
            item.stockReturnType === "DAMAGED" ||
            item.stockReturnType === "DAMAGED_INTER_STORE" ||
            (item.stockReturnType && item.stockReturnType.toLowerCase().includes("damaged"))
          ) {
            returnType = "Damaged – Inter-Store Transfer";
          } else if (item.stockReturnType) {
            returnType = item.stockReturnType as StockReturnType;
          }
          
          let status: StockReturnStatus = "Draft";
          if (
            item.stockReturnStatus === "Pending Receipt" ||
            item.stockReturnStatus === "PENDING_RECEIPT"
          ) {
            status = "Pending Receipt";
          }
          if (
            item.stockReturnStatus === "Complete" ||
            item.stockReturnStatus === "Completed" ||
            item.stockReturnStatus === "COMPLETED"
          ) {
            status = "Completed";
          }

          return {
            id: String(item.warehouseReturnId),
            returnNo: item.stockReturnNo || "N/A",
            returnType: returnType,
            to: item.toWarehouseName || "Central Warehouse",
            products: item.totalReturnProducts || 0,
            returnQty: item.totalReturnQuantity || 0,
            returnDate: formattedDate,
            returnDateIso: isoDate,
            status: status,
          };
        });
        setReturnsData(mapped);
        setTotalCount(data.totalElements ?? 0);
      } catch (err) {
        if (!active) return;
        console.error("Failed to fetch warehouse returns", err);
      }
    };
    fetchReturns();
    return () => {
      active = false;
    };
  }, [view, currentPage, appliedSearch, returnType, status, dateFrom, dateTo]);

  // The return being built. Null until a return type is picked; kept while
  // moving between Create and Review so going back loses nothing.
  const [draft, setDraft] = useState<StockReturnDraft | null>(null);
  const [step, setStep] = useState<"items" | "review">("items");

  // Effect to load details for view or edit
  useEffect(() => {
    // Only drafts are rebuilt into an editable draft; view mode loads its own data.
    if (view === "edit" && editId && !draft) {
      const fetchDetails = async () => {
        try {
          const data: any = await getWarehouseReturnById(editId);
          let allBatches: any[] = [];
          try {
            const batchesResponse = await ProductService.getAllBatches();
            // API returns { data: [...], count, message }
            allBatches = batchesResponse?.data || batchesResponse || [];
          } catch (err) {
            console.error("Failed to fetch all batches", err);
          }
          
          const lines = (data.warehouseReturnDetails || []).map((d: any) => {
            let expiryDate = "";
            let availableBase = 0;
            let purchaseUnit = "";
            let smallestUnit = "";
            let packagingId = "";
            let unitContains = 1;

            if (d.batchId && allBatches.length > 0) {
              const batchInfo = allBatches.find((b: any) => String(b.batchId) === String(d.batchId));
              if (batchInfo) {
                expiryDate = batchInfo.expiryDate || "";
                purchaseUnit = batchInfo.purchaseUnit || "";
                smallestUnit = batchInfo.purchaseSmallestUnitName || "";
                packagingId = batchInfo.packagingId || "";
                if (Number(batchInfo.purchaseUnitContains) > 0) {
                  unitContains = Number(batchInfo.purchaseUnitContains);
                }
                availableBase = Number(batchInfo.totalStock) || 0;
              }
            }

            // The backend stores smallest units; the screens work in purchase units.
            const returnPurchaseQty = Number(
              ((Number(d.returnQuantity) || 0) / unitContains).toFixed(2)
            );

            return {
              id: String(d.warehouseReturnDetailId || Math.random()),
              productId: String(d.productId),
              productName: d.productName || "",
              batchId: String(d.batchId),
              batchNo: d.batchNumber || "",
              packagingId,
              expiryDate,
              purchaseUnit,
              smallestUnit,
              unitContains,
              availableBase,
              returnQty: String(returnPurchaseQty),
              reason: d.returnReason || "",
            };
          });

          const isDamagedType =
            data.stockReturnType === "DAMAGED" ||
            data.stockReturnType === "Damaged – Inter-Store Transfer" ||
            data.stockReturnType === "DAMAGED_INTER_STORE" ||
            (data.stockReturnType && data.stockReturnType.toLowerCase().includes("damaged"));

          setDraft({
            source: isDamagedType ? "DAMAGED_INTER_STORE" : "PHARMACY_INVENTORY",
            lines: isDamagedType
              ? await withTransferOrigin(
                  lines,
                  (data.warehouseReturnDetails || []).map(
                    (d: any) => d.warehouseDistributionDetailsId
                  ),
                  allBatches
                )
              : lines,
          });
          setStep("items");
        } catch (err) {
          console.error("Failed to fetch warehouse return details", err);
        }
      };
      fetchDetails();
    }
  }, [view, editId, draft]);

  // Narrowing the list can leave the viewer on a page that no longer exists,
  // so every filter change goes back to the first one.
  const resettingPage =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setCurrentPage(1);
    };
  const setReturnType = resettingPage(setReturnTypeValue);
  const setStatus = resettingPage(setStatusValue);
  const setDateFrom = resettingPage(setDateFromValue);
  const setDateTo = resettingPage(setDateToValue);

  const typeOptions = useMemo(
    () => RETURN_TYPES.map((type) => ({ label: type, value: type })),
    []
  );

  const statusOptions = useMemo(
    () => RETURN_STATUSES.map((value) => ({ label: value, value })),
    []
  );

  const rowOffset = (currentPage - 1) * PAGE_SIZE;

  // Every Create starts fresh, whatever a previous visit left behind.
  const handleCreate = () => {
    setDraft(null);
    router.push(`${LIST_PATH}?view=add`);
  };
  // Drafts reopen in the edit flow; Pending Receipt / Completed open read-only.
  const handleView = (id: string) => {
    const returnRow = returnsData.find(r => r.id === id);
    if (!returnRow) return;
    setDraft(null);
    if (returnRow.status === "Draft") {
      router.push(`${LIST_PATH}?view=edit&id=${id}`);
    } else {
      router.push(`${LIST_PATH}?view=view&id=${id}`);
    }
  };

  const handleSelectSource = (source: StockReturnSource) => {
    setDraft({ source, lines: [] });
    setStep("items");
  };

  const buildPayload = (status: "DRAFT" | "PENDING_RECEIPT", toWarehouseId: string) => {
    if (!draft) return null;
    const pharmacy = usePharmacyStore.getState().selectedPharmacy;
    
    let totalReturnQuantity = 0;
    const details = draft.lines.map((line) => {
      const rq = Number(line.returnQty) || 0;
      totalReturnQuantity += rq;
      return {
        productId: line.productId,
        productName: line.productName,
        batchId: line.batchId,
        batchNumber: line.batchNo,
        // Damaged lines only — undefined is dropped from the JSON for pharmacy lines.
        warehouseDistributionDetailsId: line.transfer?.distributionDetailsId,
        // Sent in smallest units: 1 Strip (10) → 10.
        returnQuantity: returnBaseQty(line),
        dispatchQuantity: 0,
        receivedQuantity: 0,
        notReceivedQuantity: 0,
        returnReason: line.reason,
      };
    });

    return {
      fromPharmacyId: pharmacy?.pharmacyId || "",
      toWarehouseId,
      stockReturnType: draft.source === "DAMAGED_INTER_STORE" ? "Damaged – Inter-Store Transfer" : "Pharmacy Inventory",
      stockReturnStatus: status,
      totalReturnProducts: draft.lines.length,
      totalReturnQuantity: totalReturnQuantity,
      totalReceivedQuantity: 0,
      totalNotReceivedQuantity: 0,
      isDelete: false,
      warehouseReturnDetails: details,
    };
  };

  const handleSaveDraft = async () => {
    if (view === "edit" && editId && draft) {
      const payload = {
        stockReturnStatus: "DRAFT",
        warehouseReturnDetails: draft.lines.map((line) => ({
          productId: line.productId,
          productName: line.productName,
          batchId: line.batchId,
          batchNumber: line.batchNo,
          warehouseDistributionDetailsId: line.transfer?.distributionDetailsId,
          returnQuantity: returnBaseQty(line),
          returnReason: line.reason,
        })),
        totalReturnProducts: draft.lines.length,
        totalReturnQuantity: draft.lines.reduce((sum, line) => sum + (Number(line.returnQty) || 0), 0),
      };
      try {
        await submitWarehouseReturn(editId, payload);
        setDraft(null);
        router.push(LIST_PATH);
      } catch (err) {
        console.error("Failed to update draft", err);
      }
    } else {
      try {
        const payload = buildPayload("DRAFT", await resolveCentralWarehouseId());
        if (!payload) return;
        await createWarehouseReturn(payload as any);
        setDraft(null);
        router.push(LIST_PATH);
      } catch (err) {
        console.error("Failed to save draft", err);
      }
    }
  };

  const handleConfirm = async () => {
    if (view === "edit" && editId && draft) {
      const payload = {
        stockReturnStatus: "PENDING_RECEIPT",
        warehouseReturnDetails: draft.lines.map((line) => ({
          productId: line.productId,
          productName: line.productName,
          batchId: line.batchId,
          batchNumber: line.batchNo,
          warehouseDistributionDetailsId: line.transfer?.distributionDetailsId,
          returnQuantity: returnBaseQty(line),
          returnReason: line.reason,
        })),
        totalReturnProducts: draft.lines.length,
        totalReturnQuantity: draft.lines.reduce((sum, line) => sum + (Number(line.returnQty) || 0), 0),
      };
      try {
        await submitWarehouseReturn(editId, payload);
        setDraft(null);
        router.push(LIST_PATH);
      } catch (err) {
        console.error("Failed to submit", err);
      }
    } else {
      try {
        const payload = buildPayload("PENDING_RECEIPT", await resolveCentralWarehouseId());
        if (!payload) return;
        await createWarehouseReturn(payload as any);
        setDraft(null);
        router.push(LIST_PATH);
      } catch (err) {
        console.error("Failed to confirm", err);
      }
    }
  };

  if (view === "view" && editId) {
    return <StockReturnView id={editId} onClose={() => router.push(LIST_PATH)} />;
  }

  if (view === "add" || view === "edit") {
    if (!draft) {
      // If we are in view or edit mode but the effect hasn't loaded the draft yet, show nothing or a loader
      if (view !== "add") return null;

      return (
        <StockReturnType
          onSelect={handleSelectSource}
          onBack={() => router.push(LIST_PATH)}
        />
      );
    }

    // Each return type has its own pair of screens; they share the draft.
    const isDamaged = draft.source === "DAMAGED_INTER_STORE";
    const Review = isDamaged ? DamagedStockReturnReview : StockReturnReview;
    const Create = isDamaged ? CreateDamagedStockReturn : CreateStockReturn;

    if (step === "review") {
      return (
        <Review
          draft={draft}
          onBack={() => setStep("items")}
          onSaveDraft={handleSaveDraft}
          onConfirm={handleConfirm}
        />
      );
    }

    return (
      <Create
        draft={draft}
        onChange={(lines) => setDraft({ ...draft, lines })}
        onBack={() => setDraft(null)}
        onSaveDraft={handleSaveDraft}
        onReview={() => setStep("review")}
        onCancel={view === "edit" ? () => { setDraft(null); router.push(LIST_PATH); } : undefined}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-1">
          <p className="text-h5 font-semibold text-pneutral-900">Stock Return</p>
          <p className="text-label-l4 font-regular text-pneutral-500">
            View and manage stock returned from this Pharmacy/Store to the Central
            Warehouse.
          </p>
        </div>

        {canCreate && (
          <Button
            type="button"
            variant="primary"
            onClick={handleCreate}
            className="h-12! w-full! min-w-27 shrink-0 gap-2 rounded-lg bg-primary-800! px-4 text-label-l4! font-medium! text-pneutral-50! sm:w-auto!"
          >
            <Clipboard size={20} className="shrink-0" />
            Create Stock Return
          </Button>
        )}
      </div>

      <div className="flex w-full flex-col gap-sm sm:flex-row sm:items-start">
        <Input
          placeholder="Search by Stock Return No., Product or Batch..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          leftIcon={<Search size={20} className="text-pneutral-500" />}
          className="rounded-lg border-[1.5px]! border-sneutral-100!"
          containerClassName="flex-1"
        />

        <Dropdown
          options={typeOptions}
          value={returnType}
          onChange={setReturnType}
          placeholder="All Types"
          clearable
          className="w-full sm:w-40"
        />

        <Dropdown
          options={statusOptions}
          value={status}
          onChange={setStatus}
          placeholder="All Status"
          clearable
          className="w-full sm:w-40"
        />

        <div className="flex h-12 w-full shrink-0 items-center gap-sm rounded-lg border border-pneutral-300 bg-base-white px-sm sm:w-auto">
          <CalendarDays size={16} className="shrink-0 text-pneutral-500" />
          <input
            type="date"
            value={dateFrom}
            max={dateTo || undefined}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="From date"
            className="w-full min-w-0 flex-1 bg-transparent text-label-l4 font-regular text-pneutral-900 outline-none sm:w-auto"
          />
          <span className="shrink-0 text-label-l4 text-pneutral-500">–</span>
          <input
            type="date"
            value={dateTo}
            min={dateFrom || undefined}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="To date"
            className="w-full min-w-0 flex-1 bg-transparent text-label-l4 font-regular text-pneutral-900 outline-none sm:w-auto"
          />
        </div>
      </div>

      <div className="flex w-full flex-col gap-md overflow-x-auto rounded-2xl border border-pneutral-200 bg-base-white p-md">
        <DataTable
          columns={buildColumns(rowOffset, handleView)}
          data={returnsData}
          emptyState={
            <div className="flex h-40 items-center justify-center text-label-l4 text-pneutral-500">
              No stock returns found.
            </div>
          }
          pagination={{
            page: currentPage,
            pageSize: PAGE_SIZE,
            totalItems: totalCount,
            onPageChange: setCurrentPage,
          }}
        />
      </div>

      <div className="flex w-full items-start gap-sm rounded-2xl bg-secondary-100 p-md text-secondary-700">
        <Info size={18} className="mt-1 shrink-0" />
        <div className="flex flex-1 flex-col gap-1">
          <p className="text-label-l5 font-semibold">Note</p>
          <p className="text-p3 font-regular">
            • Stock is returned from this Pharmacy/Store to its Central Warehouse.
          </p>
          <p className="text-p3 font-regular">
            • A return stays Pending Receipt until the warehouse confirms it has
            received the stock.
          </p>
          <p className="text-p3 font-regular">
            • Click the eye icon to view the full details of a stock return.
          </p>
        </div>
      </div>
    </div>
  );
};

const WarehouseStockReturnPage = () => (
  <Suspense fallback={null}>
    <WarehouseStockReturnContent />
  </Suspense>
);

export default WarehouseStockReturnPage;
