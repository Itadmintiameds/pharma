import api from '@/utils/api';
import { handleApiError } from '@/utils/errorHandler';
import {
  CreateWarehouseDistributionRequest,
  DispatchWarehouseDistributionRequest,
  ReceiveWarehouseDistributionRequest,
  WarehouseDistributionData,
  WarehouseDistributionFilterOptions,
  WarehouseDistributionListParams,
  WarehouseDistributionReceiptKpi,
  WarehouseDistributionTransferKpi,
  WarehouseDistributionKpi,
  WarehouseDistributionSummaryPage,
  DistributionPageParams,
  StockIndentInvoice,
  StockIndentInvoiceProduct,
} from '@/types/WarehouseDistributionData';

// Create a distribution / stock-transfer allocation.
// POST /warehouse/create -> WarehouseDistributionController#createAllocation
export const createAllocation = async (
  request: CreateWarehouseDistributionRequest
): Promise<WarehouseDistributionData> => {
  try {
    const response = await api.post('/warehouse/distribution/create', request);
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to create warehouse distribution allocation.');
  }
};

// Preview the allocation number a new allocation will be assigned on create.
// GET /warehouse/distribution/next-allocation-no -> WarehouseDistributionController#nextAllocationNo
export const getNextAllocationNo = async (): Promise<string> => {
  try {
    const response = await api.get('/warehouse/distribution/next-allocation-no');
    return response.data?.allocationNo ?? '';
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch the next allocation number.');
  }
};

// Stock Indent typed on the Create Allocation form -> the purchase invoice no linked
// to it. pharmacyId narrows the match, since older indent numbers can repeat across pharmacies.
// GET /warehouse/distribution/stock-indent-invoice -> WarehouseDistributionController#stockIndentInvoice
export const getStockIndentInvoice = async (
  stockIndentNo: string,
  pharmacyId?: string
): Promise<StockIndentInvoice> => {
  try {
    const response = await api.get<StockIndentInvoice>('/warehouse/distribution/stock-indent-invoice', {
      params: { stockIndentNo, pharmacyId: pharmacyId || undefined },
    });
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch the stock indent.');
  }
};

// Lines of the purchase linked to a Stock Indent, with requested/allocated/pending qty
// and the batch stock available in the source warehouse (all in base units).
// GET /warehouse/distribution/stock-indent/{id}/invoice-products -> #stockIndentInvoiceProducts
export const getStockIndentInvoiceProducts = async (
  stockIndentId: number,
  sourceId: string
): Promise<StockIndentInvoiceProduct[]> => {
  try {
    const response = await api.get<StockIndentInvoiceProduct[]>(
      `/warehouse/distribution/stock-indent/${stockIndentId}/invoice-products`,
      { params: { sourceId } }
    );
    return response.data ?? [];
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch the purchase invoice products.');
  }
};

// Allocations raised against a Stock Indent (newest first), each with its lines.
// GET /warehouse/distribution/stock-indent/{id}/allocations -> #stockIndentAllocations
export const getStockIndentAllocations = async (
  stockIndentId: number | string
): Promise<WarehouseDistributionData[]> => {
  try {
    const response = await api.get<WarehouseDistributionData[]>(
      `/warehouse/distribution/stock-indent/${stockIndentId}/allocations`
    );
    return response.data ?? [];
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch the allocations for this stock indent.');
  }
};

// Transfer Explorer table: one page of this warehouse's distributions (incoming +
// outgoing) as summary rows, filtered on the server.
// GET /warehouse/distribution/warehouse/list -> WarehouseDistributionController#getAll
export const getWarehouseDistributionList = async ({
  sourceId,
  destinationId,
  ...params
}: WarehouseDistributionListParams): Promise<WarehouseDistributionSummaryPage> => {
  try {
    const response = await api.get('/warehouse/distribution/warehouse/list', {
      params: {
        ...distributionPageParams(params),
        ...(sourceId ? { sourceId } : {}),
        ...(destinationId ? { destinationId } : {}),
      },
    });
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch the warehouse distribution list.');
  }
};

// Transfer Explorer store dropdowns: every store at either end of the list.
// GET /warehouse/distribution/warehouse/list/filter-options -> WarehouseDistributionController#getListFilterOptions
export const getWarehouseDistributionFilterOptions =
  async (): Promise<WarehouseDistributionFilterOptions> => {
    try {
      const response = await api.get('/warehouse/distribution/warehouse/list/filter-options');
      return {
        sourceStores: response.data?.sourceStores ?? [],
        destinationStores: response.data?.destinationStores ?? [],
      };
    } catch (error) {
      throw handleApiError(error, 'Failed to fetch the transfer filter options.');
    }
  };

// Transfer Explorer KPIs: totals/completed/pending/ready-to-dispatch over the
// distributions the current store originated, computed server-side.
// GET /warehouse/distribution/warehouse/requested-by/kpi -> WarehouseDistributionController#getRequestedByKpi
export const getRequestedByKpi = async (): Promise<WarehouseDistributionKpi> => {
  try {
    const response = await api.get(
      '/warehouse/distribution/warehouse/requested-by/kpi'
    );
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch warehouse distribution KPIs.');
  }
};

// Query params for the paged distribution lists, empty values left out so the
// server applies no filter.
const distributionPageParams = ({
  page,
  size,
  search,
  status,
  fromDate,
  toDate,
}: DistributionPageParams) => ({
  page,
  size,
  ...(search?.trim() ? { search: search.trim() } : {}),
  ...(status ? { status } : {}),
  ...(fromDate ? { fromDate } : {}),
  ...(toDate ? { toDate } : {}),
});

// Stock-receipt list: one page of distributions where the current store is the
// destination, filtered on the server.
// GET /warehouse/distribution/warehouse/destination -> WarehouseDistributionController#getByDestination
export const getDestinationDistributionPage = async (
  params: DistributionPageParams
): Promise<WarehouseDistributionSummaryPage> => {
  try {
    const response = await api.get('/warehouse/distribution/warehouse/destination', {
      params: distributionPageParams(params),
    });
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch incoming stock distributions.');
  }
};

// Stock-receipt KPIs: pending receipts + today's receipts for the current store as
// destination, computed server-side.
// GET /warehouse/distribution/warehouse/destination/kpi -> WarehouseDistributionController#getDestinationKpi
export const getDestinationReceiptKpi =
  async (): Promise<WarehouseDistributionReceiptKpi> => {
    try {
      const response = await api.get(
        '/warehouse/distribution/warehouse/destination/kpi'
      );
      return response.data;
    } catch (error) {
      throw handleApiError(error, 'Failed to fetch stock receipt KPIs.');
    }
  };

// Full detail of one distribution (header, lines with product/batch/packaging, status history).
// GET /warehouse/distribution/{distributionId} -> WarehouseDistributionController#getById
export const getWarehouseDistribution = async (
  distributionId: number
): Promise<WarehouseDistributionData> => {
  try {
    const response = await api.get(`/warehouse/distribution/${distributionId}`);
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch the distribution details.');
  }
};

// Receive: destination confirms received/damaged quantities (PRODUCTS_DISPATCHED -> STOCK_RECEIVED).
// POST /warehouse/distribution/{distributionId}/receive -> WarehouseDistributionController#receive
export const receiveAllocation = async (
  distributionId: number,
  request: ReceiveWarehouseDistributionRequest
): Promise<WarehouseDistributionData> => {
  try {
    const response = await api.post(
      `/warehouse/distribution/${distributionId}/receive`,
      request
    );
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to confirm stock receipt.');
  }
};

// Inter-store transfer list: one page of distributions where the current store is
// the source, filtered on the server.
// GET /warehouse/distribution/warehouse/source -> WarehouseDistributionController#getBySource
export const getSourceDistributionPage = async (
  params: DistributionPageParams
): Promise<WarehouseDistributionSummaryPage> => {
  try {
    const response = await api.get('/warehouse/distribution/warehouse/source', {
      params: distributionPageParams(params),
    });
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch outgoing stock transfers.');
  }
};

// Inter-store transfer KPIs: lifecycle counts for the current store as source,
// computed server-side.
// GET /warehouse/distribution/warehouse/source/kpi -> WarehouseDistributionController#getSourceKpi
export const getSourceTransferKpi =
  async (): Promise<WarehouseDistributionTransferKpi> => {
    try {
      const response = await api.get('/warehouse/distribution/warehouse/source/kpi');
      return response.data;
    } catch (error) {
      throw handleApiError(error, 'Failed to fetch inter-store transfer KPIs.');
    }
  };

// Dispatch: source stock leaves (DISTRIBUTION_CREATED -> PRODUCTS_DISPATCHED).
// POST /warehouse/distribution/{distributionId}/dispatch -> WarehouseDistributionController#dispatch
export const dispatchAllocation = async (
  distributionId: number,
  request: DispatchWarehouseDistributionRequest
): Promise<WarehouseDistributionData> => {
  try {
    const response = await api.post(
      `/warehouse/distribution/${distributionId}/dispatch`,
      request
    );
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to dispatch the allocation.');
  }
};

export interface DamagedStockNotReturnedItem {
  warehouseDistributionDetailsId: number;
  productId?: string;
  batchId?: string;
  packagingId?: string;
  transferNo: string;
  transferDate: string;
  fromStore: string;
  productName: string;
  batchNo: string;
  expiryDate: string;
  purchaseUnit: string;
  damagedQty: number;
}

// GET /warehouse/distribution/damaged-not-returned
export const getDamagedStockNotReturned = async (): Promise<
  DamagedStockNotReturnedItem[]
> => {
  try {
    const response = await api.get('/warehouse/distribution/damaged-not-returned');
    return response.data ?? [];
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch damaged stock not returned.');
  }
};

