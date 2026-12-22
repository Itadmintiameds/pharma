"use client";

import React, { useState, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import AddProducts from "./AddProducts";
import { buildLinesFromStockIndent } from "./stockIndentLines";
import Input from "@/app/components/common/Input";
import Dropdown, { DropdownOption } from "@/app/components/common/Dropdown";
import Image from "next/image";
import { CircleCheck, Plus } from "lucide-react";
import { usePurchaseStore } from "@/store/usePurchaseStore";
import { usePharmacyStore } from "@/store/pharmacyStore";
import { getAllSupplier } from "@/services/SupplierService";
import { PurchaseService } from "@/services/PurchaseService";
import { getAllStockIndents } from "@/services/StockIndentService";
import { SupplierData } from "@/types/SupplierData";
import type { StockIndent } from "@/types/StockIndentData";
import toast from "react-hot-toast";

interface GoodsReceiptProps {
  onClose?: () => void;
}

/** Where the goods-receipt form lives — used to return here after adding a supplier. */
const GOODS_RECEIPT_URL = "/dashboard/purchase?view=add";

const GoodsReceipt: React.FC<GoodsReceiptProps> = ({ onClose }) => {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    setPurchaseHeader,
    supplierId,
    supplierName: storeSupplierName,
    invoiceNo: storeInvoiceNo,
    invoiceDate: storeInvoiceDate,
    invoiceAmount: storeInvoiceAmount,
    paymentType: storePaymentType,
    creditDays: storeCreditDays,
    stockIndentId: storeStockIndentId,
  } = usePurchaseStore();
  const pharmacies = usePharmacyStore((s) => s.pharmacies);

  // Stock Indent (optional) — picking one fills the destination pharmacy.
  const [stockIndents, setStockIndents] = useState<StockIndent[]>([]);
  const [linkedStockIndentIds, setLinkedStockIndentIds] = useState<Set<number>>(new Set());
  const [isLoadingStockIndents, setIsLoadingStockIndents] = useState(false);
  // Opened from a Stock Indent's "Create Purchase" (?stockIndentId=…), that indent
  // starts selected; otherwise whatever the in-progress purchase already had.
  const stockIndentIdParam = Number(searchParams.get("stockIndentId")) || null;
  const [selectedStockIndentId, setSelectedStockIndentId] = useState<number | null>(
    storeStockIndentId ?? stockIndentIdParam
  );

  useEffect(() => {
    let active = true;
    const fetchStockIndents = async () => {
      try {
        setIsLoadingStockIndents(true);
        const [data, linkedIds] = await Promise.all([
          getAllStockIndents(),
          // A failure here shouldn't hide every indent — the backend still
          // refuses an already-linked one on create.
          PurchaseService.getLinkedStockIndentIds().catch(() => [] as number[]),
        ]);
        if (active) {
          setStockIndents(data);
          setLinkedStockIndentIds(new Set(linkedIds));
        }
      } catch (error) {
        console.error("Failed to load stock indents:", error);
      } finally {
        if (active) setIsLoadingStockIndents(false);
      }
    };
    fetchStockIndents();
    return () => {
      active = false;
    };
  }, []);

  const pharmacyNameOf = (pharmacyId?: string) =>
    pharmacies.find((p) => p.pharmacyId === pharmacyId)?.pharmacyName ?? "";

  // Only indents that still have quantities pending and no purchase yet —
  // completed/closed or already-linked ones can't be fulfilled by this one.
  const stockIndentOptions: DropdownOption[] = stockIndents
    .filter((si) => {
      const status = si.stockIndentStatus?.toUpperCase();
      return (
        si.stockIndentId != null &&
        !linkedStockIndentIds.has(si.stockIndentId) &&
        status !== "COMPLETED" &&
        status !== "CLOSED"
      );
    })
    .map((si) => {
      const indentNo = si.stockIndentNo || `SI${si.stockIndentId}`;
      const pharmacyName = pharmacyNameOf(si.fromPharmacyId);
      return {
        label: pharmacyName ? `${indentNo} – ${pharmacyName}` : indentNo,
        value: si.stockIndentId as number,
      };
    });

  const selectedStockIndent = stockIndents.find(
    (si) => si.stockIndentId === selectedStockIndentId
  );
  const destinationPharmacyName = selectedStockIndent
    ? pharmacyNameOf(selectedStockIndent.fromPharmacyId) || selectedStockIndent.fromPharmacyId || ""
    : "";

  const [showAddProducts, setShowAddProducts] = useState(false);
  // Open the next screen on the Invoice Summary (Stock Indent lines prefilled).
  const [openOnSummary, setOpenOnSummary] = useState(false);
  const [isBuildingLines, setIsBuildingLines] = useState(false);
  const [supplierName, setSupplierName] = useState(storeSupplierName || "");
  const [invoiceNo, setInvoiceNo] = useState(storeInvoiceNo || "");
  const [invoiceDate, setInvoiceDate] = useState(storeInvoiceDate || "");
  const [invoiceAmount, setInvoiceAmount] = useState(storeInvoiceAmount ? String(storeInvoiceAmount) : "");
  const [paymentType, setPaymentType] = useState<"" | "CASH" | "CREDIT">(storePaymentType || "");
  const [creditDays, setCreditDays] = useState(storeCreditDays ? String(storeCreditDays) : "");

  // Supplier Master states
  const [suppliers, setSuppliers] = useState<SupplierData[]>([]);
  const [selectedSupplierId, setSelectedSupplierId] = useState<number | null>(supplierId || null);
  const [isLoadingSuppliers, setIsLoadingSuppliers] = useState(false);

  const INVOICE_NO_MAX = 15;

  // Invoice numbers are alphanumeric with optional separators — a value made up
  // only of separators (e.g. "///") is not a valid invoice number.
  const hasAlphanumeric = (val: string) => /[A-Za-z0-9]/.test(val);

  /**
   * Keeps the field to a shape an invoice number can actually take:
   * alphanumerics plus the usual `-` and `/` separators, no other special
   * characters, no run of separators or spaces, and always starting on a
   * letter or a digit — so "///" or "   " can never be typed in at all.
   */
  const sanitizeInvoiceNo = (raw: string) =>
    raw
      .replace(/[^A-Za-z0-9/\- ]/g, "")
      // Two separators in a row (spaces included) collapse to the first.
      .replace(/([/\- ])[/\- ]+/g, "$1")
      // A leading separator would let the value open on a special character.
      .replace(/^[/\- ]+/, "")
      .slice(0, INVOICE_NO_MAX);

  /**
   * A supplier's invoice number has to be unique within a year, so the three
   * together are checked against the server as the number is typed.
   *
   * The year comes off the invoice date rather than being assumed to be the
   * current one, so the check waits until that date is set.
   */
  const invoiceYear = invoiceDate ? invoiceDate.slice(0, 4) : "";
  // A trailing separator is typed through, so the value sent is the tidied one.
  const cleanInvoiceNo = invoiceNo.replace(/[/\- ]+$/, "").trim();
  const canCheckInvoiceNo =
    !!selectedSupplierId &&
    !!invoiceYear &&
    cleanInvoiceNo.length > 0 &&
    hasAlphanumeric(cleanInvoiceNo);

  /**
   * The verdict is stored against the exact query it answers, and both flags
   * below are derived from it. That way a stale answer can never be read as
   * current, and nothing has to be cleared when the field changes — the key
   * simply stops matching.
   */
  const invoiceCheckKey = canCheckInvoiceNo
    ? `${selectedSupplierId}|${cleanInvoiceNo}|${invoiceYear}`
    : "";
  const [invoiceCheck, setInvoiceCheck] = useState<{
    key: string;
    // "unknown" when the request itself failed — not the same as free, and the
    // field must not claim availability it never established.
    status: "free" | "taken" | "unknown";
  } | null>(null);
  /** Set while handleNext re-checks, which the typing check cannot cover. */
  const [isVerifying, setIsVerifying] = useState(false);

  const isDuplicate =
    !!invoiceCheckKey &&
    invoiceCheck?.key === invoiceCheckKey &&
    invoiceCheck.status === "taken";
  const isAvailable =
    !!invoiceCheckKey &&
    invoiceCheck?.key === invoiceCheckKey &&
    invoiceCheck.status === "free";
  const isCheckingInvoiceNo =
    isVerifying || (!!invoiceCheckKey && invoiceCheck?.key !== invoiceCheckKey);

  useEffect(() => {
    if (!invoiceCheckKey) return;

    // Debounced so a five-character invoice number is one request, not five,
    // and cancelled on the way out so a slow reply cannot land after the field
    // has moved on.
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const exists = await PurchaseService.checkInvoiceExists(
          selectedSupplierId!,
          cleanInvoiceNo,
          invoiceYear
        );
        if (active)
          setInvoiceCheck({
            key: invoiceCheckKey,
            status: exists ? "taken" : "free",
          });
      } catch (error) {
        // A failed check must not read as "already exists", nor as available —
        // handleNext checks again and refuses to continue if that fails too.
        console.error("Could not check the invoice number", error);
        if (active) setInvoiceCheck({ key: invoiceCheckKey, status: "unknown" });
      }
    }, 400);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [invoiceCheckKey, selectedSupplierId, cleanInvoiceNo, invoiceYear]);

  const DUPLICATE_INVOICE_MESSAGE =
    "Invoice No. already exists for this supplier";

  const invoiceNoError = invoiceNo && !hasAlphanumeric(invoiceNo)
    ? "Invoice No. must contain letters or numbers"
    : isDuplicate
    ? DUPLICATE_INVOICE_MESSAGE
    : "";

  // Local (not UTC) date so "today" is always selectable regardless of timezone
  const today = (() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  })();

  useEffect(() => {
    // Set when we return here from the Add Supplier page — takes priority
    // over the store's supplierId so the just-created supplier is the one
    // reflected in the dropdown.
    const newSupplierId = searchParams.get("newSupplierId");

    const fetchSuppliers = async () => {
      try {
        setIsLoadingSuppliers(true);
        const data = await getAllSupplier();
        setSuppliers(data || []);

        const idToSelect = newSupplierId ? Number(newSupplierId) : supplierId;
        if (idToSelect && data && data.length > 0) {
          const matched = data.find((s) => s.supplierId === idToSelect);
          if (matched && matched.supplierId) {
            setSelectedSupplierId(matched.supplierId);
            setSupplierName(matched.supplierName);
          }
        }

        if (newSupplierId) {
          // Consumed — drop it from the URL so a refresh doesn't re-select it.
          router.replace(GOODS_RECEIPT_URL);
        }
      } catch (error) {
        console.error("Failed to load suppliers:", error);
      } finally {
        setIsLoadingSuppliers(false);
      }
    };
    fetchSuppliers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supplierId]);

  const supplierOptions: DropdownOption[] = suppliers
    .filter((s) => s.status !== "INACTIVE" && s.status !== "BLOCKED")
    .map((s) => ({
      label: s.supplierName,
      value: s.supplierId || "",
    }));

  const handleNext = async () => {
    if (!invoiceNo.trim()) {
      toast.error("Please enter Invoice No.");
      return;
    }
    if (!hasAlphanumeric(invoiceNo)) {
      toast.error("Invoice No. must contain letters or numbers");
      return;
    }
    if (!invoiceDate) {
      toast.error("Please select Invoice Date");
      return;
    }
    if (invoiceDate > today) {
      toast.error("Invoice Date cannot be in the future");
      return;
    }
    if (!invoiceAmount.trim()) {
      toast.error("Please enter Invoice Amount");
      return;
    }
    if (!(Number(invoiceAmount) > 0)) {
      toast.error("Invoice Amount must be greater than 0");
      return;
    }
    if (!paymentType) {
      toast.error("Please select Payment Type");
      return;
    }
    if (paymentType === "CREDIT" && !creditDays) {
      toast.error("Please enter Credit Days");
      return;
    }

    const finalSupplierId = selectedSupplierId;
    const finalSupplierName = supplierName;

    if (!finalSupplierId) {
      toast.error("Please select a supplier");
      return;
    }

    // Checked again here rather than trusting the field: the typing check is
    // debounced and may not have landed, it is skipped entirely for a supplier
    // created moments ago, and another till could have used the number since.
    // A failed check blocks — a duplicate invoice is worse than a retry.
    const year = invoiceDate.slice(0, 4);
    try {
      setIsVerifying(true);
      const exists = await PurchaseService.checkInvoiceExists(
        finalSupplierId!,
        cleanInvoiceNo,
        year
      );
      // Recorded against this exact query, so the field shows the same verdict.
      setInvoiceCheck({
        key: `${finalSupplierId}|${cleanInvoiceNo}|${year}`,
        status: exists ? "taken" : "free",
      });
      if (exists) {
        toast.error(DUPLICATE_INVOICE_MESSAGE);
        return;
      }
    } catch (error) {
      console.error("Could not check the invoice number", error);
      toast.error("Could not verify the Invoice No. Please try again.");
      return;
    } finally {
      setIsVerifying(false);
    }

    // Read before the header below overwrites the store's stockIndentId.
    const previous = usePurchaseStore.getState();

    setPurchaseHeader({
      stockIndentId: selectedStockIndentId,
      destinationPharmacyId: selectedStockIndent?.fromPharmacyId ?? "",
      supplierId: finalSupplierId!,
      supplierName: finalSupplierName,
      invoiceNo,
      invoiceDate,
      invoiceAmount: Number(invoiceAmount),
      paymentType,
      creditDays: creditDays ? Number(creditDays) : 0,
    });

    if (!selectedStockIndent) {
      setOpenOnSummary(false);
      setShowAddProducts(true);
      return;
    }

    // Linked to a Stock Indent: the invoice lines are the indent's requested
    // products, so the user goes straight to the Invoice Summary. Lines are
    // rebuilt only when there are none yet or the indent changed — stepping
    // back and forward again keeps any edits made to them.
    const needsLines =
      previous.purchaseDetails.length === 0 ||
      previous.stockIndentId !== selectedStockIndentId;

    if (!needsLines) {
      setOpenOnSummary(true);
      setShowAddProducts(true);
      return;
    }

    try {
      setIsBuildingLines(true);
      const { lines, skipped } = await buildLinesFromStockIndent(selectedStockIndent);

      setPurchaseHeader({
        purchaseDetails: lines,
        totalGrossAmount: lines.reduce((s, l) => s + l.grossAmount, 0),
        totalDiscount: 0,
        totalGst: lines.reduce((s, l) => s + l.gst, 0),
        totalNetAmount: lines.reduce((s, l) => s + l.netAmount, 0),
      });

      if (skipped.length) {
        // Not every product could be priced from a batch — open the item list
        // instead, so the missing ones can be added by hand.
        toast.error(
          `Add these manually: ${skipped
            .map((s) => `${s.productName} (${s.reason})`)
            .join(", ")}`,
          { duration: 6000 }
        );
        setOpenOnSummary(false);
      } else {
        setOpenOnSummary(lines.length > 0);
      }
      setShowAddProducts(true);
    } catch (error) {
      console.error("Failed to load stock indent products:", error);
      toast.error("Could not load the Stock Indent's products. Please try again.");
    } finally {
      setIsBuildingLines(false);
    }
  };

  if (showAddProducts) {
    // This component stays mounted, so stepping back restores the supplier
    // details exactly as they were typed.
    return (
      <AddProducts
        onClose={onClose}
        onBack={() => setShowAddProducts(false)}
        initialView={openOnSummary ? "summary" : "search"}
      />
    );
  }

  const paymentDueDate =
    invoiceDate && creditDays
      ? (() => {
          const due = new Date(invoiceDate);
          due.setDate(due.getDate() + Number(creditDays));

          return due.toLocaleDateString("en-GB", {
            day: "2-digit",
            month: "short",
            year: "numeric",
          });
        })()
      : "";
  return (
    <>
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1 text-pneutral-900">
          <div className="text-h4 font-semibold">Goods Receipt</div>
          <div className="text-p3 font-normal font-noto-sans">
            Add product from supplier invoice
          </div>
        </div>

        <div className="bg-white p-4 border border-pneutral-100 rounded-xl flex flex-col gap-4">
          {/* Stock Indent row — Figma 5294:45406 (none picked) / 5294:45762 (picked). */}
          <div className="flex flex-col md:flex-row gap-md items-start">
            <div className={`w-full ${selectedStockIndent ? "md:w-75" : "md:w-115"}`}>
              <Dropdown
                label="Stock Indent ID (Optional)"
                placeholder="Select Stock Indent ID"
                options={stockIndentOptions}
                value={selectedStockIndentId ?? ""}
                isLoading={isLoadingStockIndents}
                clearable
                onChange={(val) =>
                  setSelectedStockIndentId(val === "" || val == null ? null : Number(val))
                }
              />
            </div>

            {selectedStockIndent && (
              <div className="w-full md:w-75">
                <Input
                  label="Destination Pharmacy"
                  name="destinationPharmacy"
                  id="destinationPharmacy"
                  value={destinationPharmacyName}
                  readOnly
                  required
                  rightIcon={
                    <CircleCheck
                      aria-hidden
                      className="size-5 fill-success-700 text-white"
                    />
                  }
                />
              </div>
            )}
          </div>

          <p className="text-p2 font-normal text-pneutral-700">
            {selectedStockIndent
              ? "One Stock Indent can be linked to only one Purchase. Selecting a Stock Indent fills the destination pharmacy."
              : "Only Stock Indents with pending quantities and no completed Purchase are listed."}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 items-start">
            <Dropdown
              label="Supplier Name"
              placeholder="Select Supplier"
              required
              options={supplierOptions}
              value={selectedSupplierId || ""}
              isLoading={isLoadingSuppliers}
              onChange={(val) => {
                const id = Number(val);
                setSelectedSupplierId(id);
                const selected = suppliers.find((s) => s.supplierId === id);
                if (selected) setSupplierName(selected.supplierName);
              }}
              labelAction={
                <button
                  type="button"
                  onClick={() => {
                    // Persisted so it survives the round trip to the Add
                    // Supplier page and back — this step's fields aren't
                    // otherwise saved to the store until "Next" is clicked.
                    setPurchaseHeader({
                      stockIndentId: selectedStockIndentId,
                      destinationPharmacyId: selectedStockIndent?.fromPharmacyId ?? "",
                      supplierId: selectedSupplierId,
                      supplierName,
                      invoiceNo,
                      invoiceDate,
                      invoiceAmount: invoiceAmount ? Number(invoiceAmount) : 0,
                      paymentType,
                      creditDays: creditDays ? Number(creditDays) : 0,
                    });
                    router.push(
                      `/dashboard/suppliers?view=add&returnTo=${encodeURIComponent(GOODS_RECEIPT_URL)}`
                    );
                  }}
                  className="flex items-center gap-1 text-label-l4 font-medium text-secondary-700 hover:text-secondary-900 transition-colors"
                >
                  <Plus size={14} />
                  Add Supplier
                </button>
              }
            />

            <Input
              label="Invoice No."
              placeholder="INV-2507/16-001"
              type="text"
              name="invoiceNo"
              id="invoiceNo"
              value={invoiceNo}
              onChange={(e) => setInvoiceNo(sanitizeInvoiceNo(e.target.value))}
              // A trailing separator is fine to type through but not to keep.
              onBlur={() => setInvoiceNo((val) => val.replace(/[/\- ]+$/, ""))}
              maxLength={INVOICE_NO_MAX}
              error={invoiceNoError}
              hint={
                isCheckingInvoiceNo
                  ? "Checking availability…"
                  : isAvailable
                  ? "Invoice No. is available"
                  : undefined
              }
              required
            />

            <Input
              label="Invoice Date"
              type="date"
              name="invoiceDate"
              id="invoiceDate"
              value={invoiceDate}
              onChange={(e) => setInvoiceDate(e.target.value)}
              max={today}
              required
            />

            <Input
              label="Invoice Amount"
              placeholder="Enter Invoice Amount"
              type="number"
              name="invoiceAmount"
              id="invoiceAmount"
              min={0}
              step="0.01"
              value={invoiceAmount}
              onChange={(e) => setInvoiceAmount(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault();
              }}
              required
            />

            {/* GRN No. is generated by /purchase/create — not captured here. */}
          </div>
        </div>

        <div className="bg-white p-4 border border-pneutral-100 rounded-xl">
          <div className="text-label-l4 font-medium text-pneutral-900">
            Payment Type
            <span className="ml-2 text-warning-500 font-semibold text-label-l2">
              *
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
            {" "}
            <label
              className={`h-12 flex items-center justify-center gap-2 rounded-lg cursor-pointer transition-all border-2
    ${
      paymentType === "CASH"
        ? "border-secondary-600 "
        : "border-transparent bg-white"
    }`}
            >
              <input
                type="radio"
                name="paymentType"
                value="CASH"
                checked={paymentType === "CASH"}
                onChange={() => setPaymentType("CASH")}
                className="accent-secondary-600"
              />
              <span className="text-p4 font-medium">Cash</span>
            </label>
            <label
              className={`h-12 flex items-center justify-center gap-2 rounded-lg cursor-pointer transition-all border-2
    ${
      paymentType === "CREDIT"
        ? "border-secondary-600"
        : "border-transparent bg-white"
    }`}
            >
              <input
                type="radio"
                name="paymentType"
                value="CREDIT"
                checked={paymentType === "CREDIT"}
                onChange={() => setPaymentType("CREDIT")}
                className="accent-[#7D32FC]"
              />
              <span className="text-p4 font-medium">Credit</span>
            </label>
            {paymentType === "CREDIT" && (
              <Input
                label="Credit Days"
                placeholder="30 Days"
                type="number"
                name="creditDays"
                id="creditDays"
                value={creditDays}
                onChange={(e) => setCreditDays(e.target.value)}
                required
              />
            )}
          </div>
        </div>

        {paymentType === "CREDIT" && creditDays && invoiceDate && (
          <div className="h-19.5 p-4 flex items-center gap-4 border border-warning-600 rounded-[20px] bg-warning-50 text-warning-600">
            <Image
              src="/Purchase/InfoIcon.svg"
              alt="Edit"
              width={30}
              height={30}
              className="shrink-0"
            />

            <div className="flex flex-col">
              <div className="text-p4 font-bold font-noto-sans">
                Payment Due Date
              </div>
              <div className="text-p3 font-semibold font-noto-sans">
                {paymentDueDate}
                <span className="text-sm font-normal">
                  ({creditDays} days from invoice date)
                </span>
              </div>
            </div>
          </div>
        )}

        <div className="fixed bottom-6 right-6 flex gap-4">
          <button 
            onClick={() => {
              usePurchaseStore.getState().resetPurchase();
              if (onClose) onClose();
            }}
            className="w-27 h-9 rounded-lg bg-white border border-pneutral-50 shadow-[0_4px_12px_rgba(0,0,0,0.12)] active:shadow-md transition-all duration-200 text-label-l3 font-medium text-pneutral-900"
          >
            Cancel
          </button>
          <button
            className="w-27 h-9 text-label-l3 font-medium rounded-lg text-pneutral-50 bg-primary-800 disabled:opacity-50"
            onClick={handleNext}
            // A known duplicate is refused here rather than one screen later.
            disabled={isLoadingSuppliers || isCheckingInvoiceNo || isDuplicate || isBuildingLines}
          >
            {isCheckingInvoiceNo ? "Checking..." : isBuildingLines ? "Loading..." : "Next"}
          </button>
        </div>
      </div>
    </>
  );
};

export default GoodsReceipt;
