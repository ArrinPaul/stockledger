import i18n from "../../i18n";
import { getStatusMeta } from "../../config/domain";
import type { ItemStatus } from "../../types";
import {
  PieChart, Pie, Cell, Tooltip, ResponsiveContainer,
} from "recharts";

const STATUS_COLORS: Record<string, string> = {
  PLANTED: "var(--chart-1)",
  GROWING: "var(--chart-4)",
  HARVESTED: "var(--chart-3)",
  STORED: "var(--chart-4)",
  INBOUND: "var(--chart-6)",
  IN_PROGRESS: "var(--chart-3)",
  READY: "var(--chart-5)",
  DISPATCHED: "var(--text-muted)",
  QA_HOLD: "var(--chart-danger)",
};

/** "QA_HOLD" -> "QA hold" */
function readable(code: string) {
  if (i18n.language.startsWith("hi")) return getStatusMeta(code as ItemStatus).label;
  const words = code.toLowerCase().split("_");
  return words.map((w, i) => (w === "qa" ? "QA" : i === 0 ? w[0].toUpperCase() + w.slice(1) : w)).join(" ");
}

interface ItemStatusData {
  name: string;
  value: number;
}

export default function ItemPieChart({ data }: { data: ItemStatusData[] }) {
  return (
    <div className="flex flex-col sm:flex-row items-center justify-center gap-6">
      <ResponsiveContainer width={160} height={160}>
        <PieChart>
          <Pie data={data} cx="50%" cy="50%" innerRadius={44} outerRadius={68} dataKey="value" paddingAngle={2} isAnimationActive={false}>
            {data.map((entry, i) => (
              <Cell key={i} fill={STATUS_COLORS[entry.name] ?? "var(--text-muted)"} />
            ))}
          </Pie>
          <Tooltip />
        </PieChart>
      </ResponsiveContainer>
      <div className="space-y-2">
        {data.map((entry) => (
          <div key={entry.name} className="flex items-center gap-2 text-xs">
            <div
              className="w-2.5 h-2.5 rounded-sm flex-shrink-0"
              style={{ background: STATUS_COLORS[entry.name] ?? "var(--text-muted)" }}
            />
            <span className="text-[var(--text-secondary)]">{readable(entry.name)}</span>
            <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)] ml-auto pl-3">
              {entry.value}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
