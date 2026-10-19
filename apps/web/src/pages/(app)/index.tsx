import HomePage from "@/app/layouts/HomePage";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/(app)/")({
  component: HomePage,
  head: () => ({ meta: [{ title: "Diamo.md | Inline markdown editor, online" }] }),
});

// function Home() {
//   return (
//     <>
//       <header></header>
//       <main>
//         <div>Hello "/(app)/"!</div>
//       </main>
//       <footer></footer>
//     </>
//   );
// }
