import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, CartesianGrid,
} from "recharts";

import { useTranslation } from "react-i18next";
import ChartEmpty from "./ChartEmpty";
import { axisName } from "./axisName";

interface ResourceData {
  name: string;
  stock: number;
  /** below its own minimum */
  low: boolean;
}

export default function ResourceStockChart({ data }: { data: ResourceData[] }) {
  const { t } = useTranslation();
  if (data.length === 0) return <ChartEmpty />;
  return (
    <ResponsiveContainer width="100%" height={200}>
      <BarChart data={data} maxBarSize={44} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
        <XAxis dataKey="name" tick={{ fontSize: 11 }} interval={data.length > 6 ? "preserveStartEnd" : 0} tickFormatter={axisName} />
        <YAxis tick={{ fontSize: 11 }} />
        <Tooltip />
        <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
        <Bar dataKey="stock" name={t("charts.stock")} fill="var(--chart-1)" radius={[4, 4, 0, 0]} isAnimationActive={false}>
          {data.map((entry, i) => (
            <Cell
              key={i}
              fill={
                entry.stock === 0
                  ? "var(--chart-danger)"
                  : entry.low
                    ? "var(--chart-3)"
                    : "var(--chart-1)"
              }
            />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
