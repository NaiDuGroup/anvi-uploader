"use client";

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  X,
} from "lucide-react";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { cn } from "@/lib/utils";

function fmtShort(iso: string): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return `${d}.${m}.${y}`;
}

function toIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function getDaysInMonth(year: number, month: number): Date[] {
  const days: Date[] = [];
  const d = new Date(year, month, 1);
  while (d.getMonth() === month) {
    days.push(new Date(d));
    d.setDate(d.getDate() + 1);
  }
  return days;
}

const LOCALE_MAP: Record<string, string> = {
  ro: "ro-RO",
  ru: "ru-RU",
  en: "en-US",
};

const POPOVER_WIDTH = 280;
/** Approximate calendar height, used to decide whether a floating calendar opens upwards. */
const FLOAT_HEIGHT = 340;

export const DateRangeFilter = memo(function DateRangeFilter({
  dateFrom,
  dateTo,
  onChange,
  locale,
  t,
  className,
  phoneFill = false,
  floating = false,
}: {
  dateFrom: string;
  dateTo: string;
  onChange: (from: string, to: string) => void;
  locale: string;
  t: ReturnType<typeof useLanguageStore.getState>["t"];
  /** Optional wrapper classes (e.g. width in a filter toolbar). */
  className?: string;
  /** Below `sm`: trigger fills its cell and the calendar opens right-aligned (admin orders filter row). */
  phoneFill?: boolean;
  /**
   * Inside a scrolling box (a modal with overflow): the calendar is placed with
   * `position: fixed` next to the trigger so the box does not clip it. Opens
   * upwards when there is no room below; closes when the page scrolls.
   */
  floating?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const hasValue = !!(dateFrom || dateTo);
  /** Open the calendar to the left when there is no room on the right (trigger near the screen edge). */
  const [alignRight, setAlignRight] = useState(false);
  const [floatStyle, setFloatStyle] = useState<CSSProperties | null>(null);
  useLayoutEffect(() => {
    if (!open || !wrapRef.current) return;
    const rect = wrapRef.current.getBoundingClientRect();
    const viewport = document.documentElement.clientWidth;
    const right = rect.left + POPOVER_WIDTH > viewport - 8 && rect.right - POPOVER_WIDTH >= 8;
    setAlignRight(right);
    if (floating) {
      const below = window.innerHeight - rect.bottom;
      const up = below < FLOAT_HEIGHT + 8 && rect.top > below;
      setFloatStyle({
        position: "fixed",
        ...(right ? { left: Math.max(8, rect.right - POPOVER_WIDTH) } : { left: Math.max(8, rect.left) }),
        ...(up ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }),
      });
    }
  }, [open, floating]);

  // A fixed calendar would drift away from its trigger when the box scrolls.
  useEffect(() => {
    if (!open || !floating) return;
    const close = (e: Event) => {
      if (wrapRef.current && e.target instanceof Node && wrapRef.current.contains(e.target)) return;
      setOpen(false);
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open, floating]);

  const today = new Date();
  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth());
  const [picking, setPicking] = useState<"from" | "to">("from");

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node))
        setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  useEffect(() => {
    if (open) {
      const ref = dateFrom || dateTo || toIso(today);
      const [y, m] = ref.split("-").map(Number);
      setViewYear(y);
      setViewMonth(m - 1);
      setPicking(dateFrom ? "to" : "from");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const intlLocale = LOCALE_MAP[locale] ?? "ro-RO";
  const monthName = new Date(viewYear, viewMonth, 1).toLocaleDateString(
    intlLocale,
    { month: "long", year: "numeric" },
  );
  const weekDays = useMemo(() => {
    const base = new Date(2024, 0, 1);
    while (base.getDay() !== 1) base.setDate(base.getDate() + 1);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(base);
      d.setDate(d.getDate() + i);
      return d.toLocaleDateString(intlLocale, { weekday: "short" }).slice(0, 2);
    });
  }, [intlLocale]);

  const days = getDaysInMonth(viewYear, viewMonth);
  const startDow = (days[0].getDay() + 6) % 7;
  const leadingBlanks = startDow;

  const handleDayClick = (day: Date) => {
    const iso = toIso(day);
    if (picking === "from") {
      if (dateTo && iso > dateTo) {
        onChange(iso, "");
        setPicking("to");
      } else {
        onChange(iso, dateTo);
        setPicking("to");
      }
    } else {
      if (dateFrom && iso < dateFrom) {
        onChange(iso, dateFrom);
      } else {
        onChange(dateFrom, iso);
      }
      setPicking("from");
    }
  };

  const prevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else setViewMonth((m) => m - 1);
  };
  const nextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else setViewMonth((m) => m + 1);
  };

  const label = !hasValue
    ? t.admin.filterByDate
    : dateFrom && dateTo
      ? `${fmtShort(dateFrom)} – ${fmtShort(dateTo)}`
      : dateFrom
        ? `${t.admin.filterDateFrom} ${fmtShort(dateFrom)}`
        : `${t.admin.filterDateTo} ${fmtShort(dateTo)}`;

  return (
    <div ref={wrapRef} className={cn("relative", phoneFill && "max-sm:min-w-0", className)}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex w-[190px] ${phoneFill ? "max-sm:min-h-10 max-sm:w-full" : ""} cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-[7px] text-xs font-medium transition-colors hover:bg-gray-50 ${
          hasValue
            ? "border-amber-300 bg-amber-50 text-amber-800"
            : "border-gray-300 bg-white text-gray-600"
        }`}
      >
        <CalendarDays className="h-3.5 w-3.5 shrink-0" />
        <span className="min-w-0 flex-1 truncate text-left">{label}</span>
        {hasValue ? (
          <span
            role="button"
            tabIndex={0}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onChange("", "");
            }}
            className="-mr-1 cursor-pointer rounded p-0.5 transition-colors hover:bg-amber-200/60"
          >
            <X className="h-3 w-3" />
          </span>
        ) : (
          <ChevronDown
            className={`h-3 w-3 shrink-0 opacity-50 transition-transform ${open ? "rotate-180" : ""}`}
          />
        )}
      </button>

      {open && (floating ? floatStyle : true) && (
        <div
          style={floating ? floatStyle ?? undefined : undefined}
          className={cn(
            "w-[280px] select-none rounded-xl border border-gray-200 bg-white p-3 shadow-lg",
            floating
              ? "z-[70]"
              : cn("absolute z-50 mt-1", alignRight ? "right-0" : "left-0", phoneFill && "max-sm:left-auto max-sm:right-0"),
          )}
        >
          <div className="mb-2 flex items-center justify-between">
            <button
              type="button"
              onClick={prevMonth}
              className="rounded-md p-1 text-gray-500 transition-colors hover:bg-gray-100"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="text-sm font-semibold capitalize text-gray-700">
              {monthName}
            </span>
            <button
              type="button"
              onClick={nextMonth}
              className="rounded-md p-1 text-gray-500 transition-colors hover:bg-gray-100"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="mb-1 grid grid-cols-7">
            {weekDays.map((wd, i) => (
              <div
                key={i}
                className="py-1 text-center text-[10px] font-medium uppercase text-gray-400"
              >
                {wd}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7">
            {Array.from({ length: leadingBlanks }).map((_, i) => (
              <div key={`b-${i}`} />
            ))}
            {days.map((day) => {
              const iso = toIso(day);
              const isFrom = iso === dateFrom;
              const isTo = iso === dateTo;
              const inRange =
                dateFrom && dateTo && iso > dateFrom && iso < dateTo;
              const isToday = iso === toIso(today);

              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => handleDayClick(day)}
                  className={`relative h-8 rounded-md text-xs transition-colors ${
                    isFrom || isTo
                      ? "bg-amber-500 font-bold text-white"
                      : inRange
                        ? "bg-amber-100 text-amber-900"
                        : isToday
                          ? "font-bold text-amber-600 hover:bg-amber-50"
                          : "text-gray-700 hover:bg-gray-100"
                  }`}
                >
                  {day.getDate()}
                </button>
              );
            })}
          </div>

          <div className="mt-2 flex items-center justify-between">
            <span className="text-[10px] text-gray-400">
              {picking === "from"
                ? `↳ ${t.admin.filterDateFrom}`
                : `↳ ${t.admin.filterDateTo}`}
            </span>
            {hasValue && (
              <button
                type="button"
                onClick={() => {
                  onChange("", "");
                  setPicking("from");
                }}
                className="text-[10px] text-gray-400 transition-colors hover:text-red-500"
              >
                {t.admin.filterDateClear}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
});
