export function toMessages(errors: readonly unknown[]) {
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

export function validatesLive(field: LiveValidatedField) {
  return field.state.meta.isBlurred || field.form.state.submissionAttempts > 0;
}

export function blurAndValidate(field: LiveValidatedField) {
  field.handleBlur();
  void field.validate("change");
}

export function describedBy(...ids: (string | false)[]) {
  return ids.filter(Boolean).join(" ") || undefined;
}
