"use client";

import React, { useEffect, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import ChartCard from "@/app/components/common/ChartCard";
import { getBillingDashboardSummary } from "@/services/BillingService";
import { DailySeriesPoint } from "../dailySeries";
import {
  CustomerTypeSlice,
  PaymentStatusSlice,
} from "./aggregations";

const currency = (value: unknown) =>
  typeof value === "number"
    ? value.toLocaleString(undefined, { maximumFractionDigits: 0 })
    : String(value ?? "");

// A muted, low-saturation triad reads calmer/more premium in a thin ring than
// the raw success/danger/warning tokens used for StatCard icon fills do.
const PAYMENT_STATUS_COLOR: Record<PaymentStatusSlice["status"], string> = {
  PAID: "#4C9A78",
  PARTIAL: "#D6A24C",
  UNPAID: "#C97A6D",
};

// Alternates between the app's primary and secondary purple ramps (globals.css),
// staying in their lighter-middle range (300-600) rather than the dark 700+
// shades — mixing ramps keeps every slice distinguishable while staying in the
// same soft purple family. Most-saturated first so the busiest slice still
// reads boldest and the ring fades out toward pale lilac.
const PURPLE_SHADES = [
  "#9659FD", // secondary-600
  "#B550FA", // primary-600
  "#9F75FC", // secondary-500
  "#C571FF", // primary-500
  "#B08DFC", // secondary-400
  "#D290FF", // primary-400
  "#C4AAFD", // secondary-300
  "#DEAFFF", // primary-300
];

interface LegendEntry {
  value: string;
  color: string;
}

/** Shown in place of a chart when its underlying data has no values yet. */
const NoChartData = ({ height }: { height: number }) => (
  <div className="flex flex-col items-center justify-center gap-1" style={{ height }}>
    <p className="text-p2 font-medium text-pneutral-500">No data to display</p>
    <p className="text-p3 text-pneutral-400">Data will appear here once available</p>
  </div>
);

/** Small, evenly-spaced legend — recharts' default is cramped here. */
const DoughnutLegend = ({ payload }: { payload?: LegendEntry[] }) => (
  <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-2 pt-3">
    {payload?.map((entry) => (
      <div key={entry.value} className="flex items-center gap-2">
        <span
          className="size-2 shrink-0 rounded-full"
          style={{ backgroundColor: entry.color }}
        />
        <span className="text-p2 font-medium tracking-wide text-pneutral-500">
          {entry.value}
        </span>
      </div>
    ))}
  </div>
);

/**
 * Billing-driven charts (daily revenue, payment status, patient visits),
 * shared across role dashboards — fetches its own data so any dashboard can
 * just drop it in.
 */
const SalesOverviewSection = () => {
  const [revenueSeries, setRevenueSeries] = useState<DailySeriesPoint[]>([]);
  const [paymentBreakdown, setPaymentBreakdown] = useState<PaymentStatusSlice[]>([]);
  const [patientVisits, setPatientVisits] = useState<CustomerTypeSlice[]>([]);
  const [loading, setLoading] = useState(true);

  const hasRevenue = revenueSeries.some((point) => point.value > 0);
  const hasPaymentData = paymentBreakdown.some((slice) => slice.count > 0);
  const hasVisitData = patientVisits.some((slice) => slice.count > 0);

  useEffect(() => {
    let cancelled = false;

    getBillingDashboardSummary()
      .then((summary) => {
        if (cancelled) return;
        setRevenueSeries(summary.salesOverview.salesByDay.map((point) => ({
          date: point.date,
          label: new Date(`${point.date}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
          value: point.sales,
        })));
        setPaymentBreakdown(summary.salesOverview.paymentStatus);
        setPatientVisits(summary.salesOverview.patientVisits as CustomerTypeSlice[]);
      })
      .catch((err) => console.error("Failed to load billing data:", err))
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-label-l5 font-medium text-pneutral-900">Sales Overview</h2>
      {loading ? (
        <p className="text-p3 text-pneutral-500">Loading sales data…</p>
      ) : (
        <div className="flex flex-wrap gap-4">
          <div className="min-w-77 flex-1">
            <ChartCard title="Daily Revenue" subtitle="Last 30 days">
              {!hasRevenue ? (
                <NoChartData height={260} />
              ) : (
                <ResponsiveContainer width="100%" height={260}>
                <AreaChart data={revenueSeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="revenueFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--color-secondary-600)" stopOpacity={0.28} />
                      <stop offset="100%" stopColor="var(--color-secondary-600)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke="var(--color-pneutral-100)"
                  />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 12, fill: "var(--color-pneutral-400)" }}
                    interval={4}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 12, fill: "var(--color-pneutral-400)" }}
                    width={48}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    formatter={(value) => currency(value)}
                    labelStyle={{ color: "var(--color-pneutral-500)", fontWeight: 500 }}
                    contentStyle={{
                      borderRadius: 12,
                      border: "1px solid var(--color-pneutral-100)",
                      boxShadow: "0 4px 12px rgba(0,0,0,0.08)",
                      fontSize: 12,
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="value"
                    stroke="var(--color-secondary-600)"
                    strokeWidth={2.5}
                    fill="url(#revenueFill)"
                    dot={false}
                    activeDot={{ r: 5, strokeWidth: 2, stroke: "var(--color-base-white)" }}
                  />
                </AreaChart>
                </ResponsiveContainer>
              )}
            </ChartCard>
          </div>

          <div className="min-w-77 flex-1">
            <ChartCard title="Payment Status" subtitle="All bills">
              {!hasPaymentData ? (
                <NoChartData height={260} />
              ) : (
                <ResponsiveContainer width="100%" height={260}>
                <PieChart>
                  <Pie
                    data={paymentBreakdown}
                    dataKey="count"
                    nameKey="label"
                    innerRadius={72}
                    outerRadius={100}
                    paddingAngle={4}
                    cornerRadius={6}
                    stroke="none"
                  >
                    {paymentBreakdown.map((slice) => (
                      <Cell key={slice.status} fill={PAYMENT_STATUS_COLOR[slice.status]} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      borderRadius: 12,
                      border: "1px solid var(--color-pneutral-100)",
                      boxShadow: "0 4px 12px rgba(0,0,0,0.08)",
                      fontSize: 12,
                    }}
                  />
                  <Legend content={<DoughnutLegend />} />
                </PieChart>
                </ResponsiveContainer>
              )}
            </ChartCard>
          </div>

          <div className="min-w-77 flex-1">
            <ChartCard title="Patient Visits" subtitle="By visit type">
              {!hasVisitData ? (
                <NoChartData height={260} />
              ) : (
                <ResponsiveContainer width="100%" height={260}>
                <PieChart>
                  <Pie
                    data={patientVisits}
                    dataKey="count"
                    nameKey="label"
                    innerRadius={72}
                    outerRadius={100}
                    paddingAngle={4}
                    cornerRadius={6}
                    stroke="none"
                  >
                    {patientVisits.map((slice, index) => (
                      <Cell
                        key={slice.customerType}
                        fill={PURPLE_SHADES[index % PURPLE_SHADES.length]}
                      />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      borderRadius: 12,
                      border: "1px solid var(--color-pneutral-100)",
                      boxShadow: "0 4px 12px rgba(0,0,0,0.08)",
                      fontSize: 12,
                    }}
                  />
                  <Legend content={<DoughnutLegend />} />
                </PieChart>
                </ResponsiveContainer>
              )}
            </ChartCard>
          </div>
        </div>
      )}
    </section>
  );
};

export default SalesOverviewSection;
