import {
  WarehouseReturn,
  WarehouseReturnPage,
  WarehouseReturnPageParams,
  WarehouseReturnReceivePayload,
} from '@/types/WarehouseStockReturn';
import api from '@/utils/api';
import { handleApiError } from '@/utils/errorHandler';


// Create a new warehouse return
export const createWarehouseReturn = async (
  payload: WarehouseReturn
): Promise<WarehouseReturn> => {
  try {
    const response = await api.post(
      '/warehouse-return/create',
      payload
    );

    return response.data;
  } catch (error) {
    throw handleApiError(
      error,
      'Failed to create the warehouse return.'
    );
  }
};

// One page of the warehouse returns at the caller's pharmacy (raised) or
// warehouse (received), newest first, searched and filtered on the server.
// page is zero-based.
export const getWarehouseReturnPage = async ({
  page,
  size,
  search,
  stockReturnType,
  status,
  fromDate,
  toDate,
  fromPharmacyId,
}: WarehouseReturnPageParams): Promise<WarehouseReturnPage> => {
  try {
    const response = await api.get('/warehouse-return/getAll', {
      params: {
        page,
        size,
        // Left out when empty, so the server applies no filter.
        ...(search?.trim() ? { search: search.trim() } : {}),
        ...(stockReturnType ? { stockReturnType } : {}),
        ...(status ? { status } : {}),
        ...(fromDate ? { fromDate } : {}),
        ...(toDate ? { toDate } : {}),
        ...(fromPharmacyId ? { fromPharmacyId } : {}),
      },
    });

    return response.data;
  } catch (error) {
    throw handleApiError(
      error,
      'Failed to fetch warehouse returns.'
    );
  }
};

// Fetch a single warehouse return by ID
export const getWarehouseReturnById = async (
  warehouseReturnId: number | string
): Promise<WarehouseReturn> => {
  try {
    const response = await api.get(
      `/warehouse-return/getById/${warehouseReturnId}`
    );

    return response.data;
  } catch (error) {
    throw handleApiError(
      error,
      'Failed to fetch the warehouse return.'
    );
  }
};

// Dispatch a warehouse return
// No request body is required.
//
// Backend:
// PUT /warehouse-return/{warehouseReturnId}/dispatch
//
// The backend will:
// - Set dispatchQuantity = returnQuantity
// - Deduct stock from pharmacy inventory
// - Change status to PENDING_RECEIPT
export const dispatchWarehouseReturn = async (
  warehouseReturnId: number | string
): Promise<WarehouseReturn> => {
  try {
    const response = await api.put(
      `/warehouse-return/${warehouseReturnId}/dispatch`
    );

    return response.data;
  } catch (error) {
    throw handleApiError(
      error,
      'Failed to dispatch the warehouse return.'
    );
  }
};

// Receive a warehouse return
//
// Backend:
// PUT /warehouse-return/{warehouseReturnId}/receive
//
// The request body is the WarehouseReturnDto, so we send
// the updated warehouse return object.
export const receiveWarehouseReturn = async (
  warehouseReturnId: number | string,
  payload: WarehouseReturnReceivePayload
): Promise<WarehouseReturn> => {
  try {
    const response = await api.put(
      `/warehouse-return/${warehouseReturnId}/receive`,
      payload
    );

    return response.data;
  } catch (error) {
    throw handleApiError(
      error,
      'Failed to receive the warehouse return.'
    );
  }
};

// Submit a warehouse return (e.g. from DRAFT to PENDING_RECEIPT with edited details)
export const submitWarehouseReturn = async (
  warehouseReturnId: number | string,
  payload: any
): Promise<WarehouseReturn> => {
  try {
    const response = await api.put(
      `/warehouse-return/${warehouseReturnId}/submit`,
      payload
    );

    return response.data;
  } catch (error) {
    throw handleApiError(
      error,
      'Failed to submit the warehouse return.'
    );
  }
};