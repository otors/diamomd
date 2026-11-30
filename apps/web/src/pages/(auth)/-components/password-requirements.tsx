import { Badge } from "@/components/ui/badge";
import { PASSWORD_MIN_LENGTH, PASSWORD_STRONG_LENGTH, passwordChecks } from "@diamomd/shared/auth";
import { Check } from "lucide-react";
import { cn } from "cn";

function Requirement({ met, inactive, children }: { met: boolean; inactive: boolean; children: React.ReactNode }) {
  const highlighted = met && !inactive;
  return (
    <Badge variant={highlighted ? "success" : "secondary"} className={cn(inactive && "opacity-50")}>
      {highlighted && <Check data-icon="inline-start" aria-hidden />}
      {children}
      <span className="sr-only">{met ? "(met)" : "(not met)"}</span>
    </Badge>
  );
}

export function PasswordRequirements({
  password,
  className,
  ...props
}: { password: string } & React.ComponentProps<"div">) {
  const checks = passwordChecks(password);
  const usingLength = checks.strongLength;

  return (
    <div className={cn("flex flex-col gap-1.5 text-xs text-muted-foreground", className)} {...props}>
      <p>The password must have:</p>
      <div className="flex flex-wrap items-center gap-1.5">
        <Requirement met={checks.minLength} inactive={usingLength}>
          {PASSWORD_MIN_LENGTH}+ characters
        </Requirement>
        <Requirement met={checks.number} inactive={usingLength}>
          a number
        </Requirement>
        <Requirement met={checks.lowercase} inactive={usingLength}>
          a lowercase letter
        </Requirement>
        <span>OR</span>
        <Requirement met={checks.strongLength} inactive={!usingLength}>
          {PASSWORD_STRONG_LENGTH}+ characters
        </Requirement>
      </div>
    </div>
  );
}
