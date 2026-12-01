"use client";

import Button from "@/app/components/common/Button";
import { showToast } from "@/app/components/common/Toast";
import { getWarehouseById, updateWarehouse } from "@/services/SetupWarehouseService";
import { EMPTY_WAREHOUSE, WarehouseDetails } from "@/types/SetupWarehouseData";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import SetupWarehouse from "./SetupWarehouse";

interface EditWarehouseProps {
  warehouseId: string;
}

// Same format rules SetupWarehouse applies while typing, re-checked on save so
// an invalid value can't be submitted.
const FORMAT_RULES: Partial<Record<keyof WarehouseDetails, [RegExp, string]>> = {
  warehouseName: [/^[a-zA-Z0-9 ]+$/, "Only letters and numbers are allowed."],
  warehouseCode: [/^[a-zA-Z0-9-]+$/, "Only letters, numbers and hyphens are allowed."],
  contactPersonName: [/^[a-zA-Z ]+$/, "Only letters are allowed."],
};

// Edits an organization's central warehouse, reusing the warehouse form from
// the business setup flow, prefilled from GET /warehouse/{warehouseId}.
// Reached from the Warehouse Details card on the dashboard.
export default function EditWarehouse({ warehouseId }: EditWarehouseProps) {
  const router = useRouter();
  const [warehouse, setWarehouse] = useState<WarehouseDetails>(EMPTY_WAREHOUSE);
  const [isActive, setIsActive] = useState<boolean | undefined>(undefined);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [saving, setSaving] = useState(false);

  const backToDashboard = () => router.push("/dashboard/setupBusiness");

  useEffect(() => {
    let cancelled = false;
    getWarehouseById(warehouseId).then((wh) => {
      if (cancelled) return;
      if (!wh) {
        setNotFound(true);
      } else {
        setWarehouse({
          warehouseId: wh.warehouseId,
          warehouseName: wh.warehouseName || "",
          warehouseCode: wh.warehouseCode || "",
          warehouseAddress: wh.warehouseAddress || "",
          contactPersonName: wh.contactPersonName || "",
          mobileNumber: wh.mobileNumber || "",
        });
        setIsActive(wh.isActive);
      }
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [warehouseId]);

  const validate = () => {
    const next: Record<string, string> = {};
    if (!warehouse.warehouseName.trim()) next.warehouseName = "Warehouse name is required.";
    if (!warehouse.warehouseAddress.trim()) next.warehouseAddress = "Address is required.";
    if (warehouse.mobileNumber && warehouse.mobileNumber.length !== 10) {
      next.mobileNumber = "Mobile number must be 10 digits.";
    }
    (Object.keys(FORMAT_RULES) as (keyof WarehouseDetails)[]).forEach((field) => {
      const value = String(warehouse[field] ?? "").trim();
      const [regex, message] = FORMAT_RULES[field]!;
      if (!next[field] && value && !regex.test(value)) next[field] = message;
    });
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSave = async () => {
    if (!validate()) return;
    setSaving(true);
    try {
      await updateWarehouse(warehouseId, {
        ...warehouse,
        warehouseName: warehouse.warehouseName.trim(),
        warehouseCode: warehouse.warehouseCode.trim(),
        warehouseAddress: warehouse.warehouseAddress.trim(),
        contactPersonName: warehouse.contactPersonName.trim(),
        ...(isActive !== undefined ? { isActive } : {}),
      });
      showToast.success("Warehouse updated successfully!");
      backToDashboard();
    } catch (err: any) {
      showToast.error(err?.message || "Failed to update warehouse.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600"></div>
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 min-h-[400px] text-pneutral-500">
        Warehouse not found.
        <Button variant="outline" onClick={backToDashboard}>
          Back
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="text-h4 font-semibold text-pneutral-900">
        Central Warehouse Details
      </div>

      <SetupWarehouse
        manageCentrally={true}
        setManageCentrally={() => {}}
        warehouse={warehouse}
        setWarehouse={setWarehouse}
        showWarehouseForm
        errors={errors}
      />

      <div className="mt-1 flex justify-end gap-4">
        <Button variant="outline" onClick={backToDashboard} disabled={saving}>
          Cancel
        </Button>
        <Button variant="primary" className="w-[210px]" onClick={handleSave} loading={saving}>
          Save
        </Button>
      </div>
    </div>
  );
}
