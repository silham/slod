"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const MAX_ROWS = 10;

/**
 * Rows the contributor can add and remove. Each row keeps a stable key, so its
 * uncontrolled inputs keep what was typed when an earlier row is removed;
 * field names are re-indexed from the row's position ("sources.0.name").
 */
let nextKey = 0;

export function useRows<T>(initial: T[], empty: () => T, { startWithOne = false } = {}) {
  const keyed = (row: T) => ({ key: nextKey++, row });
  const [rows, setRows] = useState(() => (initial.length ? initial : startWithOne ? [empty()] : []).map(keyed));
  return {
    rows,
    canAdd: rows.length < MAX_ROWS,
    add: () => setRows((r) => (r.length < MAX_ROWS ? [...r, keyed(empty())] : r)),
    remove: (key: number) => setRows((r) => r.filter((x) => x.key !== key)),
  };
}

export function RowShell({
  id,
  legend,
  removeLabel,
  onRemove,
  children,
}: {
  id: string;
  legend: string;
  removeLabel: string;
  onRemove: () => void;
  children: React.ReactNode;
}) {
  return (
    <div role="group" aria-labelledby={id} className="rounded-md border bg-background p-4 pt-2">
      <div className="mb-1 flex items-center justify-between gap-2">
        <p id={id} className="meta">
          {legend}
        </p>
        <button
          type="button"
          onClick={onRemove}
          className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }), "text-muted-foreground")}
          aria-label={removeLabel}
        >
          <X aria-hidden="true" />
        </button>
      </div>
      {children}
    </div>
  );
}

export function AddRowButton({ onClick, disabled, children }: { onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={buttonVariants({ variant: "outline" })}>
      <Plus aria-hidden="true" />
      {children}
    </button>
  );
}
