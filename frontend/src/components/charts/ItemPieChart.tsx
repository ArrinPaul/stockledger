import ChartEmpty from "./ChartEmpty";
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
  DISPATCHED: "#A8A296",
  QA_HOLD: "var(--chart-danger)",
};

interface ItemStatusData {
  /** the status code, which picks the colour */
  code: string;
  name: string;
  value: number;
}

export default function ItemPieChart({ data }: { data: ItemStatusData[] }) {
  if (data.length === 0) return <ChartEmpty />;
  return (
    <div className="flex flex-col sm:flex-row items-center justify-center gap-6">
      <ResponsiveContainer width={160} height={160}>
        <PieChart>
          <Pie data={data} cx="50%" cy="50%" innerRadius={44} outerRadius={68} dataKey="value" paddingAngle={2} isAnimationActive={false}>
            {data.map((entry, i) => (
              <Cell key={i} fill={STATUS_COLORS[entry.code] ?? "var(--text-muted)"} />
            ))}
          </Pie>
          <Tooltip />
        </PieChart>
      </ResponsiveContainer>
      <div className="space-y-2">
        {data.map((entry) => (
          <div key={entry.code} className="flex items-center gap-2 text-xs">
            <div
              className="w-2.5 h-2.5 rounded-sm flex-shrink-0"
              style={{ background: STATUS_COLORS[entry.code] ?? "var(--text-muted)" }}
            />
            <span className="text-[var(--text-secondary)]">{entry.name}</span>
            <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)] ml-auto pl-3">
              {entry.value}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
