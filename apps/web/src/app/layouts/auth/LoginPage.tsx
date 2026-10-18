// src/auth/LoginPage.tsx
import { useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { AuthLayout, AuthSwitch, SocialLogin } from "./AuthLayout";

export default function LoginPage() {
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [formError, setFormError] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!identifier.trim()) return setFormError("Digite seu usuário ou e-mail.");
    if (!password) return setFormError("Digite sua senha.");
    setFormError("");
    // TODO: call sign-in API here
  }

  return (
    <AuthLayout title="Sign in to DiamoMD">
      <form className="auth-form" onSubmit={submit} noValidate>
        <label>
          <span>Username or email address</span>
          <input
            type="text"
            value={identifier}
            onChange={(e) => {
              setIdentifier(e.target.value);
              setFormError("");
            }}
            autoComplete="username"
          />
        </label>
        <label>
          <span>Password</span>
          <div className="auth-password">
            <input
              type="password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setFormError("");
              }}
              autoComplete="current-password"
            />
            <button type="button" className="forgot-link" onClick={() => navigate({ to: "/password-reset" })}>
              Forgot password?
            </button>
          </div>
        </label>
        {formError && (
          <p className="auth-form-error" role="alert">
            {formError}
          </p>
        )}
        <button className="auth-submit" type="submit">
          Sign in
        </button>
      </form>
      <SocialLogin />
      <AuthSwitch text="Don’t have an account?" label="Create an account" to="/signup" />
    </AuthLayout>
  );
}
