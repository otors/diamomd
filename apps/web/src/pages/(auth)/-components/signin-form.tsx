import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Link } from "@tanstack/react-router";
import { cn } from "cn";

export function SignInForm({ className, ...props }: React.ComponentProps<"form">) {
  return (
    <form className={cn("flex flex-col gap-6", className)} {...props}>
      <FieldGroup>
        <Field>
          <FieldLabel className="font-semibold" htmlFor="login_field">
            Username or email address
          </FieldLabel>
          <Input
            id="login_field"
            type="text"
            autoCapitalize="off"
            autoCorrect="off"
            autoComplete="username"
            autoFocus
            required
          />
        </Field>
        <Field>
          <div className="flex items-center">
            <FieldLabel className="font-semibold" htmlFor="password">
              Password
            </FieldLabel>
            <Link
              to="/password-reset"
              className="text-muted-foreground ml-auto text-sm underline-offset-4 hover:underline"
            >
              Forgot your password?
            </Link>
          </div>
          <Input id="password" type="password" autoComplete="current-password" required />
        </Field>
        <Field>
          <Button type="submit">Login</Button>
        </Field>
      </FieldGroup>
    </form>
  );
}
