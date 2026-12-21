/**
 * The single place that maps what the UI shows onto what the backend grants.
 *
 * A permission arrives as "MODULE/FEATURE/ACTION" (e.g. "PURCHASE/PURCHASE/VIEW").
 * Module and feature happen to be the same string for every module today, but
 * they are kept apart so a module that later grows real features only changes
 * MODULE_ROUTES here, not the call sites. Likewise a screen's ModuleKey is
 * usually the backend module itself, but may name a different one through
 * `grantModuleKey` when two screens share one backend module.
 *
 * Everything in this file is pure and runtime-agnostic: middleware (Edge),
 * route handlers (Node) and components all import the same rules.
 */

export type PermissionAction =
  | "VIEW"
  | "CREATE"
  | "EDIT"
  | "PRINT"
  | "EXPORT"
  | "ACTIVATE_DEACTIVATE";

export type ModuleKey =
  | "PURCHASE"
  | "PURCHASE_RETURN"
  | "SALES"
  | "SALES_RETURN"
  | "WAREHOUSE_DISTRIBUTION"
  | "WAREHOUSE_RECEIPT"
  | "INTER_STORE_TRANSFER"
  | "STOCK_INDENT"
  | "WAREHOUSE_STOCK_RETURN"
  | "STOCK_RETURN_RECEIPT"
  | "STOCK_ADJUSTMENT"
  | "PRODUCTS"
  | "SUPPLIER_MASTER"
  | "SUPPLIER_PAYMENT"
  | "USER_MANAGEMENT"
  | "SET_UP_BUSINESS";

export interface ModuleRoute {
  moduleKey: ModuleKey;
  /**
   * The backend module the grants are issued under, when it is not moduleKey.
   * Stock Return and Stock Return Receipt are two screens over one backend
   * module (WAREHOUSE_RETURN) — the pharmacy raises the return, the warehouse
   * receives it — and keep keys of their own here only because each belongs to
   * a different side of the organization.
   */
  grantModuleKey?: string;
  /** Same as moduleKey while a module has no sub-features of its own. */
  featureKey: string;
  path: string;
  label: string;
}

export const MODULE_ROUTES: ModuleRoute[] = [
  {
    moduleKey: "PURCHASE",
    featureKey: "PURCHASE",
    path: "/dashboard/purchase",
    label: "Purchase",
  },
  {
    moduleKey: "PURCHASE_RETURN",
    featureKey: "PURCHASE_RETURN",
    path: "/dashboard/purchaseReturn",
    label: "Purchase Return",
  },
  {
    moduleKey: "SALES",
    featureKey: "SALES",
    path: "/dashboard/salesBilling",
    label: "Sales / Billing",
  },
  {
    moduleKey: "SALES_RETURN",
    featureKey: "SALES_RETURN",
    path: "/dashboard/salesReturn",
    label: "Sales Return",
  },
  {
    moduleKey: "WAREHOUSE_DISTRIBUTION",
    featureKey: "WAREHOUSE_DISTRIBUTION",
    path: "/dashboard/warehouseDistribution",
    label: "Warehouse Distribution",
  },
  {
    moduleKey: "WAREHOUSE_RECEIPT",
    featureKey: "WAREHOUSE_RECEIPT",
    path: "/dashboard/warehouseReceipt",
    label: "Warehouse Receipt",
  },
  {
    moduleKey: "INTER_STORE_TRANSFER",
    featureKey: "INTER_STORE_TRANSFER",
    path: "/dashboard/interStoreTransfer",
    label: "Inter Store Transfer",
  },
  {
    moduleKey: "STOCK_INDENT",
    featureKey: "STOCK_INDENT",
    path: "/dashboard/stockIndent",
    label: "Stock Indent",
  },
  {
    moduleKey: "WAREHOUSE_STOCK_RETURN",
    grantModuleKey: "WAREHOUSE_RETURN",
    featureKey: "WAREHOUSE_RETURN",
    path: "/dashboard/wearhouseStockReturn",
    label: "Stock Return",
  },
  {
    moduleKey: "STOCK_RETURN_RECEIPT",
    grantModuleKey: "WAREHOUSE_RETURN",
    featureKey: "WAREHOUSE_RETURN",
    path: "/dashboard/StockReturnReciept",
    label: "Stock Return Receipt",
  },
  {
    moduleKey: "STOCK_ADJUSTMENT",
    featureKey: "STOCK_ADJUSTMENT",
    path: "/dashboard/stockAdjustment",
    label: "Stock Adjustment",
  },
  {
    moduleKey: "PRODUCTS",
    featureKey: "PRODUCTS",
    path: "/dashboard/products",
    label: "Products",
  },
  {
    moduleKey: "SUPPLIER_MASTER",
    featureKey: "SUPPLIER_MASTER",
    path: "/dashboard/suppliers",
    label: "Suppliers",
  },
  {
    moduleKey: "SUPPLIER_PAYMENT",
    featureKey: "SUPPLIER_PAYMENT",
    path: "/dashboard/supplierPayment",
    label: "Supplier Payment",
  },
  {
    moduleKey: "USER_MANAGEMENT",
    featureKey: "USER_MANAGEMENT",
    path: "/dashboard/userManagement",
    label: "User Management",
  },
  {
    moduleKey: "SET_UP_BUSINESS",
    featureKey: "SET_UP_BUSINESS",
    path: "/dashboard/setupBusiness",
    label: "Setup Business",
  },
];

/**
 * Routes that carry no module of their own and are never permission-gated:
 * the landing dashboard and Settings. (Stock Management and Reports have no
 * backend module either, but stay behind the existing business-registration
 * lock rather than being opened here.)
 */
export const UNGATED_PATHS = ["/dashboard", "/dashboard/settings"];

/** The backend module a screen's grants are issued under. */
export const grantModuleOf = (route: ModuleRoute): string =>
  route.grantModuleKey ?? route.moduleKey;

/**
 * The backend modules behind a set of screens, deduplicated — what the role
 * permission picker filters GET /modules/all by.
 */
export const grantModuleKeysFor = (moduleKeys: Iterable<ModuleKey>): string[] => {
  const wanted = new Set(moduleKeys);
  return Array.from(
    new Set(
      MODULE_ROUTES.filter((route) => wanted.has(route.moduleKey)).map(grantModuleOf)
    )
  );
};

/** Permissions indexed as "MODULE/FEATURE" -> the actions granted on it. */
export type PermissionIndex = Map<string, Set<string>>;

const featureKeyOf = (moduleKey: string, featureKey: string) =>
  `${moduleKey}/${featureKey}`;

export const buildPermissionIndex = (permissions: string[]): PermissionIndex => {
  const index: PermissionIndex = new Map();

  permissions.forEach((entry) => {
    const [moduleKey, featureKey, action] = entry.split("/");
    if (!moduleKey || !featureKey || !action) return;

    const key = featureKeyOf(moduleKey, featureKey);
    const actions = index.get(key) ?? new Set<string>();
    actions.add(action);
    index.set(key, actions);
  });

  return index;
};

export const can = (
  index: PermissionIndex,
  moduleKey: string,
  featureKey: string,
  action: PermissionAction
): boolean => !!index.get(featureKeyOf(moduleKey, featureKey))?.has(action);

/** Every action granted on one feature — for gating a row of controls at once. */
export const actionsFor = (
  index: PermissionIndex,
  moduleKey: string,
  featureKey: string
): Set<string> => index.get(featureKeyOf(moduleKey, featureKey)) ?? new Set();

/**
 * VIEW is the gate for a whole module: the matrix couples the other actions to
 * it (checking CREATE checks VIEW, clearing VIEW clears the rest), so a module
 * without VIEW is one the user should not reach at all.
 */
export const canViewModule = (
  index: PermissionIndex,
  route: ModuleRoute
): boolean => can(index, grantModuleOf(route), route.featureKey, "VIEW");

/** Longest-prefix match, so nested routes resolve to their module. */
export const routeForPath = (pathname: string): ModuleRoute | null => {
  const matches = MODULE_ROUTES.filter(
    (route) => pathname === route.path || pathname.startsWith(`${route.path}/`)
  );
  if (matches.length === 0) return null;

  return matches.reduce((longest, route) =>
    route.path.length > longest.path.length ? route : longest
  );
};

const normalizeRole = (roleName?: string | null): string =>
  (roleName || "").toLowerCase().replace(/[^a-z]/g, "");

// How a role reads on screen where it differs from the stored name
// ("ADMIN" / "DESKROLE" in the DB). Display only: access checks still use the raw name.
const ROLE_DISPLAY_NAMES: Record<string, string> = {
  admin: "Manager",
  deskrole: "Pharmacist",
};

export const roleDisplayName = (roleName?: string | null): string =>
  ROLE_DISPLAY_NAMES[normalizeRole(roleName)] ?? (roleName || "");

export const isWarehouseManagerRole = (roleName?: string | null): boolean =>
  normalizeRole(roleName) === "warehousemanager";

export const isSuperAdminRole = (roleName?: string | null): boolean =>
  normalizeRole(roleName) === "superadmin";

/**
 * A single-location organization runs one store: there is nothing to add, and
 * no warehouse for anyone to manage. Derived from organizationType on
 * GET /organization/getUserOrganization ("Single" / "Multiple").
 */
export const isSingleLocationOrganization = (
  organizationType?: string | null
): boolean => (organizationType || "").trim().toLowerCase() === "single";

/**
 * A Super Admin oversees the whole organization, so the per-action grants are
 * not applied to that role — it may do anything inside a module it can reach.
 * Which modules it can reach is still decided by `availableModuleKeys`.
 */
export const bypassesPermissionChecks = (roleName?: string | null): boolean =>
  isSuperAdminRole(roleName);

export interface OrganizationShape {
  /**
   * null while the organization has not loaded, or if the lookup could not
   * resolve a boolean. The rules read a null as false (decentralized); the
   * initial-load flash is prevented separately by `organizationLoaded`, which
   * holds org-dependent modules blank until the lookup settles.
   */
  centralizedInventory: boolean | null;
  organizationType?: string | null;
  /** Used as a last-resort label for the location scope in the header. */
  organizationName?: string | null;
}

/**
 * Which modules this organization and role can have at all, before the token's
 * grants are consulted. This is the "shape" half of access:
 *
 *  - centralized inventory: stock moves warehouse -> store, so purchasing is
 *    done at the warehouse (Warehouse Manager only) and the store side works
 *    through Warehouse Receipt / Inter Store Transfer.
 *  - decentralized: each store purchases for itself and none of the three
 *    warehouse modules apply to anyone.
 *
 * Suppliers and Supplier Payment follow purchasing: with a warehouse they live
 * on the warehouse side only (Warehouse Manager, or a Super Admin acting as the
 * warehouse); without one, each store keeps its own. Stock Adjustment works on
 * whichever location is current, so it is on both sides.
 *
 * Effective access is this set intersected with the token's permissions, so a
 * grant the organization's shape rules out is still withheld.
 */
export const availableModuleKeys = (
  roleName: string | null | undefined,
  organization: OrganizationShape,
  opts?: { actingAsWarehouse?: boolean }
): Set<ModuleKey> => {
  // A settled-but-unknown organization shape (null) is read as decentralized
  // (false): purchasing then belongs to the store. This only decides the
  // failed/absent case — during the initial load the org-dependent modules are
  // still withheld via `organizationLoaded`, so nothing flashes before the
  // lookup returns.
  const centralized = organization.centralizedInventory ?? false;
  const isWarehouseManager = isWarehouseManagerRole(roleName);

  if (isSuperAdminRole(roleName)) {
    // A Super Admin can step into a warehouse and operate it the way a Warehouse
    // Manager does — but only with centralized inventory, where warehouses exist
    // at all. In that mode they get the warehouse flows (Distribution, Purchase,
    // Products) plus the org-wide screens the role always keeps.
    if (opts?.actingAsWarehouse && centralized === true) {
      return new Set<ModuleKey>([
        "PRODUCTS",
        "WAREHOUSE_DISTRIBUTION",
        "PURCHASE",
        "PURCHASE_RETURN",
        "STOCK_RETURN_RECEIPT",
        "STOCK_INDENT",
        "STOCK_ADJUSTMENT",
        "SUPPLIER_MASTER",
        "SUPPLIER_PAYMENT",
        "USER_MANAGEMENT",
        "SET_UP_BUSINESS",
      ]);
    }

    // In the ordinary pharmacy context, purchasing still follows the
    // organization's inventory shape rather than the role: under centralized
    // inventory buying physically happens at the warehouse, so Purchase is
    // withheld and the store side works through Warehouse Receipt / Inter Store
    // Transfer; under decentralized inventory each store purchases for itself.
    // Warehouse Distribution is reached by switching into a warehouse (above).
    const keys: ModuleKey[] = [
      "SALES",
      "SALES_RETURN",
      "PRODUCTS",
      "STOCK_ADJUSTMENT",
      "USER_MANAGEMENT",
      "SET_UP_BUSINESS",
    ];
    // The warehouse pair only exists at all with centralized inventory, and
    // Purchase only without it — each is withheld when its inventory shape does
    // not apply, that being the organization having no such flow rather than
    // the role lacking rights.
    // Stock Return sends a pharmacy's stock back to its warehouse, so it joins
    // the warehouse pair on the pharmacy side and is gone once acting as one.
    if (centralized === true) {
      keys.push(
        "WAREHOUSE_RECEIPT",
        "INTER_STORE_TRANSFER",
        "STOCK_INDENT",
        "WAREHOUSE_STOCK_RETURN"
      );
    } else if (centralized === false) {
      keys.push("PURCHASE", "PURCHASE_RETURN", "SUPPLIER_MASTER", "SUPPLIER_PAYMENT");
    }
    return new Set(keys);
  }

  if (isWarehouseManager) {
    const keys: ModuleKey[] = ["PRODUCTS"];
    // Purchase (and the suppliers it buys from) belongs to the warehouse only
    // while inventory is centralized. Stock returns and stock indents from the
    // pharmacies are received here, at the warehouse.
    if (centralized === true)
      keys.push(
        "WAREHOUSE_DISTRIBUTION",
        "PURCHASE",
        "PURCHASE_RETURN",
        "STOCK_RETURN_RECEIPT",
        "STOCK_INDENT",
        "STOCK_ADJUSTMENT",
        "SUPPLIER_MASTER",
        "SUPPLIER_PAYMENT"
      );
    return new Set(keys);
  }

  const keys: ModuleKey[] = [
    "SALES",
    "SALES_RETURN",
    "PRODUCTS",
    "STOCK_ADJUSTMENT",
    "USER_MANAGEMENT",
    "SET_UP_BUSINESS",
  ];

  if (centralized === true) {
    keys.push(
      "WAREHOUSE_RECEIPT",
      "INTER_STORE_TRANSFER",
      "STOCK_INDENT",
      "WAREHOUSE_STOCK_RETURN"
    );
  } else if (centralized === false) {
    keys.push("PURCHASE", "PURCHASE_RETURN", "SUPPLIER_MASTER", "SUPPLIER_PAYMENT");
  }

  return new Set(keys);
};

/**
 * Modules whose availability hinges on `centralizedInventory`. A guard waits for
 * the organization before judging one of these, and lets the rest through
 * immediately — no reason to hold up Sales for a lookup it does not depend on.
 */
const ORGANIZATION_DEPENDENT_MODULES = new Set<ModuleKey>([
  "PURCHASE",
  "PURCHASE_RETURN",
  "WAREHOUSE_DISTRIBUTION",
  "WAREHOUSE_RECEIPT",
  "INTER_STORE_TRANSFER",
  "STOCK_INDENT",
  "WAREHOUSE_STOCK_RETURN",
  "STOCK_RETURN_RECEIPT",
  "SUPPLIER_MASTER",
  "SUPPLIER_PAYMENT",
]);

/**
 * Modules a store has only when it purchases for itself — available without
 * centralized inventory, warehouse-only with it.
 */
const STORE_PURCHASING_MODULES = new Set<ModuleKey>([
  "PURCHASE",
  "PURCHASE_RETURN",
  "SUPPLIER_MASTER",
  "SUPPLIER_PAYMENT",
]);

export const dependsOnOrganization = (moduleKey: ModuleKey): boolean =>
  ORGANIZATION_DEPENDENT_MODULES.has(moduleKey);

/**
 * Modules a Super Admin sees listed but *locked* rather than hidden: the flow
 * exists for this organization yet is not the role's to operate. Under
 * centralized inventory that is Warehouse Distribution (the Warehouse Manager's
 * screen) and Purchase (buying happens at the warehouse, not the store) — both
 * shown with a padlock and their reason. Without centralized inventory none
 * apply: the warehouse pair does not exist to lock, and store Purchase is a
 * module the Super Admin can actually use, so it is shown unlocked.
 *
 * Nothing is locked once the Super Admin has switched into a warehouse: there
 * the same Warehouse Distribution and Purchase are theirs to operate, so they
 * are available rather than padlocked.
 */
export const superAdminLockedModules = (
  organization: OrganizationShape,
  actingAsWarehouse = false
): Set<ModuleKey> =>
  !actingAsWarehouse && (organization.centralizedInventory ?? false) === true
    ? new Set<ModuleKey>(["WAREHOUSE_DISTRIBUTION", "PURCHASE", "PURCHASE_RETURN"])
    : new Set<ModuleKey>();

/**
 * Whether this user may switch into a warehouse and operate it. Only a Super
 * Admin, and only under centralized inventory — without it there are no
 * warehouses to step into. Gates the navbar's Pharmacy/Warehouse toggle.
 */
export const canActAsWarehouse = (
  roleName: string | null | undefined,
  organization: OrganizationShape
): boolean =>
  isSuperAdminRole(roleName) &&
  (organization.centralizedInventory ?? false) === true;

/**
 * Why a module was withheld, in the user's terms. Returns null when the module
 * is in fact available.
 */
export const denialReason = (
  route: ModuleRoute,
  roleName: string | null | undefined,
  organization: OrganizationShape,
  actingAsWarehouse = false
): string | null => {
  if (
    availableModuleKeys(roleName, organization, { actingAsWarehouse }).has(
      route.moduleKey
    )
  ) {
    return null;
  }

  const centralized = organization.centralizedInventory ?? false;
  const isStorePurchasing = STORE_PURCHASING_MODULES.has(route.moduleKey);

  if (
    centralized === false &&
    !isStorePurchasing &&
    dependsOnOrganization(route.moduleKey)
  ) {
    return `${route.label} is available only with centralized inventory.`;
  }

  if (isStorePurchasing && centralized === true) {
    return route.moduleKey === "SUPPLIER_MASTER" ||
      route.moduleKey === "SUPPLIER_PAYMENT"
      ? "Suppliers are managed at the warehouse for centralized inventory."
      : "Purchasing is handled at the warehouse for centralized inventory.";
  }

  if (route.moduleKey === "WAREHOUSE_DISTRIBUTION") {
    return `${route.label} is available to the Warehouse Manager role.`;
  }

  if (isSuperAdminRole(roleName) && dependsOnOrganization(route.moduleKey)) {
    return `${route.label} is available only with centralized inventory.`;
  }

  return `${route.label} is not available for your role.`;
};

/**
 * A module is reachable only if the organization allows it and the token grants
 * VIEW.
 *
 * `permissionsDescribed` is false for a token minted before the backend started
 * stamping the claim. Such a session is gated by the organization's shape alone
 * rather than being shown an empty sidebar — the same fail-open the middleware
 * applies, kept in one place so the two cannot disagree.
 */
export const isModuleAvailable = (
  route: ModuleRoute,
  index: PermissionIndex,
  roleName: string | null | undefined,
  organization: OrganizationShape,
  permissionsDescribed = true,
  actingAsWarehouse = false
): boolean =>
  availableModuleKeys(roleName, organization, { actingAsWarehouse }).has(
    route.moduleKey
  ) &&
  (!permissionsDescribed ||
    bypassesPermissionChecks(roleName) ||
    canViewModule(index, route));
