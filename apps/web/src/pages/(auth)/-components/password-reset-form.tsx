import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

import { cn } from "cn";

export function PasswordResetForm({ className, ...props }: React.ComponentProps<"form">) {
  return (
    <form className={cn("flex flex-col gap-6", className)} {...props}>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="email">Email</FieldLabel>
          <Input
            id="email"
            type="email"
            autoCapitalize="off"
            autoCorrect="off"
            autoComplete="username"
            autoFocus
            placeholder="Enter your email address"
            required
          />
        </Field>
        <Field>
          <Button type="submit">Send password reset email</Button>
        </Field>
      </FieldGroup>
    </form>
  );
}
