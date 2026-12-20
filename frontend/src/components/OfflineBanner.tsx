import { WifiOff } from "lucide-react";
import { useOnlineStatus } from "../hooks/useOnlineStatus";

export default function OfflineBanner() {
  const online = useOnlineStatus();

  if (online) return null;

  return (
    <div
      role="status"
      className="px-4 py-2 text-xs font-medium flex items-center justify-center gap-2 border-b border-[var(--border)] bg-[var(--status-warning-bg)] text-[var(--status-warning-text)] "
    >
      <WifiOff size={14} aria-hidden="true" />
      Offline mode — cached data is shown. Changes need a connection.
    </div>
  );
}
