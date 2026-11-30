import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth-client";
import { describeSignInError, NETWORK_ERROR_MESSAGE } from "@/lib/auth-errors";
import { PASSWORD_MAX_LENGTH } from "@diamomd/shared/auth";
import { useForm } from "@tanstack/react-form";
import { Link, useRouter } from "@tanstack/react-router";
import { cn } from "cn";
import { FormError } from "./form-error";
import { blurAndValidate, describedBy, toMessages, validatesLive } from "./form-helpers";

const LOGIN_REQUIRED = "Enter your username or email address.";
const PASSWORD_REQUIRED = "Enter your password.";

const requireLogin = (value: string) => (value.trim() ? undefined : LOGIN_REQUIRED);
const requirePassword = (value: string) => (value ? undefined : PASSWORD_REQUIRED);

function signIn(login: string, password: string) {
  return login.includes("@")
    ? authClient.signIn.email({ email: login, password })
    : authClient.signIn.username({ username: login, password });
}

interface SignInFormProps extends Omit<React.ComponentProps<"form">, "onSubmit"> {
  redirectTo?: string | undefined;
}

export function SignInForm({ redirectTo, className, ...props }: SignInFormProps) {
  const router = useRouter();

  const form = useForm({
    defaultValues: { login: "", password: "" },
    validators: {
      onSubmitAsync: async ({ value }) => {
        try {
          const { error } = await signIn(value.login.trim(), value.password);
          return error ? describeSignInError(error) : undefined;
        } catch {
          return NETWORK_ERROR_MESSAGE;
        }
      },
    },
    onSubmit: () => {
      router.history.push(redirectTo ?? "/");
    },
  });

  return (
    <form
      noValidate
      className={cn("flex flex-col gap-6", className)}
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
      {...props}
    >
      <form.Subscribe selector={(state) => state.errorMap.onSubmit}>
        {(submitError) => <FormError message={typeof submitError === "string" ? submitError : undefined} />}
      </form.Subscribe>

      <FieldGroup>
        <form.Field
          name="login"
          validators={{
            onChange: ({ value, fieldApi }) => (validatesLive(fieldApi) ? requireLogin(value) : undefined),
            onSubmit: ({ value }) => requireLogin(value),
          }}
        >
          {(field) => {
            const invalid = field.state.meta.errors.length > 0;
            return (
              <Field data-invalid={invalid}>
                <FieldLabel className="font-semibold" htmlFor="login_field">
                  Username or email address
                </FieldLabel>
                <Input
                  id="login_field"
                  name={field.name}
                  type="text"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  autoComplete="username"
                  autoFocus
                  required
                  value={field.state.value}
                  onChange={(event) => field.handleChange(event.target.value)}
                  onBlur={() => blurAndValidate(field)}
                  aria-invalid={invalid}
                  aria-describedby={describedBy(invalid && "login-error")}
                />
                <FieldError id="login-error" errors={toMessages(field.state.meta.errors)} />
              </Field>
            );
          }}
        </form.Field>

        <form.Field
          name="password"
          validators={{
            onChange: ({ value, fieldApi }) => (validatesLive(fieldApi) ? requirePassword(value) : undefined),
            onSubmit: ({ value }) => requirePassword(value),
          }}
        >
          {(field) => {
            const invalid = field.state.meta.errors.length > 0;
            return (
              <Field data-invalid={invalid}>
                <div className="flex items-center">
                  <FieldLabel className="font-semibold" htmlFor={field.name}>
                    Password
                  </FieldLabel>
                  <Link
                    to="/password-reset"
                    tabIndex={-1}
                    className="text-muted-foreground ml-auto text-sm underline-offset-4 hover:underline"
                  >
                    Forgot your password?
                  </Link>
                </div>
                <Input
                  id={field.name}
                  name={field.name}
                  type="password"
                  maxLength={PASSWORD_MAX_LENGTH}
                  autoComplete="current-password"
                  required
                  value={field.state.value}
                  onChange={(event) => field.handleChange(event.target.value)}
                  onBlur={() => blurAndValidate(field)}
                  aria-invalid={invalid}
                  aria-describedby={describedBy(invalid && "password-error")}
                />
                <FieldError id="password-error" errors={toMessages(field.state.meta.errors)} />
              </Field>
            );
          }}
        </form.Field>

        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(isSubmitting) => (
            <Field>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? "Signing in…" : "Login"}
              </Button>
            </Field>
          )}
        </form.Subscribe>
      </FieldGroup>
    </form>
  );
}
