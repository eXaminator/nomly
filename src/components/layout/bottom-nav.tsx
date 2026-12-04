"use client";

import * as React from "react";
import Link from "next/link";
import { NAV_ITEMS, isNavItemActive } from "./nav-items";
import { useActiveNavPath } from "./use-active-nav-path";
import { cn } from "@/lib/cn";

const NON_TEXT_INPUT_TYPES = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

/** Whether focusing `el` brings up the on-screen keyboard. */
function opensKeyboard(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable || el instanceof HTMLTextAreaElement) return true;
  if (el instanceof HTMLInputElement) return !NON_TEXT_INPUT_TYPES.has(el.type);
  return false;
}

/**
 * True while a text field has focus — on a phone that means the keyboard is
 * up. With `interactive-widget=resizes-content` the fixed bottom nav would
 * otherwise ride on top of the keyboard and eat a good part of what little
 * room is left for the form being edited.
 */
function useTextFieldFocused(): boolean {
  const [focused, setFocused] = React.useState(false);
  React.useEffect(() => {
    const update = () => setFocused(opensKeyboard(document.activeElement));
    // focusout fires before focus lands on the next element; re-check once
    // it has settled so hopping between fields doesn't flash the nav.
    const onFocusOut = () => requestAnimationFrame(update);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", onFocusOut);
    update();
    return () => {
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, []);
  return focused;
}

export function BottomNav() {
  const pathname = useActiveNavPath();
  const keyboardUp = useTextFieldFocused();
  return (
    <nav
      className={cn(
        "md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-[var(--color-border)] bg-[var(--color-card)]/95 backdrop-blur supports-[backdrop-filter]:bg-[var(--color-card)]/80 pb-[env(safe-area-inset-bottom)]",
        keyboardUp && "hidden",
      )}
      aria-label="Hauptnavigation"
    >
      <ul className="grid grid-cols-5">
        {NAV_ITEMS.map((item) => {
          const active = isNavItemActive(item, pathname);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                className={cn(
                  "flex h-16 flex-col items-center justify-center gap-1 text-xs font-medium transition-colors",
                  active
                    ? "text-[var(--color-accent)]"
                    : "text-[var(--color-muted-fg)] hover:text-[var(--color-fg)]",
                )}
              >
                <item.icon className="size-5" aria-hidden />
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
