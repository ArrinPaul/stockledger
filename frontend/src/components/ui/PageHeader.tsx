import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";

interface PageHeaderProps {
  title: string;
  description?: string;
  backTo?: { label: string; to: string };
  actions?: ReactNode;
}

export function PageHeader({ title, description, backTo, actions }: PageHeaderProps) {
  return (
    <div className="flex flex-col gap-4 pb-2 lg:flex-row lg:items-end lg:justify-between">
      <div className="min-w-0 lg:shrink-0">
        {backTo && (
          <Link
            to={backTo.to}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] mb-2 transition-colors"
          >
            <ArrowLeft size={13} aria-hidden="true" />
            {backTo.label}
          </Link>
        )}
        <h1 className="font-display text-3xl md:text-4xl font-semibold tracking-tight text-[var(--text-primary)] [overflow-wrap:anywhere]">
          {title}
        </h1>
        {description && (
          <p className="text-base text-[var(--text-secondary)] mt-2 max-w-2xl [overflow-wrap:anywhere]">{description}</p>
        )}
      </div>
      {actions && (
        <div className="page-actions flex flex-wrap items-center gap-2 no-print lg:justify-end lg:max-w-[62%]">
          {actions}
        </div>
      )}
    </div>
  );
}
