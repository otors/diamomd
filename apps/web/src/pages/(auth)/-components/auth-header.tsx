import { Diamomd } from "@/components/icons/diamomd";
import { Link } from "@tanstack/react-router";

export function AuthHeader({ title, hint }: { title: string; hint?: string }) {
  return (
    <header className="flex flex-col items-center gap-1 text-center">
      <Link to="/" className="mb-3">
        <Diamomd size={90} />
      </Link>
      <h1 className="text-2xl font-bold">{title}</h1>
      {hint && <p className="text-sm text-balance text-muted-foreground">{hint}</p>}
    </header>
  );
}
