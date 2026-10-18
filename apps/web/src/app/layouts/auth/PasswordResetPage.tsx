// src/auth/ResetPasswordPage.tsx
import { useState } from "react";
import type { FormEvent } from "react";
import { AuthLayout, AuthSwitch } from "./AuthLayout";

export default function ResetPasswordPage() {
  const [email, setEmail] = useState("");
  const [formError, setFormError] = useState("");
  const [sent, setSent] = useState(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!email.trim()) return setFormError("Digite seu e-mail.");
    if (!/^\S+@\S+\.\S+$/.test(email)) return setFormError("Digite um e-mail válido.");
    setFormError("");
    // TODO: call "request password reset" API here
    setSent(true);
  }

  return (
    <AuthLayout title="Reset your password">
      {sent ? (
        <p role="status">
          Se existir uma conta com o e-mail <strong>{email}</strong>, enviaremos um link para redefinir sua senha.
        </p>
      ) : (
        <form className="auth-form" onSubmit={submit} noValidate>
          <label>
            <span>Email</span>
            <input
              type="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setFormError("");
              }}
              autoComplete="email"
            />
            <small className="auth-field-hint">
              Digite o e-mail da sua conta e enviaremos um link para redefinir sua senha.
            </small>
          </label>
          {formError && (
            <p className="auth-form-error" role="alert">
              {formError}
            </p>
          )}
          <button className="auth-submit" type="submit">
            Send reset link
          </button>
        </form>
      )}
      <AuthSwitch text="Remembered it?" label="Back to sign in" to="/login" />
    </AuthLayout>
  );
}
