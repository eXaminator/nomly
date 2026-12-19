"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;
export const DialogPortal = DialogPrimitive.Portal;

export function DialogOverlay({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      className={cn(
        "fixed inset-0 z-50 bg-black/60 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
        className,
      )}
      {...props}
    />
  );
}

export function DialogContent({
  className,
  children,
  hideClose = false,
  ...props
}: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
  /** Drop the built-in corner close button — for dialogs whose own header
   *  bar places a `DialogClose` in line with its other controls. */
  hideClose?: boolean;
}) {
  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Content
        // Fullscreen on small screens, centered card from sm and up. The
        // layout is a vertical flex column: DialogHeader + DialogBody +
        // DialogFooter. On phones the whole dialog scrolls and the footer
        // sits *below* the content (pushed to the bottom edge only when the
        // content is short) — a pinned footer plus an open keyboard left
        // hardly any room for the form. From sm up the body holds its own
        // overflow and the footer stays pinned. Callers override the
        // desktop width with `sm:max-w-...`.
        className={cn(
          // `h-dvh` (dynamic viewport height) so a fullscreen mobile dialog
          // shrinks when the keyboard opens, keeping the footer buttons in
          // reach instead of stranded below the keyboard.
          "fixed inset-0 z-50 flex h-dvh w-screen max-w-none flex-col overflow-y-auto overscroll-contain rounded-none border-0 bg-[var(--color-card)] shadow-lg duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out",
          "sm:inset-auto sm:left-1/2 sm:top-1/2 sm:h-auto sm:w-full sm:max-w-lg sm:max-h-[85dvh] sm:overflow-hidden sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[var(--radius)] sm:border sm:border-[var(--color-border)]",
          className,
        )}
        {...props}
      >
        {children}
        {hideClose ? null : (
        <DialogPrimitive.Close className="absolute right-1.5 top-[max(0.375rem,env(safe-area-inset-top))] inline-flex size-11 items-center justify-center rounded-sm opacity-70 transition-opacity hover:opacity-100 focus:outline-none sm:right-4 sm:top-4 sm:size-auto">
          <X className="size-4" />
          <span className="sr-only">Schließen</span>
        </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  );
}

export function DialogHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      // Fullscreen on phones: clear the notch/status bar in a standalone PWA,
      // and keep the title out from under the close button.
      className={cn("flex flex-col gap-1.5 px-6 pt-[max(1.5rem,env(safe-area-inset-top))] pr-14 sm:pt-6 sm:pr-6", className)}
      {...props}
    />
  );
}

/**
 * The middle slot of a dialog, between DialogHeader and DialogFooter.
 * Phones: grows with its content (never shrinks) so the whole fullscreen
 * dialog scrolls and the footer follows the content. From sm up it is the
 * scroll area and consumes the remaining vertical space — `min-h-0` is the
 * magic that lets `flex-1 overflow-y-auto` actually scroll inside a flex
 * column instead of stretching to fit its content.
 */
export function DialogBody({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("flex-[1_0_auto] px-6 py-4 sm:min-h-0 sm:flex-1 sm:overflow-y-auto", className)}
      {...props}
    />
  );
}

export function DialogFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "flex flex-col-reverse gap-2 border-t border-[var(--color-border)] bg-[var(--color-card)] px-6 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end sm:pb-4",
        className,
      )}
      {...props}
    />
  );
}

export function DialogTitle({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      className={cn("text-lg font-semibold leading-tight", className)}
      {...props}
    />
  );
}

export function DialogDescription({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      className={cn("text-sm text-[var(--color-muted-fg)]", className)}
      {...props}
    />
  );
}
