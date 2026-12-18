import api from '@/utils/api';
import { handleApiError } from '@/utils/errorHandler';
import {
  SupplierData,
  SupplierFilterOptions,
  SupplierPage,
  SupplierPageParams,
} from '@/types/SupplierData';

// Create a new supplier
export const createSupplier = async (data: SupplierData): Promise<SupplierData> => {
  try {
    const response = await api.post('/supplier/create', data);
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to create supplier.');
  }
};

// Fetch all suppliers for the selected pharmacy
export const getAllSupplier = async (): Promise<SupplierData[]> => {
  try {
    const response = await api.get('/supplier/allSupplier');
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch suppliers.');
  }
};

// Supplier list screen: one page of the selected location's suppliers, filtered
// on the server. getAllSupplier stays for dropdowns that need every supplier.
export const getSupplierPage = async ({
  page,
  size,
  search,
  status,
  state,
}: SupplierPageParams): Promise<SupplierPage> => {
  try {
    const response = await api.get('/supplier/page', {
      params: {
        page,
        size,
        // Left out when empty, so the server applies no filter.
        ...(search?.trim() ? { search: search.trim() } : {}),
        ...(status ? { status } : {}),
        ...(state ? { state } : {}),
      },
    });
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch suppliers.');
  }
};

// States the selected location's suppliers are in, for the state filter.
export const getSupplierFilterOptions = async (): Promise<SupplierFilterOptions> => {
  try {
    const response = await api.get('/supplier/filter-options');
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch supplier filter options.');
  }
};

// Suppliers of one given pharmacy or warehouse, rather than the location selected
// in the navbar. Suppliers belong to a single location, so reports spanning several
// locations call this once per location.
export const getSuppliersForLocation = async (
  location: { pharmacyId: string } | { warehouseId: string }
): Promise<SupplierData[]> => {
  try {
    const response = await api.get('/supplier/allSupplier', {
      headers:
        'warehouseId' in location
          ? { 'X-Warehouse-Id': location.warehouseId }
          : { 'X-Pharmacy-Id': location.pharmacyId },
    });
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch suppliers.');
  }
};

// Fetch a single supplier by id
export const getSupplierById = async (supplierId: number | string): Promise<SupplierData> => {
  try {
    const response = await api.get(`/supplier/getById/${supplierId}`);
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch supplier.');
  }
};

export type SupplierDuplicateCheckRequest = Pick<
  SupplierData,
  'supplierId' | 'gstinNo' | 'dlno' | 'panNo' | 'fssaiNo'
>;

export interface SupplierDuplicateCheckResponse {
  duplicate: boolean;
  gstinNoExists: boolean;
  dlnoExists: boolean;
  panNoExists: boolean;
  fssaiNoExists: boolean;
  // One per duplicated number, e.g. "GST number already exists for supplier ABC Pharma"
  messages: string[];
}

// Check GST / DL / PAN / FSSAI numbers against the other suppliers of the current
// pharmacy or warehouse. Pass supplierId when editing so the supplier isn't
// reported as a duplicate of itself.
export const checkDuplicateSupplier = async (
  data: SupplierDuplicateCheckRequest
): Promise<SupplierDuplicateCheckResponse> => {
  try {
    const response = await api.post('/supplier/checkDuplicate', data);
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to check for duplicate suppliers.');
  }
};

// Update an existing supplier
export const updateSupplier = async (
  supplierId: number | string,
  data: SupplierData
): Promise<SupplierData> => {
  try {
    const response = await api.put(`/supplier/update/${supplierId}`, data);
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to update supplier.');
  }
};
