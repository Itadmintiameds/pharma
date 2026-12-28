import api from '@/utils/api';

export class ProductService {
  static async onboardProduct(payload: any) {
    try {
      const response = await api.post('/product/onboard', payload);
      return response.data;
    } catch (error) {
      console.error('Error onboarding product:', error);
      throw error;
    }
  }

  /**
   * Edits a product that is already onboarded.
   *
   * Only the fields that actually changed belong in `payload` — the backend
   * applies whatever it is given. The one exception is the identifiers: a
   * `packagingDetails` entry must carry its `packagingId` and a `batchDetails`
   * entry its `batchId`, otherwise the backend reads the entry as a new package
   * or batch and creates a second one alongside the original. See
   * buildProductUpdatePayload, which assembles exactly that shape.
   */
  static async updateProduct(productId: string, payload: any) {
    try {
      const response = await api.put(`/product/${productId}`, payload);
      return response.data;
    } catch (error) {
      console.error(`Error updating product ${productId}:`, error);
      throw error;
    }
  }

  /**
   * Masters → Products edit. Same body, headers and response as updateProduct
   * (it runs the same backend service), but behind the PRODUCTS / PRODUCTS /
   * EDIT permission — users without it get 403, Super Admin always passes.
   * The purchase flow keeps using updateProduct (PUT /product/{productId}).
   */
  static async editProductMaster(productId: string, payload: any) {
    try {
      const response = await api.put(`/product/${productId}/edit`, payload);
      return response.data;
    } catch (error) {
      console.error(`Error editing product ${productId}:`, error);
      throw error;
    }
  }

  /** Every product (GET /product), each with its productCategoryId, name and brand. */
  static async getAllProducts() {
    try {
      const response = await api.get('/product');
      return response.data?.data ?? [];
    } catch (error) {
      console.error('Error fetching products:', error);
      throw error;
    }
  }

  /** One product (GET /product/{productId}), in the same shape as getAllProducts' items. */
  static async getProductById(productId: string) {
    try {
      const response = await api.get(`/product/${productId}`);
      return response.data?.data ?? null;
    } catch (error) {
      console.error(`Error fetching product ${productId}:`, error);
      throw error;
    }
  }

  static async getAllBatches() {
    try {
      const response = await api.get('/product/batches');
      return response.data;
    } catch (error) {
      console.error('Error fetching batches:', error);
      throw error;
    }
  }

  // Batches at the current location whose batch number contains the given text
  static async searchBatchesByBatchNumber(batchNumber: string) {
    try {
      const response = await api.get('/product/batches', { params: { batchNumber } });
      return response.data;
    } catch (error) {
      console.error('Error searching batches:', error);
      throw error;
    }
  }

  // Batches at a specific pharmacy rather than the caller's currently active one —
  // e.g. the source pharmacy chosen for a pharmacy-to-pharmacy transfer, which may
  // differ from the pharmacy the caller is scoped to via X-Pharmacy-Id.
  static async getBatchesForPharmacy(pharmacyId: string) {
    try {
      const response = await api.get(`/product/batches/pharmacy/${pharmacyId}`);
      return response.data;
    } catch (error) {
      console.error(`Error fetching batches for pharmacy ${pharmacyId}:`, error);
      throw error;
    }
  }

  static async getBatchById(batchId: string) {
    try {
      const response = await api.get(`/product/batch/${batchId}`);
      return response.data;
    } catch (error) {
      console.error(`Error fetching batch details for ${batchId}:`, error);
      throw error;
    }
  }

  static async checkBatchExists(batchNumber: string, productId: string, packagingId: string) {
    try {
      const response = await api.get('/product/batchExists', {
        params: { batchNumber, productId, packagingId }
      });
      return response.data;
    } catch (error) {
      console.error(`Error checking if batch ${batchNumber} exists:`, error);
      throw error;
    }
  }

  // Checks whether a product with the same name (and optionally brand/HSN)
  // already exists for the caller's organization, so the wizard can warn the
  // user before they proceed past the Product Details step.
  static async checkProductExists(productName: string, brandName?: string, hsnNo?: string) {
    try {
      const response = await api.get('/product/exists', {
        params: { productName, brandName, hsnNo }
      });
      return response.data as { exists: boolean; message: string };
    } catch (error) {
      console.error(`Error checking if product ${productName} exists:`, error);
      throw error;
    }
  }

  static async getMoleculeStrengths() {
    try {
      const response = await api.get('/moleculeStrength');
      return response.data;
    } catch (error) {
      console.error('Error fetching molecule strengths:', error);
      throw error;
    }
  }
}

