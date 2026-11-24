"use client";
import {
  useEffect,
  useRef,
  useState,
  type AnchorHTMLAttributes,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from "react";

export type ButtonVariant =
  | "prominent"
  | "primary"
  | "bordered"
  | "secondary"
  | "borderless"
  | "ghost"
  | "glass"
  | "danger"
  | "destructive";
export type ButtonSize = "sm" | "md" | "lg";

const variantStyles: Record<ButtonVariant, string> = {
  prominent:
    "ui-btn-primary bg-accent text-accent-ink font-semibold",
  primary:
    "ui-btn-primary bg-accent text-accent-ink font-semibold",
  bordered:
    "ui-btn-secondary text-ink font-medium",
  secondary:
    "ui-btn-secondary text-ink font-medium",
  glass:
    "ui-btn-glass text-ink font-medium backdrop-blur-md",
  borderless:
    "ui-btn-ghost bg-transparent text-ink-soft font-medium",
  ghost:
    "ui-btn-ghost bg-transparent text-ink-soft font-medium",
  danger:
    "ui-btn-danger text-danger font-medium",
  destructive:
    "ui-btn-danger text-danger font-medium",
};

const sizeStyles: Record<ButtonSize, string> = {
  sm: "min-h-[30px] px-3 py-1 text-[13.5px] rounded-full gap-1.5",
  md: "min-h-[36px] px-4 py-1.5 text-[14.5px] rounded-full gap-2",
  lg: "min-h-[46px] px-5 py-2.5 text-[16px] rounded-full gap-2.5",
};

export function Button({
  variant = "bordered",
  size = "md",
  isLoading = false,
  className = "",
  onClick,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
}) {
  function handleClick(e: MouseEvent<HTMLButtonElement>) {
    if (isLoading) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    onClick?.(e);
  }
  return (
    <button
      type="button"
      aria-busy={isLoading || undefined}
      aria-disabled={isLoading || props.disabled || undefined}
      data-pending={isLoading ? "" : undefined}
      onClick={handleClick}
      className={`ui-btn inline-flex items-center justify-center transition duration-150 select-none disabled:opacity-45 disabled:pointer-events-none data-[pending]:cursor-progress data-[pending]:opacity-80 ${variantStyles[variant]} ${sizeStyles[size]} ${className}`.trim()}
      {...props}
    >
      {children}
    </button>
  );
}

export function LinkButton({
  variant = "prominent",
  size = "md",
  className = "",
  children,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
}) {
  return (
    <a
      className={`ui-btn inline-flex items-center justify-center no-underline transition duration-150 select-none ${variantStyles[variant]} ${sizeStyles[size]} ${className}`.trim()}
      {...props}
    >
      {children}
    </a>
  );
}

export type BadgeTone =
  | "neutral"
  | "accent"
  | "evidence"
  | "structure"
  | "danger";

const badgeTones: Record<BadgeTone, string> = {
  neutral: "bg-panel-strong text-ink-soft",
  accent: "bg-accent-soft text-accent",
  evidence: "bg-panel-strong text-evidence",
  structure: "bg-panel-strong text-structure",
  danger: "bg-panel-strong text-danger",
};

export function Badge({
  tone = "neutral",
  className = "",
  children,
  ...props
}: HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone }) {
  return (
    <span
      className={`ui-badge inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[12px] font-medium rounded-full ${badgeTones[tone]} ${className}`.trim()}
      {...props}
    >
      {children}
    </span>
  );
}

export function Card({
  variant = "default",
  className = "",
  children,
  ...props
}: HTMLAttributes<HTMLDivElement> & {
  variant?: "default" | "raised" | "glass" | "interactive" | "group";
}) {
  const base =
    variant === "raised"
      ? "bg-bg-raised"
      : variant === "glass"
        ? "ui-glass-card backdrop-blur-xl"
        : variant === "interactive"
          ? "bg-panel hover:-translate-y-0.5 transition duration-200"
          : variant === "group"
            ? "bg-panel rounded-[26px]"
            : "bg-panel";
  return (
    <div
      data-lenso-slot="card"
      className={`ui-card rounded-[24px] p-6 ${base} ${className}`.trim()}
      {...props}
    >
      {children}
    </div>
  );
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className = "",
}: {
  options: readonly { value: T; label: ReactNode }[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      data-lenso-slot="segmented-control"
      className={`ui-segmented ${className}`.trim()}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            data-lenso-slot="segmented-control-item"
            className={`ui-segmented-item${active ? " is-active" : ""}`}
            onClick={() => onChange(opt.value)}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * 水平可滚动胶囊筛选栏（遵循 Lenso Tabs / SegmentedControl 轨道规范，带左右玻璃翻页按钮）。
 */
export function FilterRail({
  id,
  className = "",
  ariaLabel,
  children,
}: {
  id?: string;
  className?: string;
  ariaLabel: string;
  children: ReactNode;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  function checkScroll() {
    const el = scroller.current;
    if (!el) return;
    setCanLeft(el.scrollLeft > 4);
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }

  useEffect(() => {
    checkScroll();
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(checkScroll);
    ro.observe(el);
    window.addEventListener("resize", checkScroll);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", checkScroll);
    };
  }, []);

  function scrollBy(delta: number) {
    scroller.current?.scrollBy({ left: delta, behavior: "smooth" });
  }

  return (
    <div className="ui-filter-rail-wrap" data-lenso-slot="tabs-list-container">
      <div
        id={id}
        ref={scroller}
        onScroll={checkScroll}
        data-lenso-slot="tabs-list"
        data-can-left={canLeft ? "true" : undefined}
        data-can-right={canRight ? "true" : undefined}
        className={className}
        aria-label={ariaLabel}
      >
        {children}
      </div>
      {(canLeft || canRight) && (
        <div className="ui-filter-nav" role="group" aria-label="领域栏翻页">
          <button
            type="button"
            className="ui-filter-arrow is-left"
            aria-label="向左滚动领域筛选"
            disabled={!canLeft}
            tabIndex={-1}
            onClick={() => scrollBy(-280)}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M10 3.5 5.5 8 10 12.5" />
            </svg>
          </button>
          <span className="ui-filter-sep" aria-hidden="true" />
          <button
            type="button"
            className="ui-filter-arrow is-right"
            aria-label="向右滚动领域筛选"
            disabled={!canRight}
            tabIndex={-1}
            onClick={() => scrollBy(280)}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M6 3.5 10.5 8 6 12.5" />
            </svg>
          </button>
        </div>
      )}
    </div>
  );
}
