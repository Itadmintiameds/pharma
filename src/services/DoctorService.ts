import api from '@/utils/api';
import { handleApiError } from '@/utils/errorHandler';
import { DoctorRecord } from '@/types/BillingData';

/** One page of the selected pharmacy's referring doctors, by name. */
export interface DoctorPage {
  content: DoctorRecord[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

/**
 * page is zero-based; size defaults to 20 on the server (max 100). search
 * matches the doctor's name, ignoring case, spaces and punctuation.
 */
export const getDoctorPage = async (params: {
  page: number;
  size: number;
  search?: string;
}): Promise<DoctorPage> => {
  try {
    const response = await api.get('/doctor/allDoctor', { params });
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch doctors.');
  }
};

export const getDoctorById = async (
  doctorId: number | string
): Promise<DoctorRecord> => {
  try {
    const response = await api.get(`/doctor/getById/${doctorId}`);
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch doctor.');
  }
};

export const createDoctor = async (
  doctorName: string
): Promise<DoctorRecord> => {
  try {
    const response = await api.post('/doctor/create', { doctorName });
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to create doctor.');
  }
};
