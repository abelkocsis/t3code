import type { ServerProviderUsageWindow } from "@t3tools/contracts";
import { remainingPercent } from "@t3tools/shared/usageLimits";
import { useGT } from "gt-react";
import { usePrimarySettings } from "../../hooks/useSettings";
import { Button } from "../ui/button";

/** The window the ring shows: the session window, else the most-used one. */
export function usageLimitRingWindow(
  windows: ReadonlyArray<ServerProviderUsageWindow>,
): ServerProviderUsageWindow | null {
  return (
    windows.find((window) => window.kind === "session") ??
    windows.toSorted((left, right) => right.usedPercent - left.usedPercent)[0] ??
    null
  );
}

const RADIUS = 9.75;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export function ComposerLimitsButton({
  window,
  onOpen,
}: {
  readonly window: ServerProviderUsageWindow | null;
  readonly onOpen: (() => void) | undefined;
}) {
  const gt = useGT();
  const enabled = usePrimarySettings((settings) => settings.composerUsageLimitsButton);
  const fillUsed = usePrimarySettings((settings) => settings.usageBarsFillUsed);
  if (!enabled || !onOpen || window === null) return null;
  const remaining = remainingPercent(window);
  const shown = fillUsed ? 100 - remaining : remaining;
  const dashOffset = CIRCUMFERENCE * (1 - shown / 100);
  const low = remaining < 10;
  const stroke = low
    ? "var(--color-error)"
    : "color-mix(in oklab, var(--color-muted-foreground) 72%, transparent)";
  const label = fillUsed
    ? gt("{label}: {used}% used", { label: window.label, used: 100 - remaining })
    : gt("{label}: {remaining}% left", { label: window.label, remaining });
  return (
    <Button
      type="button"
      size="icon-sm"
      variant="ghost-muted"
      className="size-7"
      aria-label={label}
      title={label}
      onClick={onOpen}
    >
      <span className="relative flex size-5 items-center justify-center">
        <svg
          viewBox="0 0 24 24"
          className="-rotate-90 absolute inset-0 size-full"
          aria-hidden="true"
        >
          <circle
            cx="12"
            cy="12"
            r={RADIUS}
            fill="none"
            className="stroke-muted-foreground/24"
            strokeWidth="3"
          />
          <circle
            cx="12"
            cy="12"
            r={RADIUS}
            fill="none"
            stroke={stroke}
            strokeWidth="3"
            strokeLinecap="round"
            strokeDasharray={CIRCUMFERENCE}
            strokeDashoffset={dashOffset}
          />
        </svg>
      </span>
    </Button>
  );
}
