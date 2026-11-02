import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { cn } from "cn";

function Required() {
  return (
    <span aria-hidden className="text-destructive">
      *
    </span>
  );
}

export function SignUpForm({ className, ...props }: React.ComponentProps<"form">) {
  return (
    <form className={cn("flex flex-col gap-6", className)} {...props}>
      <FieldGroup className="gap-4">
        <Field className="group">
          <FieldLabel htmlFor="username">
            Username
            <Required />
          </FieldLabel>
          <Input id="username" name="username" placeholder="Username" aria-labelledby="username-hint" required />
          <FieldDescription id="username-hint" className="hidden group-focus-within:block">
            Username may only contain alphanumeric characters or single hyphens, and cannot begin or end with a hyphen.
          </FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="email">
            Email
            <Required />
          </FieldLabel>
          <Input id="email" type="email" placeholder="Email" required />
        </Field>
        <Field className="group">
          <FieldLabel htmlFor="password">
            Password
            <Required />
          </FieldLabel>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="new-password"
            placeholder="Password"
            aria-labelledby="password-hint"
            required
          />
          <FieldDescription id="password-hint" className="hidden group-focus-within:block">
            Password should be at least 15 characters OR at least 8 characters including a number and a lowercase
            letter.
          </FieldDescription>
        </Field>
        <Field>
          <Button type="submit">Sign up</Button>
        </Field>
      </FieldGroup>
    </form>
  );
}
