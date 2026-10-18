// import { useEffect, useState } from "react";
// import HomePage from "./app/layouts/HomePage";
// import AuthPage from "./app/layouts/AuthPage";
// import EditorPage from "./app/layouts/EditorPage";
import { RouterProvider } from "@tanstack/react-router";
import { router } from "./app/router";
import { ThemeProvider } from "./components/theme-provider";

// function App() {
//   function getNoteFromPath() {
//     const match = window.location.pathname.match(/^\/a\/(.+)$/);
//     return match ? decodeURIComponent(match[1]) : null;
//   }
//   function getAuthFromPath() {
//     return window.location.pathname === "/sign-up"
//       ? "signup"
//       : window.location.pathname === "/sign-in"
//         ? "signin"
//         : null;
//   }
//   const [noteName, setNoteName] = useState<string | null>(getNoteFromPath);
//   const [authMode, setAuthMode] = useState<"signin" | "signup" | null>(getAuthFromPath);
//   const [lightMode, setLightMode] = useState(() => window.localStorage.getItem("diamo-theme") === "light");
//   useEffect(() => {
//     function syncRoute() {
//       setNoteName(getNoteFromPath());
//       setAuthMode(getAuthFromPath());
//     }
//     window.addEventListener("popstate", syncRoute);
//     return () => window.removeEventListener("popstate", syncRoute);
//   }, []);
//   function updateTheme(value: boolean) {
//     setLightMode(value);
//     window.localStorage.setItem("diamo-theme", value ? "light" : "dark");
//   }
//   function openAuth(mode: "signin" | "signup") {
//     window.history.pushState({}, "", mode === "signin" ? "/sign-in" : "/sign-up");
//     setAuthMode(mode);
//   }
//   function switchAuth(mode: "signin" | "signup") {
//     openAuth(mode);
//   }
//   function openNote(name: string) {
//     window.history.pushState({}, "", `/a/${encodeURIComponent(name)}`);
//     setNoteName(name);
//   }
//   if (noteName)
//     return (
//       <EditorPage
//         noteName={noteName}
//         lightMode={lightMode}
//         onThemeChange={updateTheme}
//         onHome={() => {
//           window.history.pushState({}, "", "/");
//           setNoteName(null);
//         }}
//       />
//     );
//   if (authMode)
//     return (
//       <AuthPage
//         mode={authMode}
//         lightMode={lightMode}
//         onSwitch={switchAuth}
//         onHome={() => {
//           window.history.pushState({}, "", "/");
//           setAuthMode(null);
//         }}
//       />
//     );
//   return (
//     <HomePage
//       lightMode={lightMode}
//       onToggleTheme={() => updateTheme(!lightMode)}
//       onOpenNote={openNote}
//       onOpenAuth={openAuth}
//     />
//   );
// }

function App() {
  return (
    <ThemeProvider>
      <RouterProvider router={router} />
    </ThemeProvider>
  );
}

export default App;
