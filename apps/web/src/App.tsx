import { router } from "@/app/router";
import { RouterProvider } from "@tanstack/react-router";

export function App() {
  return (
    <div className="bg-zinc-950 text-white antialiased min-h-screen">
      <RouterProvider router={router} />
    </div>
  );
}

export default App;
