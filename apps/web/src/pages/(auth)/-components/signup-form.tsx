import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth-client";
import { describeAuthError, NETWORK_ERROR_MESSAGE, type SignUpField } from "@/lib/auth-errors";
import {
  PASSWORD_MAX_LENGTH,
  USERNAME_MAX_LENGTH,
  emailSchema,
  passwordSchema,
  usernameSchema,
} from "@diamomd/shared/auth";
import { useForm } from "@tanstack/react-form";
import { useNavigate } from "@tanstack/react-router";
import { cn } from "cn";
import { PasswordRequirements } from "./password-requirements";

const USERNAME_CHECK_DEBOUNCE_MS = 500;
const USERNAME_TAKEN_MESSAGE = describeAuthError({ code: "USERNAME_IS_ALREADY_TAKEN", status: 400 }).message;

function Required() {
  return (
    <span aria-hidden className="text-destructive">
      *
    </span>
  );
}

function toMessages(errors: readonly unknown[]) {
  return errors.map((error) => ({
    message: typeof error === "string" ? error : (error as { message?: string } | undefined)?.message,
  }));
}

interface LiveValidatedField {
  state: { meta: { isBlurred: boolean } };
  form: { state: { submissionAttempts: number } };
  handleBlur: () => void;
  validate: (cause: "change") => unknown;
}

function validatesLive(field: LiveValidatedField) {
  return field.state.meta.isBlurred || field.form.state.submissionAttempts > 0;
}

function blurAndValidate(field: LiveValidatedField) {
  field.handleBlur();
  void field.validate("change");
}

function describedBy(...ids: (string | false)[]) {
  return ids.filter(Boolean).join(" ") || undefined;
}

type SubmitResult = { form?: string; fields?: Partial<Record<SignUpField, string>> } | undefined;

interface SignUpFormProps extends Omit<React.ComponentProps<"form">, "onSubmit"> {
  onSuccess?: () => void;
}

export function SignUpForm({ className, onSuccess, ...props }: SignUpFormProps) {
  const navigate = useNavigate();

  const form = useForm({
    defaultValues: { username: "", email: "", password: "" },
    validators: {
      onSubmitAsync: async ({ value }): Promise<SubmitResult> => {
        try {
          const { error } = await authClient.signUp.email({
            email: value.email,
            password: value.password,
            name: value.username,
            username: value.username,
          });
          if (!error) return undefined;
          const described = describeAuthError(error);
          return described.field ? { fields: { [described.field]: described.message } } : { form: described.message };
        } catch {
          return { form: NETWORK_ERROR_MESSAGE };
        }
      },
    },
    onSubmit: async () => {
      if (onSuccess) {
        onSuccess();
      } else {
        await navigate({ to: "/" });
      }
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
      <FieldGroup className="gap-4">
        <form.Field
          name="username"
          validators={{
            onChange: ({ fieldApi }) =>
              validatesLive(fieldApi) ? fieldApi.parseValueWithSchema(usernameSchema) : undefined,
            onSubmit: usernameSchema,
            onChangeAsyncDebounceMs: USERNAME_CHECK_DEBOUNCE_MS,
            onChangeAsync: async ({ value, signal }) => {
              if (!usernameSchema.safeParse(value).success) return undefined;
              const { data } = await authClient.isUsernameAvailable({ username: value, fetchOptions: { signal } });
              return data?.available === false ? USERNAME_TAKEN_MESSAGE : undefined;
            },
          }}
        >
          {(field) => {
            const invalid = field.state.meta.errors.length > 0;
            return (
              <Field className="group" data-invalid={invalid}>
                <FieldLabel htmlFor={field.name}>
                  Username
                  <Required />
                </FieldLabel>
                <Input
                  id={field.name}
                  name={field.name}
                  maxLength={USERNAME_MAX_LENGTH}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="Username"
                  required
                  value={field.state.value}
                  onChange={(event) => field.handleChange(event.target.value)}
                  onBlur={() => blurAndValidate(field)}
                  aria-invalid={invalid}
                  aria-describedby={describedBy("username-hint", invalid && "username-error")}
                />
                <FieldDescription id="username-hint" className="hidden group-focus-within:block">
                  Username may only contain alphanumeric characters or single hyphens, and cannot begin or end with a
                  hyphen.
                </FieldDescription>
                <FieldError id="username-error" errors={toMessages(field.state.meta.errors)} />
              </Field>
            );
          }}
        </form.Field>

        <form.Field
          name="email"
          validators={{
            onChange: ({ fieldApi }) =>
              validatesLive(fieldApi) ? fieldApi.parseValueWithSchema(emailSchema) : undefined,
            onSubmit: emailSchema,
          }}
        >
          {(field) => {
            const invalid = field.state.meta.errors.length > 0;
            return (
              <Field data-invalid={invalid}>
                <FieldLabel htmlFor={field.name}>
                  Email
                  <Required />
                </FieldLabel>
                <Input
                  id={field.name}
                  name={field.name}
                  type="email"
                  autoComplete="email"
                  placeholder="Email"
                  required
                  value={field.state.value}
                  onChange={(event) => field.handleChange(event.target.value)}
                  onBlur={() => blurAndValidate(field)}
                  aria-invalid={invalid}
                  aria-describedby={describedBy(invalid && "email-error")}
                />
                <FieldError id="email-error" errors={toMessages(field.state.meta.errors)} />
              </Field>
            );
          }}
        </form.Field>

        <form.Field
          name="password"
          validators={{
            onChange: ({ fieldApi }) =>
              validatesLive(fieldApi) ? fieldApi.parseValueWithSchema(passwordSchema) : undefined,
            onSubmit: passwordSchema,
          }}
        >
          {(field) => {
            const invalid = field.state.meta.errors.length > 0;
            return (
              <Field className="group" data-invalid={invalid}>
                <FieldLabel htmlFor={field.name}>
                  Password
                  <Required />
                </FieldLabel>
                <Input
                  id={field.name}
                  name={field.name}
                  type="password"
                  maxLength={PASSWORD_MAX_LENGTH}
                  autoComplete="new-password"
                  placeholder="Password"
                  required
                  value={field.state.value}
                  onChange={(event) => field.handleChange(event.target.value)}
                  onBlur={() => blurAndValidate(field)}
                  aria-invalid={invalid}
                  aria-describedby={describedBy("password-hint", invalid && "password-error")}
                />
                <PasswordRequirements
                  id="password-hint"
                  password={field.state.value}
                  className="hidden group-focus-within:flex"
                />
                <FieldError
                  id="password-error"
                  className="group-focus-within:hidden"
                  errors={toMessages(field.state.meta.errors)}
                />
              </Field>
            );
          }}
        </form.Field>

        <form.Subscribe selector={(state) => [state.errorMap.onSubmit, state.isSubmitting] as const}>
          {([submitError, isSubmitting]) => (
            <Field>
              <FieldError>{typeof submitError === "string" ? submitError : undefined}</FieldError>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? "Signing up…" : "Sign up"}
              </Button>
            </Field>
          )}
        </form.Subscribe>
      </FieldGroup>
    </form>
  );
}
