"use client";

import * as React from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/**
 * Hover/focus tooltip naming an icon-only control. The child must forward its
 * ref and props (e.g. `<Button>`); give it an `aria-label` too, since touch
 * devices never see the tooltip. Needs a `TooltipProvider` ancestor.
 */
export function IconTooltip({
  label,
  children,
}: {
  label: string;
  children: React.ReactElement;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
