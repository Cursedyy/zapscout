import type { ReactElement } from "react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

/** Nome do item ao passar o mouse ou focar no menu recolhido; sem `texto`, não mostra nada. */
export function DicaMenu({ texto, children }: { texto?: string | false; children: ReactElement }) {
  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>{children}</TooltipTrigger>
        {texto && <TooltipContent side="right">{texto}</TooltipContent>}
      </Tooltip>
    </TooltipProvider>
  );
}
