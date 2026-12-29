"use client";

import React from "react";
import type { PaymentMode } from "@/types/BillingData";
import { PAYMENT_MODE_LABELS } from "@/utils/paymentModes";

const MODE_ICONS: Record<PaymentMode, string> = {
  CASH: "/Billing/Cash.svg",
  UPI: "/Billing/UPI.svg",
  CARD: "/Billing/CARD.svg",
  CREDIT: "/Billing/CARD.svg",
};

interface PaymentModePickerProps {
  modes: PaymentMode[];
  /** Empty until a mode is picked. */
  value: PaymentMode | "";
  onChange: (mode: PaymentMode) => void;
  /** Modes shown but not selectable, with the reason as their tooltip. */
  disabledModes?: PaymentMode[];
  disabledReason?: string;
}

/** The payment mode boxes, shared by the single and the split payment forms. */
const PaymentModePicker: React.FC<PaymentModePickerProps> = ({
  modes,
  value,
  onChange,
  disabledModes = [],
  disabledReason,
}) => (
  <div className="flex items-center gap-[16px] flex-wrap sm:flex-nowrap">
    {modes.map((mode) => {
      const isSelected = value === mode;
      const isDisabled = disabledModes.includes(mode);
      return (
        <button
          key={mode}
          type="button"
          aria-pressed={isSelected}
          disabled={isDisabled}
          title={isDisabled ? disabledReason : undefined}
          onClick={() => onChange(mode)}
          className={`w-[98px] h-[102px] rounded-[12px] p-[12px] flex flex-col items-center justify-center gap-[8px] border transition-all ${
            isDisabled
              ? "border-[#D5D5D4] bg-sneutral-100 opacity-50 cursor-not-allowed"
              : isSelected
              ? "border-[#378200] bg-[#DCF7CB] shadow-2xs cursor-pointer"
              : "border-[#D5D5D4] bg-white hover:bg-pneutral-50 cursor-pointer"
          }`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={MODE_ICONS[mode]}
            alt=""
            className="h-[34px] w-auto object-contain"
          />
          <span
            className={`text-[14px] leading-none ${
              isSelected
                ? "font-bold text-[#378200]"
                : "font-semibold text-[#1E1E1D]"
            }`}
          >
            {PAYMENT_MODE_LABELS[mode]}
          </span>
        </button>
      );
    })}
  </div>
);

export default PaymentModePicker;
