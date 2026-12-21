import api from '@/utils/api'
import { handleApiError } from '@/utils/errorHandler'
import type { CreateStockIndentPayload, StockIndent } from '@/types/StockIndentData'

// pharma-backend StockIndentController (`/stock-indent`) returns the DTOs
// directly (no `{ data }` wrapper), so `response.data` is the payload itself.

/** POST /stock-indent/create — the server fills in pharmacy, number, date, requester and status. */
export const createStockIndent = async (
  payload: CreateStockIndentPayload
): Promise<StockIndent> => {
  try {
    const response = await api.post<StockIndent>('/stock-indent/create', payload)
    return response.data
  } catch (error) {
    throw handleApiError(error, 'Failed to create stock indent')
  }
}

/** GET /stock-indent/getAll — scoped by the backend to the caller's pharmacy (or warehouse). */
export const getAllStockIndents = async (): Promise<StockIndent[]> => {
  try {
    const response = await api.get<StockIndent[]>('/stock-indent/getAll')
    return response.data ?? []
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch stock indents')
  }
}

/** PUT /stock-indent/{stockIndentId}/close — Super Admin / Warehouse Manager only; the reason is required. */
export const closeStockIndent = async (
  stockIndentId: number | string,
  closureReason: string
): Promise<StockIndent> => {
  try {
    const response = await api.put<StockIndent>(`/stock-indent/${stockIndentId}/close`, { closureReason })
    return response.data
  } catch (error) {
    throw handleApiError(error, 'Failed to close stock indent')
  }
}

/** GET /stock-indent/getById/{stockIndentId} */
export const getStockIndentById = async (
  stockIndentId: number | string
): Promise<StockIndent> => {
  try {
    const response = await api.get<StockIndent>(`/stock-indent/getById/${stockIndentId}`)
    return response.data
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch stock indent')
  }
}
