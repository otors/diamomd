// src/auth/AuthLayout.tsx
import type { ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import type { LinkProps } from "@tanstack/react-router";

const githubIconUrl = "/github-icon.png";

export function AuthLayout({
  title,
  signup = false,
  children,
}: {
  title: string;
  signup?: boolean;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  const lightMode = false;

  return (
    <main className={lightMode ? "auth-page light-auth" : "auth-page"}>
      <section className={`auth-card${signup ? " signup" : ""}`}>
        <button className="auth-logo" type="button" onClick={() => navigate({ to: "/" })} aria-label="DiamoMD home">
          <span aria-hidden="true" />
        </button>
        <h1>{title}</h1>
        {children}
      </section>
    </main>
  );
}

export function AuthSwitch({ text, label, to }: { text: string; label: string; to: LinkProps["to"] }) {
  const navigate = useNavigate();
  return (
    <p className="auth-switch">
      {text}{" "}
      <button type="button" onClick={() => navigate({ to })}>
        {label}
      </button>
    </p>
  );
}

export function SocialLogin() {
  return (
    <>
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
          GitHub
        </button>
      </div>
    </>
  );
}
