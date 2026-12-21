import { useTranslation } from "react-i18next";
import {
  LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend,
} from "recharts";

interface AllocationHistoryData {
  date: string;
  daily: number;
  cumulative: number;
}

export default function AllocationHistoryChart({ data }: { data: AllocationHistoryData[] }) {
  const { t } = useTranslation();
  if (data.length === 0) {
    return (
      <p className="text-xs text-[var(--text-muted)] text-center py-12">
        {t("charts.noAllocationHistory")}
      </p>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={210}>
      <LineChart data={data} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
        <XAxis dataKey="date" tick={{ fontSize: 11 }} padding={{ left: 18, right: 12 }} />
        <YAxis tick={{ fontSize: 11 }} width={44} />
        <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
        <Tooltip />
        <Legend wrapperStyle={{ fontSize: "11px", paddingTop: "6px" }} />
        <Line type="monotone" dataKey="cumulative" name={t("listCommon.cumulativeVolume")} stroke="var(--chart-2)" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
        <Line type="monotone" dataKey="daily" name={t("listCommon.dailyVolume")} stroke="var(--chart-1)" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}
