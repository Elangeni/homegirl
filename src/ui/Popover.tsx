"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import styles from "./Popover.module.css";

type PopoverProps = {
  /** What the button shows. */
  button: ReactNode;
  buttonClassName?: string;
  buttonLabel?: string;
  /** The panel. Given a way to close itself. */
  children: (close: () => void) => ReactNode;
  className?: string;
  align?: "start" | "end";
  onOpen?: () => void;
};

/** A button that opens a small panel beneath it. Closes on Escape, on a press elsewhere, or when focus leaves. */
export function Popover({ button, buttonClassName, buttonLabel, children, className, align = "end", onOpen }: PopoverProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    // Keep the panel on screen when its button sits near an edge.
    const box = panel.current?.getBoundingClientRect();
    if (box && panel.current) {
      const shift = box.left < 8 ? 8 - box.left : box.right > window.innerWidth - 8 ? window.innerWidth - 8 - box.right : 0;
      if (shift) panel.current.style.translate = `${shift}px 0`;
    }
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  return (
    <div
      className={styles.root}
      ref={root}
      onBlur={(e) => {
        if (e.relatedTarget && !root.current?.contains(e.relatedTarget as Node)) setOpen(false);
      }}
    >
      <button
        ref={trigger}
        type="button"
        className={buttonClassName ?? styles.button}
        aria-label={buttonLabel}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          if (!open) onOpen?.();
          setOpen(!open);
        }}
      >
        {button}
      </button>
      {open ? (
        <div id={id} ref={panel} className={[styles.panel, styles[align], className].filter(Boolean).join(" ")}>
          {children(() => setOpen(false))}
        </div>
      ) : null}
    </div>
  );
}
