export type SupplierStatus = "ACTIVE" | "INACTIVE" | "BLOCKED";

export interface SupplierData {
  supplierId?: number;
  pharmacyId?: string;
  warehouseId?: string;
  supplierName: string;
  status?: SupplierStatus;

  dlno?: string;
  gstinNo?: string;
  panNo?: string;
  dlExpiryDate?: string;
  issuingAuthority?: string;
  fssaiNo?: string;

  contactPersonName?: string;
  mobileNumber?: number;
  supplierEmail?: string;

  address?: string;
  buildingNo?: string;
  pincode?: number;
  city?: string;
  district?: string;
  state?: string;

  bankName?: string;
  accountHolderName?: string;
  accountNumber?: number;
  ifscCode?: string;

  createdBy?: string;
  createdAt?: string;
  modifiedBy?: string;
  modifiedAt?: string;
}

// One page of GET /supplier/page (PageResponse.java). page is zero-based.
export interface SupplierPage {
  content: SupplierData[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

// Query params for GET /supplier/page. Empty values are left out.
export interface SupplierPageParams {
  page: number;
  size: number;
  search?: string;
  /** "Active" (anything not INACTIVE), "Inactive" or "Blocked" */
  status?: string;
  /** Exact state, as GET /supplier/filter-options lists it */
  state?: string;
}

// GET /supplier/filter-options
export interface SupplierFilterOptions {
  states: string[];
}
