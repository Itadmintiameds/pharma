import Image from "next/image";
import { OrganizationWarehouse } from "@/types/SetupWarehouseData";

interface WarehouseDetailsModalProps {
  isOpen: boolean;
  onClose: () => void;
  warehouse: OrganizationWarehouse | null;
}

// Read-only view of an organization's warehouse, opened from the Warehouse
// Details card on the dashboard. Styled to match PharmacyDetailsModal.
export default function WarehouseDetailsModal({
  isOpen,
  onClose,
  warehouse,
}: WarehouseDetailsModalProps) {
  if (!isOpen || !warehouse) return null;

  const active = warehouse.isActive !== false;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-2xl rounded-2xl bg-white p-6 shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex justify-between items-center border-b border-gray-200 pb-4">
          <div>
            <h2 className="text-2xl font-bold text-gray-900">
              {warehouse.warehouseName || "Warehouse Details"}
            </h2>
            {warehouse.warehouseCode && (
              <p className="text-sm text-gray-500 mt-1">
                {warehouse.warehouseCode}
              </p>
            )}
          </div>
          <div className="flex items-center gap-3">
            <span
              className={`inline-flex items-center h-[22px] px-3 rounded-lg text-label-l2 font-medium ${
                active
                  ? "bg-[#DCF7CB] text-[#409600]"
                  : "bg-[#ECECEC] text-[#404040]"
              }`}
            >
              {active ? "Active" : "Inactive"}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="p-2 hover:bg-gray-100 rounded-full transition-colors"
            >
              <Image
                src="/PharmacyDetails/CloseIcon.svg"
                alt="Close"
                width={16}
                height={16}
              />
            </button>
          </div>
        </div>

        {/* Content */}
        <section className="py-4">
          <h3 className="text-lg font-semibold text-gray-800 mb-3">
            Warehouse Details
          </h3>
          <div className="grid grid-cols-2 gap-4 text-sm text-gray-600">
            <div>
              <span className="font-medium text-gray-900">Name: </span>
              {warehouse.warehouseName || "-"}
            </div>
            <div>
              <span className="font-medium text-gray-900">Code: </span>
              {warehouse.warehouseCode || "-"}
            </div>
            <div>
              <span className="font-medium text-gray-900">Contact Person: </span>
              {warehouse.contactPersonName || "-"}
            </div>
            <div>
              <span className="font-medium text-gray-900">Mobile: </span>
              {warehouse.mobileNumber || "-"}
            </div>
            <div className="col-span-2">
              <span className="font-medium text-gray-900">Address: </span>
              {warehouse.warehouseAddress || "-"}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
