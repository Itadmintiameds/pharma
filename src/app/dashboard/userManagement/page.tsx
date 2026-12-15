"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useModulePermissions } from '@/hooks/useModulePermissions';
import Image from "next/image";
import Table from "@/app/components/common/table/Table";
import StatusBadge from "@/app/components/common/table/StatusBadge";
import { EyeIcon, Plus } from "lucide-react";
import DataTable from "@/app/components/common/table/Table";
import UserDetails from "./components/UserDetails";
import AddUserWizard from "./components/AddUserWizard";
import { UserData, warehouseLabel } from "@/types/UserData";
import {
  getUserFilterOptions,
  getUserPage,
  UserFilterOptions,
  UserPageParams,
} from "@/services/UserManagementService";
import { roleDisplayName } from "@/access/accessControl";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";

const PAGE_SIZE = 7;
/** The export reads every matching user, this many per request (the server's cap). */
const EXPORT_PAGE_SIZE = 100;

const SORT_PARAM: Record<string, UserPageParams["sort"]> = {
  "Ascending (A-Z)": "asc",
  "Descending (Z-A)": "desc",
};

const UserManagementPage = () => {
  // CREATE opens the add-user wizard; EXPORT covers the user list export.
  // Activating/deactivating an account is gated inside the user detail screen.
  const { canCreate, canExport } = useModulePermissions('USER_MANAGEMENT');
  const [selectedUserId, setSelectedUserId] = useState<number | null>(null);
  const [showAddUser, setShowAddUser] = useState(false);
  /** The user code being edited, e.g. "USR-2026-00003". */
  const [editUserId, setEditUserId] = useState<string | null>(null);
  // Only the page on screen; totalCount is every match on the server.
  const [users, setUsers] = useState<UserData[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [filterOptions, setFilterOptions] = useState<UserFilterOptions>({ roles: [], locations: [] });
  // Bumped after a user is created or edited, so the list and the filter
  // choices reload.
  const [refreshKey, setRefreshKey] = useState(0);
  // The request the rows on screen answer; loading until it matches the current one.
  const [settledKey, setSettledKey] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);

  const [searchTerm, setSearchTerm] = useState("");
  const [selectedRole, setSelectedRole] = useState("All Roles");
  const [selectedLocation, setSelectedLocation] = useState("All Locations");
  const [selectedStatus, setSelectedStatus] = useState("All Status");
  const [sortOrder, setSortOrder] = useState("None");

  // The search goes to the server once typing pauses. When the applied term
  // changes, the page goes back to 1 in the same render, so only one request
  // goes out.
  const debouncedSearch = useDebouncedValue(searchTerm.trim());
  const [appliedSearch, setAppliedSearch] = useState("");
  if (debouncedSearch !== appliedSearch) {
    setAppliedSearch(debouncedSearch);
    setCurrentPage(1);
  }

  // Super Admins (and their roles and cities) only come back for a Super Admin
  // viewer; the server leaves them out for everyone else.
  const roles = ["All Roles", ...filterOptions.roles];
  const locations = ["All Locations", ...filterOptions.locations];
  const statuses = ["All Status", "Active", "Inactive"];
  const sortOptions = ["None", "Ascending (A-Z)", "Descending (Z-A)"];

  // Everything but the page, shared by the list and the export.
  const filters = useMemo<Omit<UserPageParams, "page" | "size">>(
    () => ({
      search: appliedSearch || undefined,
      role: selectedRole !== "All Roles" ? selectedRole : undefined,
      location: selectedLocation !== "All Locations" ? selectedLocation : undefined,
      status: selectedStatus !== "All Status" ? selectedStatus : undefined,
      sort: SORT_PARAM[sortOrder],
    }),
    [appliedSearch, selectedRole, selectedLocation, selectedStatus, sortOrder]
  );

  const requestKey = `${JSON.stringify(filters)}|${currentPage}|${refreshKey}`;
  const loading = settledKey !== requestKey;

  useEffect(() => {
    let active = true;

    getUserPage({ ...filters, page: currentPage - 1, size: PAGE_SIZE })
      .then((data) => {
        if (!active) return;
        setUsers(data.content ?? []);
        setTotalCount(data.totalElements ?? 0);
      })
      .catch((error) => {
        if (!active) return;
        console.error("Failed to fetch users:", error);
        setUsers([]);
        setTotalCount(0);
      })
      .finally(() => {
        if (active) setSettledKey(requestKey);
      });

    return () => {
      active = false;
    };
  }, [filters, currentPage, refreshKey, requestKey]);

  // Role and location choices; reloaded after a create or edit, which can add one.
  useEffect(() => {
    let active = true;

    getUserFilterOptions()
      .then((options) => {
        if (active) setFilterOptions(options);
      })
      .catch((error) => console.error("Failed to fetch user filter options:", error));

    return () => {
      active = false;
    };
  }, [refreshKey]);

  /** Re-reads the listing; used after a user is created or edited. */
  const fetchUsers = () => setRefreshKey((key) => key + 1);

  // The export covers every matching user, not just the page on screen, so it
  // reads them page by page with the same filters and sort.
  const loadAllMatchingUsers = async () => {
    const all: UserData[] = [];
    for (let pageIndex = 0; ; pageIndex++) {
      const data = await getUserPage({ ...filters, page: pageIndex, size: EXPORT_PAGE_SIZE });
      all.push(...(data.content ?? []));
      if (pageIndex + 1 >= (data.totalPages ?? 0)) return all;
    }
  };

  const handleExport = async () => {
    if (totalCount === 0 || exporting) return;

    setExporting(true);
    let exportUsers: UserData[];
    try {
      exportUsers = await loadAllMatchingUsers();
    } catch (error) {
      console.error("Failed to export users:", error);
      return;
    } finally {
      setExporting(false);
    }

    const headers = ["Name", "Email", "Employee ID", "Role", "Location/Warehouse", "Status"];
    const rows = exportUsers.map(u => {
      // Semicolons between warehouses: the cell is already comma-quoted for CSV,
      // and a warehouse name may itself contain a comma.
      const locationOrWarehouse = u.warehouses && u.warehouses.length > 0
        ? u.warehouses.map(warehouseLabel).join('; ')
        : (u.pharmacyCities?.join(', ') || '');
      return [
        `"${u.fullName || ''}"`,
        `"${u.userEmail || ''}"`,
        `"${u.employeeId || ''}"`,
        `"${roleDisplayName(u.roleName)}"`,
        `"${locationOrWarehouse}"`,
        `"${u.userStatus || 'Inactive'}"`
      ];
    });

    const csvContent = [headers.join(","), ...rows.map(r => r.join(","))].join("\n");
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `tiameds_users_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };


  const columns = [
    {
      key: "fullName",
      header: "Name",
      render: (row: UserData) => (
        <span className="font-semibold">{row.fullName}</span>
      ),
    },
    {
      key: "userEmail",
      header: "Email",
    },
    {
      key: "employeeId",
      header: "Employee ID",
      render: (row: UserData) => row.employeeId?.trim() || "Not Present",
    },
    {
      key: "roleName",
      header: "Role",
      render: (row: UserData) => roleDisplayName(row.roleName) || "Not Present",
    },
    {
      key: "pharmacyCities",
      header: "Location/Warehouse",
      render: (row: UserData) => {
        if (row.warehouses && row.warehouses.length > 0) {
          return row.warehouses.map(warehouseLabel).join(", ");
        }
        return row.pharmacyCities && row.pharmacyCities.length > 0
          ? row.pharmacyCities.join(", ")
          : "-";
      },
    },
    {
      key: "userStatus",
      header: "Status",
      render: (row: UserData) => (
        <StatusBadge status={(row.userStatus ?? "Inactive") as any} />
      ),
    },
    {
      key: "action",
      header: "Actions",
      render: (row: UserData) => (
        <button onClick={() => setSelectedUserId(row.userId)}>
          <Image
            src="/UserManagement/ViewIcon.svg"
            alt="View"
            width={21}
            height={16}
          />
        </button>
      ),
    },
  ];

  // Editing runs through the same wizard the account was created with, so it
  // takes over the page ahead of the details view it was opened from.
  if (editUserId) {
    return (
      <AddUserWizard
        editUserId={editUserId}
        // The listing is re-read straight away; the details view refetches by
        // itself when it comes back on screen below.
        onSaved={fetchUsers}
        onBack={() => setEditUserId(null)}
      />
    );
  }

  if (selectedUserId) {
    return (
      <UserDetails
        userId={selectedUserId}
        onBack={() => setSelectedUserId(null)}
        onEdit={(userCode) => setEditUserId(userCode)}
      />
    );
  }

  return (
    <>
      {showAddUser ? (
        <AddUserWizard
          onBack={() => setShowAddUser(false)}
          onSaved={fetchUsers}
        />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex justify-between">
            <div className="text-h4 font-semibold text-pneutral-900">Users</div>
            <div className="flex gap-4">
              {canExport && (
              <button
                onClick={handleExport}
                disabled={exporting}
                className="w-27 h-9 bg-white border border-pneutral-50 rounded-lg shadow-sm hover:shadow-md transition-shadow flex items-center justify-center gap-2 text-label-l3 font-medium text-pneutral-900">
                <Image
                  src="/UserManagement/ExportIcon.svg"
                  alt="Export"
                  width={16}
                  height={16}
                />
                <span>{exporting ? "Exporting..." : "Export"}</span>
              </button>
              )}

              {canCreate && (
              <button
                onClick={() => setShowAddUser(true)}
                className="w-27.75 h-9 bg-primary-800 rounded-lg flex items-center justify-center gap-2 text-pneutral-50 text-label-l3 font-medium"
              >
                <Plus size={16} />
                <span>Add User</span>
              </button>
              )}
            </div>
          </div>

          <div className="w-full h-[70px] bg-white border border-pneutral-200 rounded-lg flex items-center p-4 gap-2">
            {/* Search */}
            <div className="flex-1 min-w-0 h-9 border-[1.5px] border-secondary-100 rounded-lg flex items-center px-3 gap-2 bg-white">
              <Image
                src="/BusinessSetup/SearchIcon.svg"
                alt="Search"
                width={16}
                height={16}
              />

              <input
                type="text"
                placeholder="Search by Name, Email, or Employee ID..."
                className="w-full bg-transparent outline-none text-p2 font-normal placeholder:text-pneutral-400"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value.replace(/  +/g, ' '))}
              />
            </div>

            {/* Buttons / Dropdowns */}
            <select
              value={selectedRole}
              onChange={(e) => { setSelectedRole(e.target.value); setCurrentPage(1); }}
              className="w-[117px] h-9 shrink-0 border-[1.5px] border-pneutral-300 rounded-lg px-2 text-p2 font-normal outline-none bg-white cursor-pointer"
            >
              {/* The value stays the stored role name, which the filter compares against. */}
              {roles.map(r => (
                <option key={r} value={r}>{r === "All Roles" ? r : roleDisplayName(r)}</option>
              ))}
            </select>

            <select
              value={selectedLocation}
              onChange={(e) => { setSelectedLocation(e.target.value); setCurrentPage(1); }}
              className="w-[117px] h-9 shrink-0 border-[1.5px] border-pneutral-300 rounded-lg px-2 text-p2 font-normal outline-none bg-white cursor-pointer"
            >
              {locations.map(l => <option key={l} value={l}>{l}</option>)}
            </select>

            <select
              value={selectedStatus}
              onChange={(e) => { setSelectedStatus(e.target.value); setCurrentPage(1); }}
              className="w-[117px] h-9 shrink-0 border-[1.5px] border-pneutral-300 rounded-lg px-2 text-p2 font-normal outline-none bg-white cursor-pointer"
            >
              {statuses.map(s => <option key={s} value={s}>{s}</option>)}
            </select>

            <select
              value={sortOrder}
              onChange={(e) => { setSortOrder(e.target.value); setCurrentPage(1); }}
              className="w-[117px] h-9 shrink-0 bg-white border border-pneutral-50 rounded-lg shadow-sm px-2 text-label-l3 font-medium text-pneutral-900 outline-none cursor-pointer"
            >
              {sortOptions.map(o => <option key={o} value={o}>{o === 'None' ? 'Sort' : o}</option>)}
            </select>
          </div>

          <div className="w-full h-full bg-white border border-pneutral-100 rounded-lg p-4">
            {loading || totalCount > 0 ? (
              <DataTable
                columns={columns}
                data={users}
                page={currentPage}
                pageSize={PAGE_SIZE}
                totalItems={totalCount}
                onPageChange={(page) => setCurrentPage(page)}
                loading={loading}
              />
            ) : (
              <div className="flex flex-col items-center justify-center h-[300px] text-gray-500">
                <p className="text-lg font-medium text-red-500">No records found matching your search.</p>
                <p className="text-sm">Try adjusting your filters or search term.</p>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};

export default UserManagementPage;
