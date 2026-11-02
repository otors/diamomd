import { z } from "zod";
import { parsePath, validateName } from "./validate.js";

/**
 * A single note name, for forms. The output is the string unchanged (the user's text);
 * call `validateName` on the backend to get the normalized `name` and `displayName`.
 * The failing rule is available as `issue.params.reason`.
 */
export const nameSchema = z.string().superRefine((value, ctx) => {
  const result = validateName(value);
  if (!result.ok) {
    ctx.addIssue({ code: "custom", message: result.error.message, params: { reason: result.error.code } });
  }
});

/** A typed path of names joined by "/" (already decoded), for forms such as the landing page input. */
export const pathSchema = z.string().superRefine((value, ctx) => {
  const result = parsePath(value);
  if (!result.ok) {
    ctx.addIssue({
      code: "custom",
      message: result.error.message,
      params: { reason: result.error.code, segmentIndex: result.error.segmentIndex },
    });
  }
});
