import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth-client";
import { describeAuthError, NETWORK_ERROR_MESSAGE } from "@/lib/auth-errors";
import { USERNAME_MAX_LENGTH, usernameSchema } from "@diamomd/shared/auth";
import { useForm } from "@tanstack/react-form";
import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { AuthHeader } from "./-components/auth-header";
import { FormError } from "./-components/form-error";
import {
  blurAndValidate,
  describedBy,
  isLocalPath,
  suggestUsernameFromUser,
  toMessages,
  validatesLive,
} from "./-components/form-helpers";

const USERNAME_CHECK_DEBOUNCE_MS = 500;
const USERNAME_TAKEN_MESSAGE = describeAuthError({ code: "USERNAME_IS_ALREADY_TAKEN", status: 400 }).message;

interface GoogleAuthSearch {
  redirect?: string;
}

type SubmitResult = string | { fields: { username?: string } } | undefined;

export const Route = createFileRoute("/(auth)/googleauth")({
  validateSearch: (search): GoogleAuthSearch => (isLocalPath(search.redirect) ? { redirect: search.redirect } : {}),
  beforeLoad: async ({ context, search }) => {
    const session = await context.auth.getSession();
    if (!session) {
      throw redirect({
        to: "/signin",
        search: search.redirect ? { redirect: search.redirect } : {},
      });
    }
    if (session.user.username) {
      throw redirect({ href: search.redirect ?? "/" });
    }
    return {
      suggestedUsername: suggestUsernameFromUser(session.user),
      userEmail: session.user.email,
    };
  },
  component: GoogleAuthPage,
  head: () => ({ meta: [{ title: "Choose your username | Diamo.md" }] }),
});

function GoogleAuthPage() {
  const { redirect: redirectTo } = Route.useSearch();
  const { suggestedUsername, userEmail } = Route.useRouteContext();
  const router = useRouter();

  const form = useForm({
    defaultValues: { username: suggestedUsername },
    validators: {
      onSubmitAsync: async ({ value }): Promise<SubmitResult> => {
        try {
          const { error } = await authClient.updateUser({
            username: value.username,
            displayUsername: value.username,
          });
          if (!error) return undefined;
          const described = describeAuthError(error);
          return described.field === "username" ? { fields: { username: described.message } } : described.message;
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
    <div className="flex flex-col gap-6 mb-22.5">
      <AuthHeader title="Choose your username" />

      <p className="text-center text-sm text-balance text-muted-foreground">
        Signed in as <span className="font-medium text-foreground">{userEmail}</span>. Pick a username to finish setting
        up your account.
      </p>

      <form
        noValidate
        className="flex flex-col gap-6"
        onSubmit={(event) => {
          event.preventDefault();
          void form.handleSubmit();
        }}
      >
        <form.Subscribe selector={(state) => state.errorMap.onSubmit}>
          {(submitError) => <FormError message={typeof submitError === "string" ? submitError : undefined} />}
        </form.Subscribe>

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
                <Field data-invalid={invalid}>
                  <FieldLabel className="font-semibold" htmlFor={field.name}>
                    Username
                  </FieldLabel>
                  <Input
                    id={field.name}
                    name={field.name}
                    maxLength={USERNAME_MAX_LENGTH}
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    autoFocus
                    placeholder="Username"
                    required
                    value={field.state.value}
                    onChange={(event) => field.handleChange(event.target.value)}
                    onBlur={() => blurAndValidate(field)}
                    aria-invalid={invalid}
                    aria-describedby={describedBy("username-hint", invalid && "username-error")}
                  />
                  <FieldDescription id="username-hint">
                    Username may only contain letters, numbers and single hyphens, and cannot start or end with a
                    hyphen. It cannot be changed later.
                  </FieldDescription>
                  <FieldError id="username-error" errors={toMessages(field.state.meta.errors)} />
                </Field>
              );
            }}
          </form.Field>

          <form.Subscribe selector={(state) => state.isSubmitting}>
            {(isSubmitting) => (
              <Field>
                <Button type="submit" disabled={isSubmitting}>
                  {isSubmitting ? "Saving…" : "Continue"}
                </Button>
              </Field>
            )}
          </form.Subscribe>
        </FieldGroup>
      </form>
    </div>
  );
}
