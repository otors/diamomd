import { DiamomdBroken } from "@/components/icons/diamomd-broken";
import { MainHeader } from "@/components/main-header";
import { Link } from "@tanstack/react-router";

export function NotFoundPage() {
  return (
    <>
      <title>404 | Diamo.md</title>
      <MainHeader />
      <main className="flex min-h-screen items-center justify-center py-22.5 bg-background">
        <div className="mx-auto w-280 max-w-[90%] items-center text-center gap-6 flex flex-col">
          <div className="items-center flex justify-center text-9xl gap-4">
            <span>4</span>
            <Link to="/">
              <DiamomdBroken className="size-32" />
            </Link>
            <span>4</span>
          </div>
          <div className="flex flex-col gap-2">
            <h1 className="font-semibold text-2xl">This is not the page you are looking for.</h1>
            <p className="text-sm text-muted-foreground">Click the diamond to return to the main page</p>
          </div>
        </div>
      </main>
    </>
  );
}
