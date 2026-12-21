import type { ComponentProps } from "react";
import { createContext, useContext } from "react";
import { cn } from "../../lib/utils.js";
import { Button } from "../button.js";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "../hover-card.js";
import { Progress } from "../progress.js";

// Adapted from the ai-elements registry, reduced to a usage meter: no token breakdown or
// pricing rows, and the unit is up to the caller (the demo measures characters).

interface ContextValue {
  used: number;
  max: number;
}

const ContextContext = createContext<ContextValue | null>(null);

const useContextUsage = () => {
  const context = useContext(ContextContext);
  if (!context) {
    throw new Error("Context components must be used within <Context>");
  }
  return context;
};

const fraction = ({ used, max }: ContextValue) => (max > 0 ? Math.min(used / max, 1) : 0);

const formatCount = (value: number) =>
  new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(value);

export type ContextProps = ComponentProps<typeof HoverCard> & ContextValue;

export const Context = ({ used, max, ...props }: ContextProps) => (
  <ContextContext.Provider value={{ used, max }}>
    <HoverCard closeDelay={0} openDelay={0} {...props} />
  </ContextContext.Provider>
);

const ICON_RADIUS = 10;
const ICON_CIRCUMFERENCE = 2 * Math.PI * ICON_RADIUS;

export type ContextTriggerProps = ComponentProps<typeof Button>;

export const ContextTrigger = ({ children, className, ...props }: ContextTriggerProps) => {
  const usage = useContextUsage();
  const ratio = fraction(usage);
  const percent = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 0 });
  return (
    <HoverCardTrigger asChild>
      {children ?? (
        <Button
          aria-label={`Context ${percent.format(ratio)} used`}
          className={cn("gap-1.5 px-2 text-muted-foreground text-xs", className)}
          size="sm"
          type="button"
          variant="ghost"
          {...props}
        >
          <span>{percent.format(ratio)}</span>
          <svg
            aria-hidden="true"
            height="20"
            style={{ color: "currentcolor" }}
            viewBox="0 0 24 24"
            width="20"
          >
            <circle
              cx="12"
              cy="12"
              fill="none"
              opacity="0.25"
              r={ICON_RADIUS}
              stroke="currentColor"
              strokeWidth="2"
            />
            <circle
              cx="12"
              cy="12"
              fill="none"
              opacity="0.7"
              r={ICON_RADIUS}
              stroke="currentColor"
              strokeDasharray={`${ICON_CIRCUMFERENCE} ${ICON_CIRCUMFERENCE}`}
              strokeDashoffset={ICON_CIRCUMFERENCE * (1 - ratio)}
              strokeLinecap="round"
              strokeWidth="2"
              style={{ transform: "rotate(-90deg)", transformOrigin: "center" }}
            />
          </svg>
        </Button>
      )}
    </HoverCardTrigger>
  );
};

export type ContextContentProps = ComponentProps<typeof HoverCardContent> & {
  // What `used` and `max` count, e.g. "characters".
  unit?: string;
};

export const ContextContent = ({
  className,
  children,
  unit = "characters",
  ...props
}: ContextContentProps) => {
  const usage = useContextUsage();
  const full = usage.used >= usage.max;
  return (
    <HoverCardContent align="end" className={cn("w-60 p-3", className)} {...props}>
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium">Context</span>
          <span className="text-muted-foreground">
            {formatCount(usage.used)} / {formatCount(usage.max)} {unit}
          </span>
        </div>
        <Progress value={fraction(usage) * 100} />
        {full ? (
          <p className="text-muted-foreground text-xs">
            Context is full: older turns are left out of what the model sees.
          </p>
        ) : null}
        {children}
      </div>
    </HoverCardContent>
  );
};
