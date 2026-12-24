import { useTranslation } from "react-i18next";
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, CartesianGrid,
} from "recharts";

import ChartEmpty from "./ChartEmpty";
import { axisName } from "./axisName";

const UTIL_COLOR = (pct: number) =>
  pct > 95 ? "var(--chart-danger)" : pct > 80 ? "var(--chart-3)" : "var(--chart-1)";

interface WarehouseUtilData {
  name: string;
  used: number;
  free: number;
  pct: number;
}

export default function WarehouseUtilChart({ data }: { data: WarehouseUtilData[] }) {
  const { t } = useTranslation();
  if (data.length === 0) return <ChartEmpty />;
  return (
    <div className="space-y-2">
      <ResponsiveContainer width="100%" height={200}>
        <BarChart data={data} maxBarSize={44} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
          <XAxis dataKey="name" tick={{ fontSize: 11 }} interval={data.length > 6 ? "preserveStartEnd" : 0} tickFormatter={axisName} />
          <YAxis tick={{ fontSize: 11 }} />
          <Tooltip />
          <Bar dataKey="used" name={t("charts.used")} stackId="a" radius={[0, 0, 4, 4]} isAnimationActive={false}>
            {data.map((entry, i) => (
              <Cell key={i} fill={UTIL_COLOR(entry.pct)} />
            ))}
          </Bar>
          <Bar dataKey="free" name={t("charts.free")} stackId="a" fill="var(--chart-track)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
      <div className="flex items-center justify-center gap-4 text-[11px] text-[var(--text-muted)]">
        <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: "var(--chart-1)" }} />{t("listCommon.utilNormal")}</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: "var(--chart-3)" }} />{t("listCommon.utilHigh")}</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: "var(--chart-danger)" }} />{t("listCommon.utilCritical")}</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: "var(--chart-track)" }} />{t("charts.freeCapacity")}</span>
      </div>
    </div>
  );
}
