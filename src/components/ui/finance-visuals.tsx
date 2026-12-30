import { Info } from "lucide-react";
import { Popover as BasePopover } from "@base-ui/react/popover";
import { type ReactNode } from "react";

// Financial values must render at their final value immediately.
export function AnimatedNumber({animationKey,className,value}:{animationKey:string;className?:string;value:string}){
  return <span aria-label={value} className={className} data-animated-number data-amount={animationKey}>{value}</span>;
}

export function InfoPopover({
  align = "end",
  children,
  label
}: {
  align?: "start" | "end";
  children: ReactNode;
  label: string;
}) {
  return (
    <span className="note-popover">
      <BasePopover.Root>
        <BasePopover.Trigger
          aria-label={`About ${label}`}
          className="note-popover-trigger"
        >
          <Info aria-hidden="true" size={13} />
        </BasePopover.Trigger>
        <BasePopover.Portal>
          <BasePopover.Positioner align={align} className="note-popover-positioner" side="bottom" sideOffset={7}>
            <BasePopover.Popup className="note-popover-panel" role="tooltip">
              {children}
            </BasePopover.Popup>
          </BasePopover.Positioner>
        </BasePopover.Portal>
      </BasePopover.Root>
    </span>
  );
}
