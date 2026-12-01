"use client";

/**
 * Sales & Billing landing page — the list of bills plus the entry point into
 * the POS flow. "+ Billing" walks through three screens in order:
 * Billing (cart) → BillingPayment → BillingPaymentInvoice.
 *
 * The step state lives here so going back from payment to the cart keeps
 * everything the cashier already typed.
 */

import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useModulePermissions } from "@/hooks/useModulePermissions";
import { ColumnDef } from "@tanstack/react-table";
import Image from "next/image";
import { Plus } from "lucide-react";
import { showToast } from "@/app/components/common/Toast";
import SearchInput from "@/app/components/common/SearchInput";
import DataTable from "@/app/components/common/table/DataTable";
import Billing from "./components/Billing";
import BillingPayment from "./components/BillingPayment";
import PaymentSummary from "./components/PaymentSummary";
import {
  BillLine,
  BillRecord,
  BillStatus,
  BillTotals,
  BillingRecord,
  CustomerInfo,
  PaymentDetails,
  PaymentMode,
} from "@/types/BillingData";
import {
  calculateBillTotals,
  formatAmount,
  type DiscountType,
} from "@/utils/billingTotals";
import { formatDate } from "@/utils/formatDate";
import { useCurrentUserName } from "@/app/dashboard/wearhouseStockReturn/useCurrentUserName";
import {
  buildBillingPayload,
  createBilling,
  getAllBillings,
  getBillingById,
  settleBillingPayment,
  uploadPrescription,
} from "@/services/BillingService";
import {
  getCurrentPharmacy,
  type CurrentPharmacy,
} from "@/services/PharmacyService";
import { returnedAmountOf } from "@/utils/salesReturnAmounts";
import {
  customerOf,
  loadSavedBill,
  outstandingOf,
  payableOf,
  pendingOf,
  savedTotals,
  toBillLines,
} from "./savedBill";

type Step = "list" | "billing" | "payment" | "invoice" | "settle";

const PAYMENT_MODE_LABELS: Record<PaymentMode, string> = {
  CASH: "Cash",
  CARD: "Card",
  UPI: "UPI",
  CREDIT: "Credit",
};

const STATUS_STYLES: Record<BillStatus, string> = {
  Paid: "border-success-600 bg-success-50 text-success-800",
  Pending: "border-warning-600 bg-warning-50 text-warning-600",
  Cancelled: "border-pneutral-300 bg-pneutral-100 text-pneutral-600",
};

/** A saved bill as the list needs it. */
const toBillRecord = (bill: BillingRecord): BillRecord => {
  const payment = bill.billingPayments?.[0];
  return {
    billId: bill.billingId,
    invoiceNo: bill.billNo,
    billDate: bill.createdAt?.split("T")[0] ?? "—",
    customerName: bill.customerName || "Walk-in Customer",
    mobileNo: bill.customerPhoneNo || "—",
    totalItems: bill.billingDetails?.length ?? 0,
    paymentMode: payment?.paymentMode ?? "CASH",
    // The bill carries the settled flag; the payments only carry balances.
    // Anything not fully PAID is still owed, so it reads as pending — unless
    // sales returns have taken off everything that was left to collect
    // (every product returned, or returns worth at least the pending amount).
    status:
      bill.paymentType === "PAID" ||
      bill.salesReturnStatus === "Returned" ||
      // Same figure the settle screen collects, so the two never disagree.
      (returnedAmountOf(bill) > 0 && outstandingOf(bill) <= 0)
        ? "Paid"
        : "Pending",
    netAmount: payableOf(bill),
  };
};

/**
 * The saved bills as the list shows them: newest first.
 *
 * Sorted on the raw record, before the map — BillRecord keeps only the date
 * half of the timestamp, so sorting after it would shuffle every bill rung up
 * today into an arbitrary order. billingId breaks the tie for rows sharing a
 * timestamp, or predating the field, since ids are issued in order.
 *
 * Copied first: sort mutates, and the array belongs to the caller.
 */
const toBillList = (records: BillingRecord[]): BillRecord[] =>
  [...records]
    .sort(
      (a, b) =>
        Date.parse(b.createdAt ?? "") - Date.parse(a.createdAt ?? "") ||
        b.billingId - a.billingId
    )
    .map(toBillRecord);

/** What the POS flow has collected so far. */
interface BillDraft {
  customer?: CustomerInfo;
  lines: BillLine[];
  /** The bill level discount as typed, with the unit it was typed in. */
  billDiscountValue: number;
  discountType: DiscountType;
  /** Why the discount was given; saved on the bill as discountReason. */
  discountReason?: string;
  /** userId, to re-select it on the billing screen. */
  authorizedBy?: string;
  /** Full name of the authorizer, as saved on the bill. */
  authorizedByName?: string;
  /** Set only for a saved bill: full name of the user who raised it. A new bill
   *  is billed by whoever is signed in. */
  billedBy?: string;
  payment?: PaymentDetails;
  /** Uploaded once the bill has an id. */
  prescriptionFile?: File | null;
  /** Set only for a saved bill: the prescription already on the record. */
  prescriptionUrl?: string | null;
  invoiceNo?: string;
  billDate?: string;
  /** Set only for a saved bill: the totals it was stored with, used as they are
   *  instead of recomputing them from the lines. */
  savedTotals?: BillTotals;
}

const EMPTY_DRAFT: BillDraft = {
  lines: [],
  billDiscountValue: 0,
  discountType: "PERCENTAGE",
};

/** Rows per page in the bill list. */
const PAGE_SIZE = 10;

const SalesBillingContent = () => {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Another screen (e.g. Sales Return Details) can link straight to a saved
  // bill's invoice view with ?billingId=, and name where Back should go with
  // ?returnTo= — only paths inside the dashboard are honoured.
  const linkedBillingId = searchParams.get("billingId");
  const returnToParam = searchParams.get("returnTo");
  const returnTo = returnToParam?.startsWith("/dashboard/") ? returnToParam : null;

  // CREATE starts a new bill; EXPORT covers the per-row invoice download.
  // Settling a pending bill is part of creating/collecting a sale, so it rides
  // on CREATE too. Viewing an invoice needs only VIEW, already guarded.
  const { canCreate, canExport } = useModulePermissions("SALES");
  const [step, setStep] = useState<Step>("list");
  const [search, setSearch] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [bills, setBills] = useState<BillRecord[]>([]);
  const [isLoadingBills, setIsLoadingBills] = useState(true);
  const [draft, setDraft] = useState<BillDraft>(EMPTY_DRAFT);
  /** The bill being settled, with what it still owes. */
  const [settling, setSettling] = useState<{
    bill: BillingRecord;
    pendingAmount: number;
    /** Set when sales returns brought the pending amount down. */
    returnAdjustment?: { returnedAmount: number; pendingBeforeReturns: number };
  } | null>(null);
  const [summaryMode, setSummaryMode] = useState<"create" | "view" | "download">("create");
  /** "Billed by" on a bill being raised now. */
  const currentUserName = useCurrentUserName("");
  /**
   * A saved bill being written to PDF. It never takes over the page — the copy
   * it is captured from renders off-screen, so the list stays interactive.
   */
  const [downloading, setDownloading] = useState<{
    draft: BillDraft;
    pharmacy: CurrentPharmacy | null;
  } | null>(null);

  /** Re-reads the list; also used after a bill is created. */
  const loadBills = async () => {
    try {
      const data = await getAllBillings();
      setBills(toBillList(data));
    } catch (err) {
      showToast.error(err instanceof Error ? err.message : "Failed to fetch bills.");
    } finally {
      setIsLoadingBills(false);
    }
  };

  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const data = await getAllBillings();
        if (active) setBills(toBillList(data));
      } catch (err) {
        showToast.error(err instanceof Error ? err.message : "Failed to fetch bills.");
      } finally {
        if (active) setIsLoadingBills(false);
      }
    };

    load();

    return () => {
      active = false;
    };
  }, []);

  /** Opens the payment screen against a pending bill's outstanding balance. */
  const openSettlePayment = async (billingId: number) => {
    try {
      const bill = await getBillingById(billingId);
      // Sales returns against the bill come off what is still owed; the
      // outstanding is in whole rupees, like the bill itself.
      const pendingBeforeReturns = pendingOf(bill);
      const returnedAmount = bill.returnedAmount ?? returnedAmountOf(bill);
      const pending = outstandingOf(bill);

      // Nothing to collect — opening the screen would only offer an amount of
      // zero, which no payment can clear.
      if (pending <= 0) {
        showToast.info(
          returnedAmount > 0
            ? "This bill has no pending amount — sales returns have covered it."
            : "This bill has no pending amount."
        );
        loadBills();
        return;
      }

      setSettling({
        bill,
        pendingAmount: pending,
        returnAdjustment:
          returnedAmount > 0 ? { returnedAmount, pendingBeforeReturns } : undefined,
      });
      setStep("settle");
    } catch (err) {
      showToast.error(
        err instanceof Error ? err.message : "Failed to fetch the bill."
      );
    }
  };

  /**
   * Pulls a saved bill and either opens it on the invoice screen, or — for a
   * download — hands it to a headless copy that writes the PDF while the list
   * stays where it is. A download is a file, not a screen to look at first.
   */
  const openSavedBill = async (
    billingId: number,
    mode: "view" | "download"
  ) => {
    // One at a time: a second click while a PDF is being written would replace
    // the bill under the copy that is mid-capture.
    if (mode === "download" && downloading) return;

    try {
      const saved = await loadSavedBill(billingId);

      const savedDraft: BillDraft = {
        customer: saved.customer,
        lines: saved.lines,
        // The stored totals, not a recompute of them.
        savedTotals: saved.totals,
        payment: saved.payment,
        invoiceNo: saved.invoiceNo,
        billDate: saved.billDate,
        discountReason: saved.discountReason,
        authorizedByName: saved.authorizedByName,
        billedBy: saved.billedBy,
        prescriptionUrl: saved.prescriptionUrl,
        // Saved lines already carry their share of the bill level discount.
        billDiscountValue: 0,
        discountType: "PERCENTAGE",
      };

      if (mode === "download") {
        // The header pharmacy is fetched here rather than inside the invoice:
        // the copy is captured as soon as it lays out, so a logo still loading
        // would simply be missing from the file.
        const pharmacy = await getCurrentPharmacy().catch((err) => {
          console.error("Unable to fetch current pharmacy for the invoice", err);
          return null;
        });
        setDownloading({ draft: savedDraft, pharmacy });
        return;
      }

      setDraft(savedDraft);
      setSummaryMode(mode);
      setStep("invoice");
    } catch (err) {
      showToast.error(err instanceof Error ? err.message : "Failed to fetch the bill.");
    }
  };

  // Open the linked bill's view once, when the page is reached with ?billingId=
  useEffect(() => {
    const billingId = Number(linkedBillingId);
    if (!linkedBillingId || !Number.isFinite(billingId)) return;
    // Run from a callback: openSavedBill sets state once the bill has loaded
    Promise.resolve().then(() => openSavedBill(billingId, "view"));
    // openSavedBill is recreated each render; only a new id should re-open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkedBillingId]);

  // A saved bill shows the totals it was stored with; a bill being built is
  // costed from its lines.
  const totals = useMemo(
    () =>
      draft.savedTotals ??
      calculateBillTotals(
        draft.lines,
        draft.billDiscountValue,
        draft.discountType
      ),
    [draft.savedTotals, draft.lines, draft.billDiscountValue, draft.discountType]
  );

  const filteredBills = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return bills;
    return bills.filter(
      (bill) =>
        bill.invoiceNo.toLowerCase().includes(query) ||
        bill.customerName.toLowerCase().includes(query) ||
        bill.mobileNo.includes(query)
    );
  }, [bills, search]);

  const pageBills = filteredBills.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  );

  const columns: ColumnDef<BillRecord>[] = [
    {
      header: "Sl. No.",
      // row.index counts within the page's slice, so page 2 would restart at 1
      // without the offset.
      cell: ({ row }) => (currentPage - 1) * PAGE_SIZE + row.index + 1,
    },
    {
      accessorKey: "billDate",
      header: "Bill Date",
      cell: ({ row }) => formatDate(row.original.billDate),
    },
    { accessorKey: "invoiceNo", header: "Invoice No" },
    {
      accessorKey: "customerName",
      header: "Customer",
      cell: ({ row }) => (
        <div className="flex flex-col text-left">
          <span className="text-label-l3 font-medium text-pneutral-900">
            {row.original.customerName}
          </span>
          <span className="text-p2 font-normal font-noto-sans text-pneutral-500">
            {row.original.mobileNo}
          </span>
        </div>
      ),
    },
    { accessorKey: "totalItems", header: "Items" },
    {
      accessorKey: "paymentMode",
      header: "Payment Mode",
      cell: ({ row }) => PAYMENT_MODE_LABELS[row.original.paymentMode],
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => {
        const isPending = row.original.status === "Pending";
        return (
          <button
            type="button"
            // A pending bill opens the payment screen to settle the balance —
            // taking payment is part of creating a sale, so CREATE gates it.
            disabled={!isPending || !canCreate}
            title={isPending ? "Settle this bill" : undefined}
            onClick={() => openSettlePayment(row.original.billId)}
            className={`inline-flex h-8 items-center justify-center rounded-full border px-3 text-label-l3 font-medium ${
              STATUS_STYLES[row.original.status]
            } ${
              isPending && canCreate
                ? "cursor-pointer hover:opacity-80 transition-opacity"
                : "cursor-default"
            }`}
          >
            {row.original.status}
          </button>
        );
      },
    },
    {
      accessorKey: "netAmount",
      header: "Amount (₹)",
      cell: ({ row }) => formatAmount(row.original.netAmount),
    },
    {
      header: "Action",
      cell: ({ row }) => (
        // Both actions are held while a PDF is being written: navigating to the
        // view screen would unmount the copy mid-capture, and a second download
        // would swap the bill under it.
        <div
          className={`flex justify-center gap-5 ${
            downloading ? "pointer-events-none opacity-50" : ""
          }`}
        >
          <button
            type="button"
            aria-label={`View invoice ${row.original.invoiceNo}`}
            title="View invoice"
            disabled={!!downloading}
            onClick={() => openSavedBill(row.original.billId, "view")}
          >
            <Image
              src="/Purchase/ViewIcon.svg"
              alt="View"
              width={25}
              height={19}
              className="shrink-0"
            />
          </button>

          {canExport && (
            <button
              type="button"
              aria-label={`Download invoice ${row.original.invoiceNo}`}
              title="Download invoice"
              disabled={!!downloading}
              onClick={() => openSavedBill(row.original.billId, "download")}
            >
              <Image
                src="/Purchase/DownloadIcon.svg"
                alt="Download"
                width={25}
                height={19}
                className="shrink-0"
              />
            </button>
          )}
        </div>
      ),
    },
  ];

  const startNewBill = () => {
    setDraft(EMPTY_DRAFT);
    setSummaryMode("create");
    setStep("billing");
  };

  if (step === "billing") {
    return (
      <Billing
        initialCustomer={draft.customer}
        initialLines={draft.lines}
        initialBillDiscount={draft.billDiscountValue}
        initialDiscountType={draft.discountType}
        initialDiscountReason={draft.discountReason}
        initialAuthorizedBy={draft.authorizedBy}
        onCancel={() => {
          setDraft(EMPTY_DRAFT);
          setStep("list");
        }}
        onProceedToPayment={({
          customer,
          lines,
          billDiscountValue,
          discountType,
          discountReason,
          authorizedBy,
          authorizedByName,
          prescriptionFile,
        }) => {
          setDraft((prev) => ({
            ...prev,
            customer,
            lines,
            billDiscountValue,
            discountType,
            discountReason,
            authorizedBy,
            authorizedByName,
            prescriptionFile,
          }));
          setStep("payment");
        }}
      />
    );
  }

  if (step === "payment" && draft.customer) {
    return (
      <BillingPayment
        customer={draft.customer}
        lines={draft.lines}
        totals={totals}
        onBack={() => setStep("billing")}
        onGenerateInvoice={(payment) => {
          // Nothing is saved yet — the invoice screen previews the bill and
          // saves it from there.
          setDraft((prev) => ({
            ...prev,
            payment,
            billDate: new Date().toISOString().split("T")[0],
          }));
          setSummaryMode("create");
          setStep("invoice");
        }}
      />
    );
  }

  if (step === "settle" && settling) {
    const bill = settling.bill;
    // Same as the invoice: the saved bill's own totals, not a recompute.
    const settleLines = toBillLines(bill);
    return (
      <BillingPayment
        mode="settle"
        billNo={bill.billNo}
        pendingAmount={settling.pendingAmount}
        returnAdjustment={settling.returnAdjustment}
        customer={customerOf(bill)}
        lines={settleLines}
        totals={savedTotals(bill, settleLines)}
        onBack={() => {
          setSettling(null);
          setStep("list");
        }}
        onGenerateInvoice={async (payment) => {
          try {
            await settleBillingPayment(bill.billingId, {
              paymentMode: payment.paymentMode,
              transactionId: payment.referenceNo || null,
              receivedAmount: payment.amountReceived,
            });
            showToast.success("Payment recorded.");
          } catch (err) {
            showToast.error(
              err instanceof Error ? err.message : "Failed to record the payment."
            );
            return;
          }

          setSettling(null);
          loadBills();
          setStep("list");
        }}
      />
    );
  }

  if (step === "invoice" && draft.customer && draft.payment) {
    return (
      <PaymentSummary
        invoiceNo={draft.invoiceNo ?? "—"}
        billDate={draft.billDate ?? "—"}
        customer={draft.customer}
        lines={draft.lines}
        totals={totals}
        payment={draft.payment}
        mode={summaryMode}
        prescriptionUrl={draft.prescriptionUrl}
        discountReason={draft.discountReason}
        discountAuthorizedBy={draft.authorizedByName}
        billedBy={draft.billedBy ?? currentUserName}
        onBack={() => {
          if (summaryMode === "view" && returnTo) {
            // Reached from another screen's link — go back there
            router.push(returnTo);
          } else if (summaryMode === "view" || summaryMode === "download") {
            setDraft(EMPTY_DRAFT);
            setStep("list");
          } else {
            setStep("payment");
          }
        }}
        onSave={async () => {
          if (!draft.customer || !draft.payment) return null;

          try {
            const created: BillingRecord = await createBilling(
              buildBillingPayload({
                customer: draft.customer,
                lines: draft.lines,
                payment: draft.payment,
                billDiscountValue: draft.billDiscountValue,
                discountType: draft.discountType,
                discountReason: draft.discountReason,
                discountAuthorizedBy: draft.authorizedByName,
              })
            );

            // The prescription needs the bill's id, so it goes up afterwards.
            // A failed upload must not lose the bill that was just saved.
            if (draft.prescriptionFile && created?.billingId) {
              try {
                await uploadPrescription(
                  created.billingId,
                  draft.prescriptionFile
                );
              } catch (err) {
                showToast.error(
                  err instanceof Error
                    ? err.message
                    : "Bill saved, but the prescription upload failed."
                );
              }
            }

            setDraft((prev) => ({
              ...prev,
              invoiceNo: created?.billNo ?? prev.invoiceNo,
              billDate: created?.createdAt?.split("T")[0] ?? prev.billDate,
            }));

            // Re-read the list so it shows what the server actually saved.
            loadBills();

            return { billNo: created?.billNo ?? "" };
          } catch (err) {
            showToast.error(
              err instanceof Error ? err.message : "Failed to create the bill."
            );
            return null;
          }
        }}
        onDone={() => {
          setDraft(EMPTY_DRAFT);
          setStep("list");
        }}
        onNewBill={startNewBill}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Renders nothing on screen: it mounts an off-screen copy of the
          invoice, writes the PDF from it, then clears itself. */}
      {downloading?.draft.customer && downloading.draft.payment && (
        <PaymentSummary
          mode="download"
          invoiceNo={downloading.draft.invoiceNo ?? "—"}
          billDate={downloading.draft.billDate ?? "—"}
          customer={downloading.draft.customer}
          lines={downloading.draft.lines}
          totals={
            downloading.draft.savedTotals ??
            calculateBillTotals(downloading.draft.lines)
          }
          payment={downloading.draft.payment}
          pharmacy={downloading.pharmacy}
          discountReason={downloading.draft.discountReason}
          discountAuthorizedBy={downloading.draft.authorizedByName}
          billedBy={downloading.draft.billedBy}
          onDone={() => setDownloading(null)}
        />
      )}

      <div className="flex flex-col gap-1 text-pneutral-900">
        <div className="text-h4 font-semibold">Sales / Billing</div>
        <div className="text-p3 font-normal font-noto-sans">
          All bills raised at the counter
        </div>
      </div>

      <div className="w-full flex gap-2 items-center">
        <div className="flex-1">
          <SearchInput
            value={search}
            onChange={(value) => {
              setSearch(value);
              // Back to page 1: a search run from page 4 would otherwise land
              // on a page the narrowed list no longer has.
              setCurrentPage(1);
            }}
            placeholder="Search bill by invoice no, customer name, mobile..."
            onQRCodeClick={() => console.log("Open QR Scanner")}
          />
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={startNewBill}
            className="w-52 h-12 flex items-center justify-center gap-2 rounded-lg bg-primary-800 text-label-l4 font-medium text-pneutral-50"
          >
            {/* <Plus size={18} /> */}
            Add Billing
          </button>
        )}
      </div>

      <DataTable
        columns={columns}
        data={pageBills}
        emptyState={
          <div className="py-16 text-center text-label-l4 text-pneutral-500">
            {isLoadingBills ? "Loading bills…" : "No bills yet."}
          </div>
        }
        // Withheld while loading: "Showing 0 to 0 of 0 entries" under the
        // "Loading bills…" row reads as an empty result rather than a pending
        // one. The purchase list has no equivalent because its loading state
        // replaces the table outright.
        pagination={
          isLoadingBills
            ? undefined
            : {
                page: currentPage,
                pageSize: PAGE_SIZE,
                totalItems: filteredBills.length,
                onPageChange: setCurrentPage,
              }
        }
      />
    </div>
  );
};

// useSearchParams needs a Suspense boundary in an App Router page.
const Page = () => (
  <Suspense fallback={null}>
    <SalesBillingContent />
  </Suspense>
);

export default Page;
