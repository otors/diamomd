import { MAX_NAME_BYTES, utf8Bytes, validateName } from "@diamomd/shared/names";
import { useForm } from "@tanstack/react-form";
import { useNavigate } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { createNode } from "@/lib/nodes-api";
import { ApiError } from "@/lib/notes-api";
import { FormError } from "@/pages/(auth)/-components/form-error";
import { blurAndValidate, describedBy, toMessages, validatesLive } from "@/pages/(auth)/-components/form-helpers";

function checkName(value: string) {
  const parsed = validateName(value);
  return parsed.ok ? undefined : parsed.error.message;
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function fitNameBytes(value: string) {
  if (utf8Bytes(value) <= MAX_NAME_BYTES) return value;
  let fitted = "";
  for (const { segment } of graphemes.segment(value)) {
    if (utf8Bytes(fitted + segment) > MAX_NAME_BYTES) break;
    fitted += segment;
  }
  return fitted;
}

function describeCreateError(error: unknown) {
  if (error instanceof ApiError && error.status < 500) {
    if (error.code === "NAME_CONFLICT") return "You already have a Treasure with this name.";
    return error.message;
  }
  return "Couldn't create the Treasure. Check your connection and try again.";
}

export function NewTreasureDialog({ username }: { username: string }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  const form = useForm({
    defaultValues: { name: "" },
    validators: {
      onSubmitAsync: async ({ value }) => {
        try {
          const treasure = await createNode({ parentId: null, name: value.name, isFolder: true });
          void navigate({ to: "/u/$username/$treasure", params: { username, treasure: treasure.displayName } });
          return undefined;
        } catch (error) {
          return describeCreateError(error);
        }
      },
    },
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) form.reset();
      }}
    >
      <DialogTrigger render={<Button size="sm" />}>
        <Plus data-icon="inline-start" aria-hidden />
        New Treasure
      </DialogTrigger>
      <DialogContent>
        <form
          noValidate
          className="flex flex-col gap-6"
          onSubmit={(event) => {
            event.preventDefault();
            void form.handleSubmit();
          }}
        >
          <DialogHeader>
            <DialogTitle>New Treasure</DialogTitle>
            <DialogDescription>Anyone can read your Treasures.</DialogDescription>
          </DialogHeader>

          <form.Subscribe selector={(state) => state.errorMap.onSubmit}>
            {(submitError) => <FormError message={typeof submitError === "string" ? submitError : undefined} />}
          </form.Subscribe>

          <FieldGroup>
            <form.Field
              name="name"
              validators={{
                onChange: ({ value, fieldApi }) => (validatesLive(fieldApi) ? checkName(value) : undefined),
                onSubmit: ({ value }) => checkName(value),
              }}
            >
              {(field) => {
                const invalid = field.state.meta.errors.length > 0;
                return (
                  <Field data-invalid={invalid}>
                    <FieldLabel className="font-semibold" htmlFor="treasure_name">
                      Name
                    </FieldLabel>
                    <Input
                      id="treasure_name"
                      name={field.name}
                      autoComplete="off"
                      autoFocus
                      required
                      value={field.state.value}
                      onChange={(event) => field.handleChange(fitNameBytes(event.target.value))}
                      onBlur={() => blurAndValidate(field)}
                      aria-invalid={invalid}
                      aria-describedby={describedBy(invalid && "treasure-name-error")}
                    />
                    <FieldError id="treasure-name-error" errors={toMessages(field.state.meta.errors)} />
                  </Field>
                );
              }}
            </form.Field>
          </FieldGroup>

          <DialogFooter>
            <form.Subscribe selector={(state) => state.isSubmitting}>
              {(isSubmitting) => (
                <Button type="submit" disabled={isSubmitting}>
                  {isSubmitting ? "Creating…" : "Create Treasure"}
                </Button>
              )}
            </form.Subscribe>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
