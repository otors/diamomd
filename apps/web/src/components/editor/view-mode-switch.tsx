import { Eye, Pencil } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

type ViewModeSwitchProps = {
  /** `true` = viewer (preview), `false` = editor. */
  previewing: boolean;
  onPreviewingChange: (previewing: boolean) => void;
  disabled?: boolean;
  className?: string;
};

/** Switch editor ⇄ viewer: lápis à esquerda (editor), olho à direita (viewer). */
export function ViewModeSwitch({ previewing, onPreviewingChange, disabled, className }: ViewModeSwitchProps) {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger render={<span className={className} />}>
          <Switch
            size="lg"
            className="data-checked:bg-input dark:data-checked:bg-input/80"
            checked={previewing}
            onCheckedChange={onPreviewingChange}
            disabled={disabled}
            aria-label={previewing ? "Voltar para o editor" : "Mostrar o viewer"}
          >
            {/* Os ícones ficam por cima do thumb; o ícone ativo ganha a cor de destaque. */}
            <span className="pointer-events-none absolute inset-0 flex items-center justify-between px-1.75">
              <Pencil className="size-4 text-muted-foreground transition-colors group-data-unchecked/switch:text-foreground" />
              <Eye className="size-4 text-muted-foreground transition-colors group-data-checked/switch:text-foreground" />
            </span>
          </Switch>
        </TooltipTrigger>
        <TooltipContent side="bottom">{previewing ? "Viewer" : "Editor"}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
