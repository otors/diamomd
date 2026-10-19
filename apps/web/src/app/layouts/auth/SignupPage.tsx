// src/auth/SignupPage.tsx
import { useState } from "react";
import type { FormEvent } from "react";
import { AuthLayout, AuthSwitch, SocialLogin } from "./AuthLayout";

export default function SignupPage() {
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [formError, setFormError] = useState("");
  const [submitted, setSubmitted] = useState(false);

  const validUsername = /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(username);
  const validPassword =
    password.length >= 8 &&
    /[!@#$+_]/.test(password) &&
    /[A-Z]/.test(password) &&
    /[a-z]/.test(password) &&
    /\d/.test(password);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    if (!username.trim()) return setFormError("Digite um nome de usuário.");
    if (!validUsername) return setFormError("O nome de usuário não atende às regras exigidas.");
    if (!email.trim()) return setFormError("Digite seu e-mail.");
    if (!/^\S+@\S+\.\S+$/.test(email)) return setFormError("Digite um e-mail válido.");
    if (!password) return setFormError("Digite sua senha.");
    setFormError("");
    // TODO: call sign-up API here
  }

  return (
    <AuthLayout title="Create your DiamoMD account" signup>
      <form className="auth-form" onSubmit={submit} noValidate>
        <label>
          <span>Username</span>
          <input
            value={username}
            onChange={(e) => {
              setUsername(e.target.value);
              setFormError("");
            }}
            autoComplete="username"
          />
          <small className="auth-field-hint">
            O nome de usuário pode conter apenas caracteres alfanuméricos ou hifens simples, e não pode começar nem
            terminar com um hífen.
          </small>
          {submitted && username && !validUsername && (
            <small className="auth-field-error">Use apenas letras, números e hifens simples.</small>
          )}
        </label>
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
              autoComplete="new-password"
            />
          </div>
          <small className="auth-field-hint">
            A senha deve ter pelo menos 15 caracteres OU pelo menos 8 caracteres, incluindo um número e uma letra
            minúscula.
          </small>
          {submitted && password && !validPassword && (
            <ul className="password-rules">
              <li>8 ou mais caracteres</li>
              <li>1 caractere especial (@, #, +, _)</li>
              <li>1 letra maiúscula</li>
              <li>1 letra minúscula</li>
              <li>1 número</li>
            </ul>
          )}
        </label>
        {formError && (
          <p className="auth-form-error" role="alert">
            {formError}
          </p>
        )}
        <button className="auth-submit" type="submit">
          Sign up
        </button>
      </form>
      <SocialLogin />
      <AuthSwitch text="Already have an account?" label="Sign in" to="/login" />
    </AuthLayout>
  );
}
