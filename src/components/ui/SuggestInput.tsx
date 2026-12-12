"use client";

import { useCallback, useEffect, useId, useState, type InputHTMLAttributes, type RefObject } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { Input } from "./input";
import { moveActiveIndex } from "./selectMenuNav";
import { useAnchoredPopover } from "./useAnchoredPopover";

export interface SuggestInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "list"> {
  value: string;
  onValueChange: (next: string) => void;
  suggestions: readonly string[];
}

/**
 * Free-text input with suggestions in the app's own list (a native
 * `<datalist>` opens an OS popup). Any text may be typed; the list narrows to
 * what contains it.
 */
export function SuggestInput({ value, onValueChange, suggestions, className, disabled, ...rest }: SuggestInputProps) {
  const listId = useId();
  const [openState, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const q = value.trim().toLowerCase();
  // An exact suggestion is already chosen: offer all of them again.
  const exact = suggestions.some((s) => s.toLowerCase() === q);
  const shownList = q === "" || exact ? suggestions : suggestions.filter((s) => s.toLowerCase().includes(q));
  const open: boolean = openState && !disabled && shownList.length > 0;
  const close = useCallback(() => {
    setOpen(false);
    setActive(-1);
  }, []);
  const { containerRef, triggerRef, popoverRef, popoverStyle } = useAnchoredPopover({
    open,
    onClose: close,
    contentKey: shownList.length,
  });

  // Esc closes the list, not the dialog around it (see `useSelectMenu`).
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      close();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, close]);

  const pick = (next: string): void => {
    onValueChange(next);
    close();
  };

  return (
    <div ref={containerRef} className="min-w-0">
      <Input
        {...rest}
        // The popover only needs the element's box; its type names the usual trigger, a button.
        ref={triggerRef as unknown as RefObject<HTMLInputElement | null>}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        autoComplete="off"
        className={className}
        disabled={disabled}
        value={value}
        onClick={() => setOpen(true)}
        onBlur={close}
        onChange={(e) => {
          onValueChange(e.target.value);
          setActive(-1);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            if (!open) setOpen(true);
            else setActive(moveActiveIndex(shownList.map((label) => ({ label })), active, e.key === "ArrowDown" ? "next" : "prev"));
          } else if (e.key === "Enter" && open && active >= 0) {
            e.preventDefault();
            pick(shownList[active]!);
          }
        }}
      />
      {open && popoverStyle
        ? createPortal(
            <div
              ref={popoverRef}
              style={popoverStyle}
              // Focus stays in the input.
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => e.stopPropagation()}
              className="pointer-events-auto fixed z-[130] flex flex-col overflow-hidden rounded-lg border border-gray-200 bg-white text-gray-950 shadow-lg"
            >
              <ul id={listId} role="listbox" data-popover-scroll="" className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-1">
                {shownList.map((s, i) => (
                  <li
                    key={s}
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={i === active}
                    onPointerMove={(e) => {
                      if (e.pointerType === "mouse" && i !== active) setActive(i);
                    }}
                    onClick={() => pick(s)}
                    className={cn(
                      "flex min-h-11 cursor-pointer items-center px-3 py-2 text-sm text-gray-700 tabular-nums md:min-h-0",
                      i === active && "bg-gray-50 text-gray-900",
                    )}
                  >
                    {s}
                  </li>
                ))}
              </ul>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
