"use client";

import React, { useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  ShieldAlert,
  Settings,
  ShoppingCart,
  // Package, // only used by the commented-out Stock Management item below
  Receipt,
  ReceiptText,
  Box,
  Truck,
  Users,
  BarChart3,
  LogOut,
  ClipboardList,
  PackageCheck,
  ArrowLeftRight,
  Undo2,
  PackageOpen,
  Scale,
  Wallet,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { logout } from "@/services/AuthService";

type SidebarIcon = React.ComponentType<{ size?: number; className?: string }>;

/**
 * Figma's `document-currency-rupee/outline` (no lucide equivalent). The SVG is
 * used as a mask so it follows the item's text colour — light normally, dark
 * when active or hovered — the same way the lucide icons do.
 */
const StockIndentIcon: SidebarIcon = ({ size = 16, className }) => (
  <span
    aria-hidden
    className={`inline-block bg-current ${className ?? ""}`}
    style={{
      width: size,
      height: size,
      WebkitMaskImage: "url(/sidebar/StockIndent.svg)",
      maskImage: "url(/sidebar/StockIndent.svg)",
      WebkitMaskSize: "contain",
      maskSize: "contain",
      WebkitMaskRepeat: "no-repeat",
      maskRepeat: "no-repeat",
      WebkitMaskPosition: "center",
      maskPosition: "center",
    }}
  />
);
import Image from "next/image";

/** Shown above Logout. Update this on every release. */
const APP_VERSION = "1.0.2";
import { usePharmacyStore } from "@/store/pharmacyStore";
import { useWarehouseStore } from "@/store/warehouseStore";
import { useAccess } from "@/app/components/providers/AccessProvider";
import {
  ModuleKey,
  bypassesPermissionChecks,
  denialReason,
  isWarehouseManagerRole,
  superAdminLockedModules,
} from "@/access/accessControl";
import useBusinessRegistration from "@/hooks/useBusinessRegistration";

// Whether the sidebar is collapsed, remembered per browser. Kept in memory too,
// so the toggle still works where storage is unavailable (e.g. blocked site data).
const COLLAPSED_KEY = "sidebar-collapsed";
const COLLAPSED_EVENT = "sidebar-collapsed-change";
let collapsedInMemory = false;

const readCollapsed = (): boolean => {
  try {
    return window.localStorage.getItem(COLLAPSED_KEY) === "true";
  } catch {
    return collapsedInMemory;
  }
};

const writeCollapsed = (value: boolean) => {
  collapsedInMemory = value;
  try {
    window.localStorage.setItem(COLLAPSED_KEY, String(value));
  } catch {
    // Not remembered; the in-memory value still drives this session.
  }
  window.dispatchEvent(new Event(COLLAPSED_EVENT));
};

const subscribeCollapsed = (onChange: () => void) => {
  window.addEventListener(COLLAPSED_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(COLLAPSED_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
};

const Sidebar = () => {
  const pathname = usePathname();
  const router = useRouter();

  // Collapsed = icons only, with each module's name as a hover tooltip.
  // The server has no storage, so it always renders expanded.
  const collapsed = useSyncExternalStore(subscribeCollapsed, readCollapsed, () => false);
  const toggleCollapsed = () => writeCollapsed(!collapsed);
  const { clearPharmacy } = usePharmacyStore.getState();
  const { clearWarehouse } = useWarehouseStore.getState();


  // Which modules this role and organization may reach, and what the token
  // grants inside them. Both come from the access context, which the dashboard
  // layout seeds from the JWT — so role and organization are no longer looked up
  // here, and the sidebar cannot disagree with the route guards.
  const {
    moduleRoutes,
    isModuleAvailable,
    organizationLoaded,
    roleName,
    organization,
    actingAsWarehouse,
  } = useAccess();

  const { hasApprovedPharmacy } = useBusinessRegistration();

  // Whether Suppliers / Supplier Payment are listed at all is decided by the
  // access rules (warehouse side only under centralized inventory). Where they
  // are, they unlock the same way as the other pharmacy-side masters (Products,
  // etc.): once the account has an approved pharmacy. On the warehouse side, a
  // Super Admin who has toggled into a warehouse, or the Warehouse Manager
  // role, already reach the other warehouse flows (Products, Warehouse
  // Distribution, Purchase) unlocked the same way, so they unlock them
  // unconditionally.
  const isSuperAdmin = bypassesPermissionChecks(roleName);
  const isWarehouseManager = isWarehouseManagerRole(roleName);
  const isSuppliersUnlockedForWarehouse =
    isWarehouseManager || (isSuperAdmin && actingAsWarehouse);

  const handleLogout = async () => {
    try {
      await logout();
    } catch (err) {
      console.error("Logout failed:", err);
    } finally {
      // Clear regardless of whether the API call succeeded — a failed logout
      // request shouldn't leave the previous session's location selection behind.
      clearPharmacy();
      clearWarehouse();
    }
    router.replace("/login");
  };

  const navGroups: {
    category: string;
    isHeaderHidden?: boolean;
    heightClass: string;
    items: {
      name: string;
      moduleKey?: ModuleKey;
      icon: SidebarIcon;
      path: string;
      isLocked: boolean;
      activeOnSubpaths?: boolean;
    }[];
  }[] = [
    {
      category: "MAIN MENU",
      isHeaderHidden: true,
      heightClass: "h-[116px]",
      items: [
        {
          name: "Dashboard",
          icon: LayoutDashboard,
          path: "/dashboard",
          isLocked: !hasApprovedPharmacy,
        },
        {
          name: "Setup Business",
          moduleKey: "SET_UP_BUSINESS" as ModuleKey,
          icon: ShieldAlert,
          path: "/dashboard/setupBusiness",
          isLocked: false,
        },
        {
          name: "Settings",
          icon: Settings,
          path: "/dashboard/settings",
          isLocked: !hasApprovedPharmacy,
        },
      ],
    },
    {
      category: "TRANSACTIONS",
      heightClass: "h-[144px]",
      items: [
        {
          name: "Purchase",
          moduleKey: "PURCHASE" as ModuleKey,
          icon: ShoppingCart,
          path: "/dashboard/purchase",
          isLocked: !hasApprovedPharmacy,
        },
        {
          name: "Purchase Return",
          moduleKey: "PURCHASE_RETURN" as ModuleKey,
          icon: ShoppingCart,
          path: "/dashboard/purchaseReturn",
          isLocked: !hasApprovedPharmacy,
        },
        // Stock Management is hidden for now — uncomment to bring it back.
        // {
        //   name: "Stock Management",
        //   icon: Package,
        //   path: "/dashboard/stockManagement",
        //   isLocked: !isBusinessRegistered,
        // },
        {
          name: "Sales / Billing",
          moduleKey: "SALES" as ModuleKey,
          icon: Receipt,
          path: "/dashboard/salesBilling",
          isLocked: !hasApprovedPharmacy,
        },
        {
          name: "Sales Return",
          moduleKey: "SALES_RETURN" as ModuleKey,
          icon: ReceiptText,
          path: "/dashboard/salesReturn",
          isLocked: !hasApprovedPharmacy,
        },
        {
          name: "Warehouse Distribution",
          moduleKey: "WAREHOUSE_DISTRIBUTION" as ModuleKey,
          icon: ClipboardList,
          path: "/dashboard/warehouseDistribution",
          isLocked: !hasApprovedPharmacy,
        },
        {
          name: "Warehouse Receipt",
          moduleKey: "WAREHOUSE_RECEIPT" as ModuleKey,
          icon: PackageCheck,
          path: "/dashboard/warehouseReceipt",
          isLocked: !hasApprovedPharmacy,
        },
               {
          name: "Inter Store Transfer",
          moduleKey: "INTER_STORE_TRANSFER" as ModuleKey,
          icon: ArrowLeftRight,
          path: "/dashboard/interStoreTransfer",
          isLocked: !hasApprovedPharmacy,
        },
        {
          name: "Stock Indent",
          moduleKey: "STOCK_INDENT" as ModuleKey,
          icon: StockIndentIcon,
          path: "/dashboard/stockIndent",
          // Raised by the pharmacies, reviewed at the warehouse — so the
          // warehouse side unlocks it the same way as Stock Return Receipt.
          isLocked: isSuppliersUnlockedForWarehouse ? false : !hasApprovedPharmacy,
        },
        {
          name: "Stock Return",
          moduleKey: "WAREHOUSE_STOCK_RETURN" as ModuleKey,
          icon: Undo2,
          path: "/dashboard/wearhouseStockReturn",
          isLocked: !hasApprovedPharmacy,
        },
        {
          name: "Stock Return Receipt",
          moduleKey: "STOCK_RETURN_RECEIPT" as ModuleKey,
          icon: PackageOpen,
          path: "/dashboard/StockReturnReciept",
          // The warehouse side reaches its other flows without an approved
          // pharmacy, the same as Suppliers above.
          isLocked: isSuppliersUnlockedForWarehouse ? false : !hasApprovedPharmacy,
        },
        // Listed for both the pharmacy and the warehouse side, and unlocks the
        // same way as Suppliers.
        {
          name: "Stock Adjustment",
          moduleKey: "STOCK_ADJUSTMENT" as ModuleKey,
          icon: Scale,
          path: "/dashboard/stockAdjustment",
          isLocked: isSuppliersUnlockedForWarehouse ? false : !hasApprovedPharmacy,
        },
      ],
    },
    {
      category: "MASTERS",
      heightClass: "h-[144px]",
      items: [
        {
          name: "Products",
          moduleKey: "PRODUCTS" as ModuleKey,
          icon: Box,
          path: "/dashboard/products",
          isLocked: !hasApprovedPharmacy,
        },
        {
          name: "Suppliers",
          moduleKey: "SUPPLIER_MASTER" as ModuleKey,
          icon: Truck,
          path: "/dashboard/suppliers",
          isLocked: isSuppliersUnlockedForWarehouse
            ? false
            : !hasApprovedPharmacy,
        },
        {
          name: "Supplier Payment",
          moduleKey: "SUPPLIER_PAYMENT" as ModuleKey,
          icon: Wallet,
          path: "/dashboard/supplierPayment",
          isLocked: isSuppliersUnlockedForWarehouse
            ? false
            : !hasApprovedPharmacy,
        },
        {
          name: "User Management",
          moduleKey: "USER_MANAGEMENT" as ModuleKey,
          icon: Users,
          path: "/dashboard/userManagement",
          isLocked: !hasApprovedPharmacy,
        },
      ],
    },
    {
      category: "REPORTS",
      heightClass: "h-[64px]",
      items: [
        // No moduleKey, so it is listed for every role — the same as Dashboard.
        {
          name: "Reports",
          icon: BarChart3,
          path: "/dashboard/reports",
          isLocked: !hasApprovedPharmacy,
          // Each report opens from a card on the Reports page, so the item stays
          // highlighted on every report under it.
          activeOnSubpaths: true,
        },
      ],
    },
  ];

  // A Super Admin sees a module it cannot reach as a padlock only when the flow
  // exists for this organization but is not the role's to operate — Warehouse
  // Distribution and Purchase under centralized inventory. Modules the inventory
  // shape rules out entirely are hidden, the same as for every other role — a
  // lock there would advertise a flow the organization does not have.
  const superAdminLocked = superAdminLockedModules(
    organization,
    actingAsWarehouse
  );

  const decorate = (
    item: (typeof navGroups)[number]["items"][number],
    hidden: boolean,
    accessLocked = false,
    accessMessage?: string
  ) => ({ ...item, hidden, accessLocked, accessMessage });

  const visibleGroups = navGroups
    .map((group) => ({
      ...group,
      items: group.items
        .map((item) => {
          if (!item.moduleKey) return decorate(item, false);
          const route = moduleRoutes.find((r) => r.moduleKey === item.moduleKey);
          if (!route) return decorate(item, false);

          // Modules hinging on centralizedInventory wait for the organization to
          // resolve before being judged — briefly missing beats briefly wrong.
          if (!organizationLoaded) return decorate(item, true);

          if (isModuleAvailable(route)) return decorate(item, false);

          // Unavailable for this user. A Super Admin still sees the modules that
          // exist for this organization but belong to another role, shown locked
          // with the reason; everything the inventory shape rules out is hidden,
          // the same as for any other role.
          if (isSuperAdmin && superAdminLocked.has(route.moduleKey)) {
            return decorate(
              item,
              false,
              true,
              denialReason(route, roleName, organization) ?? undefined
            );
          }
          return decorate(item, true);
        })
        .filter((item) => !item.hidden),
    }))
    .filter((group) => group.items.length > 0);

  return (
    // No padding of its own: the two bands below carry it, so the scroll area
    // reaches the bar's own edges and the scrollbar sits against the side
    // rather than 20px inside it.
    <aside
      className={`${
        collapsed ? "w-19" : "w-[244px]"
      } relative h-full min-h-0 bg-secondary-600 text-pneutral-50 flex flex-col shrink-0 font-body transition-[width] duration-200`}
    >
      {/* Collapse / expand toggle: a small tab on the sidebar's edge, level with the
          first item (Dashboard), so it takes no row of its own. */}
      <button
        type="button"
        onClick={toggleCollapsed}
        aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        aria-expanded={!collapsed}
        title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        // A light secondary tint that reads against both the sidebar and the page.
        className="absolute top-8 -right-2.5 z-20 flex size-5 cursor-pointer items-center justify-center rounded-full border border-secondary-300 bg-secondary-100 text-secondary-700 shadow-sm hover:bg-secondary-200 transition-colors duration-200"
      >
        {collapsed ? <ChevronRight size={12} /> : <ChevronLeft size={12} />}
      </button>
      {/*
        The nav is the only part that scrolls, and `auto` means it only does so
        on a screen too short to hold every module — nothing changes on a tall
        one. It used to be a `justify-between` column under `overflow-hidden`,
        so on a short screen the growing nav pushed Logout past the bottom edge
        and the clip simply swallowed it: there was no way to sign out at all.
      */}
      <div
        className={`flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain ${
          collapsed ? "px-[14px]" : "px-[20px]"
        } pt-[24px] pb-2 [scrollbar-width:thin] [scrollbar-color:#ffffff59_transparent]`}
      >
        {/* Navigation Menu */}
        <nav className="w-full flex flex-col gap-[8px]">
          {visibleGroups.map((group) => (
            <div
              key={group.category}
              className={`w-full flex flex-col gap-[2px]`}
            >
              {/* Collapsed, a thin rule stands in for the group heading. */}
              {!group.isHeaderHidden && collapsed && <div className="mx-auto my-[10px] h-px w-6 bg-white/20" />}
              {!group.isHeaderHidden && !collapsed && (
                <div className="w-[120px] h-[24px] flex items-center text-[14px] font-medium font-work-sans text-[#F8F8F9] select-none tracking-wider">
                  {group.category}
                </div>
              )}
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive =
                  pathname === item.path ||
                  (!!item.activeOnSubpaths && pathname.startsWith(`${item.path}/`));
                // Two reasons an item can be locked: the module is ruled out by
                // the organization or role (Super Admin only — everyone else has
                // it hidden), or business setup is not yet done. The access
                // reason takes precedence and carries its own message.
                const isLocked = item.isLocked || item.accessLocked;
                const lockedMessage = item.accessLocked
                  ? item.accessMessage
                  : item.isLocked
                    ? "Complete business setup to unlock this module"
                    : undefined;

                return (
                  <Link
                    key={item.name}
                    href={isLocked ? "#" : item.path}
                    // Collapsed, the name only shows on hover.
                    title={collapsed ? (lockedMessage ? `${item.name}: ${lockedMessage}` : item.name) : lockedMessage}
                    aria-label={collapsed ? item.name : undefined}
                    onClick={(e) => {
                      if (isLocked) {
                        e.preventDefault();
                      }
                    }}
                    className={`relative flex items-center gap-3 ${
                      collapsed ? "justify-center px-0" : "px-4"
                    } h-[36px] rounded-[10px] text-[14px] font-medium transition-all duration-200 select-none ${
                      isActive
                        ? "bg-secondary-50 text-pneutral-800 shadow-sm font-semibold"
                        : isLocked
                          ? "text-pneutral-50 cursor-not-allowed"
                          : "text-pneutral-50 hover:bg-secondary-50 hover:text-pneutral-800 cursor-pointer"
                    }`}
                  >
                    <Icon size={18} className="shrink-0" />
                    {!collapsed && <span className="truncate">{item.name}</span>}
                    {isLocked && (
                      <Image
                        src="/sidebar/lock-icon.svg"
                        alt="Locked"
                        width={14}
                        height={14}
                        // Collapsed, a small lock sits on the icon's corner instead.
                        className={collapsed ? "absolute top-0.5 right-1 shrink-0 scale-75" : "ml-auto shrink-0"}
                        style={{ width: "auto", height: "auto" }}
                      />
                    )}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
      </div>

      {/* Bottom Section: User & Logout. Outside the scroll area and shrink-0,
          so it stays on screen whatever the nav above it does — signing out is
          not something to have to scroll for. */}
      <div
        className={`shrink-0 flex flex-col gap-2 border-t border-white/10 ${
          collapsed ? "px-[14px]" : "px-[20px]"
        } pt-3 pb-[24px]`}
      >
        {/* Logout Button */}
        <button
          onClick={handleLogout}
          title={collapsed ? "Logout" : undefined}
          aria-label={collapsed ? "Logout" : undefined}
          className={`w-full h-[48px] p-[12px] gap-[10px] rounded-[16px] bg-warning-50 flex items-center ${
            collapsed ? "justify-center" : "justify-start"
          } text-[14px] font-normal leading-none text-warning-500 hover:bg-warning-100 transition-all duration-200 select-none shrink-0`}
        >
          <LogOut size={18} className="text-warning-500 shrink-0" />
          {!collapsed && <span>Logout</span>}
        </button>

        {/* App version — bump APP_VERSION on each release. */}
        <span
          className={`${
            collapsed ? "self-center px-0 text-[10px]" : "self-start px-[12px] text-[12px]"
          } font-normal text-pneutral-50/70 select-none whitespace-nowrap`}
        >
          V {APP_VERSION}
        </span>
      </div>
    </aside>
  );
};

export default Sidebar;
