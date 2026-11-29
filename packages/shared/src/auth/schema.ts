import { z } from "zod";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_STRONG_LENGTH,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
} from "./limits.js";

export const usernameSchema = z
  .string()
  .min(USERNAME_MIN_LENGTH, "Choose a username.")
  .max(USERNAME_MAX_LENGTH, `The username can be at most ${USERNAME_MAX_LENGTH} characters.`)
  .regex(/^[A-Za-z0-9-]*$/, "The username may only contain letters, numbers and hyphens.")
  .regex(/^(?!-)/, "The username cannot start with a hyphen.")
  .regex(/(?<!-)$/, "The username cannot end with a hyphen.")
  .regex(/^(?!.*--)/, "The username cannot contain two hyphens in a row.");

export function normalizeUsername(username: string): string {
  return username.toLowerCase();
}

export interface PasswordChecks {
  strongLength: boolean;
  minLength: boolean;
  number: boolean;
  lowercase: boolean;
}

export function passwordChecks(password: string): PasswordChecks {
  return {
    strongLength: password.length >= PASSWORD_STRONG_LENGTH,
    minLength: password.length >= PASSWORD_MIN_LENGTH,
    number: /\d/.test(password),
    lowercase: /[a-z]/.test(password),
  };
}

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `The password must be at least ${PASSWORD_MIN_LENGTH} characters.`)
  .max(PASSWORD_MAX_LENGTH, `The password can be at most ${PASSWORD_MAX_LENGTH} characters.`)
  .refine((password) => {
    const checks = passwordChecks(password);
    return checks.strongLength || (checks.number && checks.lowercase);
  }, `The password needs a number and a lowercase letter, or at least ${PASSWORD_STRONG_LENGTH} characters.`);

export const emailSchema = z.email("Enter a valid email address.");

export const signUpSchema = z.object({
  email: emailSchema,
  username: usernameSchema,
  password: passwordSchema,
});

export type SignUpInput = z.infer<typeof signUpSchema>;
