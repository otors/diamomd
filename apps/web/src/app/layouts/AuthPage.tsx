import { useState } from "react";
import type { FormEvent } from "react";

const githubIconUrl = "/github-icon.png";

function AuthPage({
  mode,
  onSwitch,
  onHome,
  lightMode,
}: {
  mode: "signin" | "signup";
  onSwitch: (mode: "signin" | "signup") => void;
  onHome: () => void;
  lightMode: boolean;
}) {
  const isSignUp = mode === "signup";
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
    if (isSignUp && !username.trim()) return setFormError("Digite um nome de usuário.");
    if (isSignUp && !validUsername) return setFormError("O nome de usuário não atende às regras exigidas.");
    if (!email.trim()) return setFormError(isSignUp ? "Digite seu e-mail." : "Digite seu usuário ou e-mail.");
    if (isSignUp && !/^\S+@\S+\.\S+$/.test(email)) return setFormError("Digite um e-mail válido.");
    if (!password) return setFormError("Digite sua senha.");
    setFormError("");
  }

  return (
    <main className={lightMode ? "auth-page light-auth" : "auth-page"}>
      <section className={`auth-card${isSignUp ? " signup" : ""}`}>
        <button className="auth-logo" type="button" onClick={onHome} aria-label="DiamoMD home">
          <span aria-hidden="true" />
        </button>
        <h1>{isSignUp ? "Create your DiamoMD account" : "Sign in to DiamoMD"}</h1>
        <form className="auth-form" onSubmit={submit} noValidate>
          {isSignUp && (
            <label>
              <span>Username</span>
              <input
                value={username}
                onChange={(event) => {
                  setUsername(event.target.value);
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
          )}
          <label>
            <span>{isSignUp ? "Email" : "Username or email address"}</span>
            <input
              type={isSignUp ? "email" : "text"}
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                setFormError("");
              }}
              autoComplete={isSignUp ? "email" : "username"}
            />
          </label>
          <label>
            <span>Password</span>
            <div className="auth-password">
              <input
                type="password"
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                  setFormError("");
                }}
                autoComplete={isSignUp ? "new-password" : "current-password"}
              />
              {!isSignUp && (
                <button type="button" className="forgot-link">
                  Forgot password?
                </button>
              )}
            </div>
            {isSignUp && (
              <>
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
              </>
            )}
          </label>
          {formError && (
            <p className="auth-form-error" role="alert">
              {formError}
            </p>
          )}
          <button className="auth-submit" type="submit">
            {isSignUp ? "Sign up" : "Sign in"}
          </button>
        </form>
        <div className="auth-divider">
          <span>or</span>
        </div>
        <div className="social-login">
          <button type="button">
            <svg className="google-mark" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M21.35 10.1h-9.18v3.96h5.26c-.23 1.27-.93 2.34-1.98 3.07v2.51h3.2c1.87-1.72 2.95-4.26 2.95-7.24 0-.69-.06-1.35-.25-2.3Z"
              />
              <path
                fill="#34A853"
                d="M12.17 21.7c2.67 0 4.91-.88 6.55-2.38l-3.2-2.51c-.89.6-2.02.96-3.35.96-2.58 0-4.77-1.74-5.55-4.08H3.32v2.59a9.9 9.9 0 0 0 8.85 5.42Z"
              />
              <path fill="#FBBC05" d="M6.62 12.73a5.95 5.95 0 0 1 0-3.46V6.68H3.32a9.9 9.9 0 0 0 0 8.64l3.3-2.59Z" />
              <path
                fill="#EA4335"
                d="M12.17 5.19c1.46 0 2.77.5 3.8 1.49l2.85-2.85C17.08 2.27 14.84 1.3 12.17 1.3a9.9 9.9 0 0 0-8.85 5.38l3.3 2.59c.78-2.34 2.97-4.08 5.55-4.08Z"
              />
            </svg>
            Google
          </button>
          <button type="button">
            <img src={githubIconUrl} alt="" />
            Github
          </button>
        </div>
        <p className="auth-switch">
          {isSignUp ? "Already have an account?" : "Don’t have an account?"}{" "}
          <button type="button" onClick={() => onSwitch(isSignUp ? "signin" : "signup")}>
            {isSignUp ? "Sign in" : "Create an account"}
          </button>
        </p>
      </section>
    </main>
  );
}
export default AuthPage;
