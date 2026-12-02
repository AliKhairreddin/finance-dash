import { Popover } from "@base-ui/react/popover";
import { Ellipsis, Filter, Search, X } from "lucide-react";
import {
  type ChangeEvent,
  type ReactNode,
  useEffect,
  useState
} from "react";
import { cn } from "@/lib/utils";

export type ActiveFilter = {
  key: string;
  label: string;
  onRemove: () => void;
};

export function ToolbarSearchField({
  ariaLabel,
  className,
  onChange,
  placeholder,
  value
}: {
  ariaLabel: string;
  className?: string;
  onChange: (value: string) => void;
  placeholder: string;
  value: string;
}) {
  return (
    <label className={cn("toolbar-search-field", className)}>
      <Search size={16} aria-hidden="true" />
      <input
        aria-label={ariaLabel}
        type="search"
        placeholder={placeholder}
        value={value}
        onChange={(event: ChangeEvent<HTMLInputElement>) => onChange(event.target.value)}
      />
      {value && (
        <button type="button" aria-label={`Clear ${ariaLabel.toLowerCase()}`} onClick={() => onChange("")}>
          <X size={14} aria-hidden="true" />
        </button>
      )}
    </label>
  );
}

export function FilterPopover({
  activeCount = 0,
  children,
  iconOnly = false,
  actions = false,
  label = "Filters",
  title = label
}: {
  activeCount?: number;
  children: ReactNode;
  iconOnly?: boolean;
  actions?: boolean;
  label?: string;
  title?: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Popover.Root
      open={open}
      onOpenChange={(nextOpen, eventDetails) => {
        if (!nextOpen && (eventDetails.reason === "outside-press" || eventDetails.reason === "focus-out")) {
          const eventTarget = eventDetails.event.target;
          const relatedTarget = "relatedTarget" in eventDetails.event ? eventDetails.event.relatedTarget : null;
          const isNestedSelectInteraction = [eventTarget, relatedTarget].some(
            (target) => target instanceof Element && target.closest(".searchable-select-positioner, .bank-date-range-popover")
          );
          if (isNestedSelectInteraction) return;
        }
        setOpen(nextOpen);
      }}
    >
      <Popover.Trigger
        aria-label={label}
        className={cn(
          "toolbar-popover-trigger",
          iconOnly && "is-icon-only",
          activeCount > 0 && "is-active"
        )}
        title={title}
      >
        {actions ? <Ellipsis size={16} aria-hidden="true" /> : <Filter size={15} aria-hidden="true" />}
        <span className={iconOnly ? "screen-reader-only" : undefined}>{label}</span>
        {activeCount > 0 && <span className="toolbar-filter-count" aria-label={`${activeCount} active`}>{activeCount}</span>}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className="toolbar-popover-positioner" sideOffset={6} align="end">
          <Popover.Popup className="toolbar-popover-popup">
            <Popover.Title className="toolbar-popover-title">{title}</Popover.Title>
            <div className="toolbar-popover-content">{children}</div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Keep related controls inline until the dashboard needs a compact toolbar. */
export function ResponsiveToolbarGroup({
  children, label, compactBelow = 900, filters = false, activeCount = 0
}: {
  children: ReactNode;
  label: string;
  compactBelow?: number;
  filters?: boolean;
  activeCount?: number;
}) {
  const query = `(max-width: ${compactBelow}px)`;
  const [compact, setCompact] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setCompact(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [query]);
  if (!compact) return <>{children}</>;
  return <FilterPopover actions={!filters} activeCount={activeCount} iconOnly label={label}>
    <div className="compact-toolbar-options">{children}</div>
  </FilterPopover>;
}

export function FilterFieldGroup({
  children,
  title
}: {
  children: ReactNode;
  title: string;
}) {
  return (
    <section className="toolbar-filter-group">
      <h3>{title}</h3>
      <div>{children}</div>
    </section>
  );
}

export function ActiveFilterBar({
  filters,
  onClearAll,
  resultLabel
}: {
  filters: ActiveFilter[];
  onClearAll: () => void;
  resultLabel?: string;
}) {
  return (
    <>
      {resultLabel && <span className="screen-reader-only" role="status">{resultLabel}</span>}
      {filters.length > 0 && (
        <div className="active-filter-bar" aria-label="Active filters">
          <div className="active-filter-list">
            {filters.map((filter) => (
              <span className="active-filter-chip" key={filter.key}>
                {filter.label}
                <button type="button" aria-label={`Remove ${filter.label} filter`} onClick={filter.onRemove}>
                  <X size={12} aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
          <button className="clear-active-filters" type="button" onClick={onClearAll}>Clear filters</button>
        </div>
      )}
    </>
  );
}
