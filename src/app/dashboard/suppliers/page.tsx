"use client";

import { useEffect, useMemo, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Image from "next/image";
import { ColumnDef } from "@tanstack/react-table";
import { Info, Search } from "lucide-react";
import Button from "@/app/components/common/Button";
import Input from "@/app/components/common/Input";
import Dropdown from "@/app/components/common/Dropdown";
import StatusBadge from "@/app/components/common/table/StatusBadge";
import DataTable from "@/app/components/common/table/DataTable";
import { getSupplierFilterOptions, getSupplierPage } from "@/services/SupplierService";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import Supplier from "./components/Supplier";
import SupplierView from "./components/SupplierView";

const STATUS_OPTIONS = [
  { label: "Active", value: "Active" },
  { label: "Inactive", value: "Inactive" },
];

interface SupplierRow {
  id: number;
  name: string;
  gstin: string;
  contactPerson: string;
  mobileNumber: string;
  city: string;
  state: string;
  status: "Active" | "Inactive";
}

const PAGE_SIZE = 10;

type Screen =
  | { view: "list" }
  | { view: "add" }
  | { view: "edit"; id: number }
  | { view: "view"; id: number };

const buildSupplierColumns = (
  rowOffset: number,
  onView: (id: number) => void,
  onEdit: (id: number) => void
): ColumnDef<SupplierRow>[] => [
  {
    header: "SL NO",
    cell: ({ row }) => (
      <span className="text-p3 font-regular text-pneutral-900">
        {rowOffset + row.index + 1}
      </span>
    ),
  },
  {
    accessorKey: "name",
    header: "SUPPLIER NAME",
    cell: ({ row }) => (
      <span className="whitespace-nowrap text-p3 font-semibold text-pneutral-900">
        {row.original.name}
      </span>
    ),
  },
  {
    accessorKey: "gstin",
    header: "GSTIN",
    cell: ({ row }) => (
      <span className="whitespace-nowrap text-p3 font-regular text-pneutral-900">
        {row.original.gstin}
      </span>
    ),
  },
  {
    accessorKey: "contactPerson",
    header: "CONTACT PERSON",
    cell: ({ row }) => (
      <span className="whitespace-nowrap text-p3 font-regular text-pneutral-900">
        {row.original.contactPerson}
      </span>
    ),
  },
  {
    accessorKey: "mobileNumber",
    header: "MOBILE NUMBER",
    cell: ({ row }) => (
      <span className="whitespace-nowrap text-p3 font-regular text-pneutral-900">
        {row.original.mobileNumber}
      </span>
    ),
  },
  {
    accessorKey: "city",
    header: "CITY",
    cell: ({ row }) => (
      <span className="whitespace-nowrap text-p3 font-regular text-pneutral-900">
        {row.original.city}
      </span>
    ),
  },
  {
    accessorKey: "state",
    header: "STATE",
    cell: ({ row }) => (
      <span className="whitespace-nowrap text-p3 font-regular text-pneutral-900">
        {row.original.state}
      </span>
    ),
  },
  {
    accessorKey: "status",
    header: "STATUS",
    cell: ({ row }) => <StatusBadge status={row.original.status} />,
  },
  {
    header: "ACTIONS",
    cell: ({ row }) => (
      <div className="flex items-center gap-sm">
        <button
          type="button"
          aria-label={`View ${row.original.name}`}
          onClick={() => onView(row.original.id)}
        >
          <Image src="/Supplier/EyeIcon.svg" alt="" width={24} height={24} />
        </button>
        <button
          type="button"
          aria-label={`Edit ${row.original.name}`}
          onClick={() => onEdit(row.original.id)}
        >
          <Image src="/Supplier/EditIcon.svg" alt="" width={20} height={20} />
        </button>
      </div>
    ),
  },
];

const SuppliersContent = () => {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [state, setState] = useState("");
  const [currentPage, setCurrentPage] = useState(1);

  // The current page only; the server pages and filters.
  const [suppliers, setSuppliers] = useState<SupplierRow[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [states, setStates] = useState<string[]>([]);

  // Search goes to the server once typing pauses; a new search starts at page 1.
  const debouncedSearch = useDebouncedValue(search.trim());
  const [appliedSearch, setAppliedSearch] = useState("");
  if (debouncedSearch !== appliedSearch) {
    setAppliedSearch(debouncedSearch);
    setCurrentPage(1);
  }

  // Status / state changes also start again at page 1.
  const changeStatus = (value: string) => {
    setStatus(value);
    setCurrentPage(1);
  };
  const changeState = (value: string) => {
    setState(value);
    setCurrentPage(1);
  };

  // Which screen is showing is kept in state, not the URL, so supplier ids
  // and actions never appear in the address bar. The one exception is the
  // entry from another flow (Goods Receipt's "Add Supplier"), which arrives
  // as ?view=add&returnTo=… — read once here, then stripped from the URL.
  const [screen, setScreen] = useState<Screen>(() =>
    searchParams.get("view") === "add" ? { view: "add" } : { view: "list" }
  );
  const [returnTo] = useState(() => searchParams.get("returnTo"));

  useEffect(() => {
    if (searchParams.toString()) router.replace("/dashboard/suppliers");
  }, [searchParams, router]);

  const showList = () => setScreen({ view: "list" });

  const onList = screen.view === "list";

  // "Loading suppliers…" shows until the response for the current request lands.
  const requestKey = JSON.stringify({ appliedSearch, status, state, currentPage, onList });
  const [settledKey, setSettledKey] = useState<string | null>(null);
  const loading = settledKey !== requestKey;

  useEffect(() => {
    // Refetch whenever we land back on the list (e.g. after add/view closes)
    // so a newly added supplier shows up without a full page reload, and a
    // single-supplier view doesn't need the list.
    if (!onList) return;

    let active = true;

    getSupplierPage({
      page: currentPage - 1,
      size: PAGE_SIZE,
      search: appliedSearch,
      status,
      state,
    })
      .then((result) => {
        if (!active) return;
        setSuppliers(
          result.content.map((s, index) => ({
            id: s.supplierId ?? index + 1,
            name: s.supplierName,
            gstin: s.gstinNo || "—",
            contactPerson: s.contactPersonName || "—",
            mobileNumber: s.mobileNumber ? String(s.mobileNumber) : "—",
            city: s.city || "—",
            state: s.state || "—",
            status: s.status === "INACTIVE" ? "Inactive" : "Active",
          }))
        );
        setTotalCount(result.totalElements);
      })
      .catch((error) => {
        if (!active) return;
        console.error("Unable to fetch suppliers", error);
        setSuppliers([]);
        setTotalCount(0);
      })
      .finally(() => {
        if (active) setSettledKey(requestKey);
      });

    return () => {
      active = false;
    };
  }, [onList, currentPage, appliedSearch, status, state, requestKey]);

  // Only offer states that at least one supplier is actually in. Reloaded with the
  // list, since an added or edited supplier can bring a new state.
  useEffect(() => {
    if (!onList) return;

    let active = true;
    getSupplierFilterOptions()
      .then((options) => {
        if (active) setStates(options.states);
      })
      .catch((error) => console.error("Unable to fetch supplier states", error));

    return () => {
      active = false;
    };
  }, [onList]);

  const stateOptions = useMemo(
    () => states.map((s) => ({ label: s, value: s })),
    [states]
  );

  if (screen.view === "add") {
    return <Supplier returnTo={returnTo} onClose={showList} />;
  }

  if (screen.view === "edit") {
    return <Supplier supplierId={screen.id} onClose={showList} />;
  }

  if (screen.view === "view") {
    const { id } = screen;
    return (
      <SupplierView
        supplierId={id}
        onEdit={() => setScreen({ view: "edit", id })}
        onBack={showList}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-1">
          <p className="text-h5 font-semibold text-pneutral-900">Suppliers</p>
          <p className="text-label-l4 font-regular text-pneutral-500">
            Manage your supplier master records for purchasing and billing.
          </p>
        </div>

        <Button
          type="button"
          variant="primary"
          onClick={() => setScreen({ view: "add" })}
          className="h-12! w-auto! min-w-27 shrink-0 gap-2 rounded-lg! bg-primary-800! px-4 text-label-l4! font-medium! text-pneutral-50!"
        >
          <Image
            src="/Supplier/AddSupplier.svg"
            alt=""
            width={20}
            height={20}
            className="shrink-0"
          />
          Add Supplier
        </Button>
      </div>

      {/* Filters row — Figma node 3436:42636 */}
      <div className="flex w-full flex-col gap-sm sm:flex-row sm:items-start">
        <Input
          placeholder="Search by Supplier Name, GSTIN, Contact Person..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          leftIcon={<Search size={20} className="text-pneutral-500" />}
          className="rounded-lg! border-[1.5px]! border-sneutral-100!"
          containerClassName="flex-1"
        />

        <Dropdown
          options={STATUS_OPTIONS}
          value={status}
          onChange={changeStatus}
          placeholder="All Status"
          className="w-full sm:w-40"
        />

        <Dropdown
          options={stateOptions}
          value={state}
          onChange={changeState}
          placeholder="All States"
          className="w-full sm:w-40"
        />
      </div>

      {/* Suppliers table — Figma node 3436:42640 ("SL Table Card") */}
      <div className="flex w-full flex-col gap-md rounded-lg border border-pneutral-200 bg-white p-md">
        <DataTable
          columns={buildSupplierColumns(
            (currentPage - 1) * PAGE_SIZE,
            (id) => setScreen({ view: "view", id }),
            (id) => setScreen({ view: "edit", id })
          )}
          data={suppliers}
          emptyState={
            <div className="flex h-40 items-center justify-center text-label-l4 text-pneutral-500">
              {loading ? "Loading suppliers…" : "No suppliers found."}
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

      {/* Note box — Figma node 3436:42792 */}
      <div className="flex w-full items-start gap-sm rounded-lg bg-secondary-50 p-md text-secondary-700">
        <Info size={18} className="mt-0.5 shrink-0" />
        <div className="flex flex-1 flex-col gap-1">
          <p className="text-label-l5 font-semibold">Note</p>
          <p className="text-p3 font-regular">
            • Inactive suppliers cannot be selected for new purchase transactions.
          </p>
          <p className="text-p3 font-regular">
            • GSTIN and mobile number cannot be edited once a supplier is saved.
          </p>
          <p className="text-p3 font-regular">
            • Click the eye icon to view full supplier details, or the document
            icon to view linked purchase history.
          </p>
        </div>
      </div>
    </div>
  );
};

const Page = () => (
  <Suspense fallback={null}>
    <SuppliersContent />
  </Suspense>
);

export default Page;
