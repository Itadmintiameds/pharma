import { SalesReturnCreatePayload, SalesReturnData, SalesReturnKpiResponse } from '@/types/SalesReturnData';
import api from '@/utils/api';
import { handleApiError } from '@/utils/errorHandler';


// Raise a sales return against a bill. It is Completed on create and the
// stock goes back immediately; amounts are stored as sent.
export const createSalesReturn = async (
  payload: SalesReturnCreatePayload
): Promise<SalesReturnData> => {
  try {
    const response = await api.post('/sales-return/create', payload);
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to create the sales return.');
  }
};

export interface SalesReturnPage {
  content: SalesReturnData[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

export interface SalesReturnPageParams {
  /** Zero-based. */
  page: number;
  size: number;
  /** Return no, bill no, customer name or phone. */
  search?: string;
  /** yyyy-mm-dd, inclusive. */
  fromDate?: string;
  /** yyyy-mm-dd, inclusive. */
  toDate?: string;
  /** WALK_IN, OP_PATIENT, ... */
  customerType?: string;
}

// One page of the selected pharmacy's sales returns, newest first, filtered
// on the server.
export const getSalesReturnPage = async (
  params: SalesReturnPageParams
): Promise<SalesReturnPage> => {
  try {
    const response = await api.get('/sales-return/allSalesReturn', { params });
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch sales returns.');
  }
};

// KPI cards: number of returns and total amount refunded, for the selected pharmacy
export const getSalesReturnKpis = async (): Promise<SalesReturnKpiResponse> => {
  try {
    const response = await api.get('/sales-return/kpi');
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch sales return KPIs.');
  }
};

// Fetch one sales return with its lines
export const getSalesReturnById = async (
  salesReturnId: number | string
): Promise<SalesReturnData> => {
  try {
    const response = await api.get(`/sales-return/${salesReturnId}`);
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch the sales return.');
  }
};
