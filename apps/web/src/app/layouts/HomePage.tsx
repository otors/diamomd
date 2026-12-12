import { GemBackground } from "@/components/gem-background";
import { MainHeader } from "@/components/main-header";
import { Button } from "@/components/ui/button";
import { ButtonGroup, ButtonGroupText } from "@/components/ui/button-group";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { splitVaultPath } from "@/lib/vault-path";
import { useNavigate } from "@tanstack/react-router";
import React, { useState } from "react";

const PATH_PREFIXES: { label: string; value: "a" | "u" }[] = [
  { label: "a/", value: "a" },
  { label: "u/", value: "u" },
];

function HomePage() {
  const navigate = useNavigate();
  const [pathPrefix, setPathPrefix] = useState<"a" | "u">(PATH_PREFIXES[0].value);
  const [username, setUsername] = useState<string>("");
  const [path, setPath] = useState("");

  function onGoToPath(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmedPath = path.trim();
    if (pathPrefix === "a") {
      if (!trimmedPath) return;
      void navigate({ to: "/a/$", params: { _splat: trimmedPath } });
      return;
    }

    const trimmedUsername = username.trim();
    if (!trimmedUsername) return;
    const { root: treasure, subPath } = splitVaultPath(trimmedPath);
    if (!treasure) void navigate({ to: "/u/$username", params: { username: trimmedUsername } });
    else if (!subPath) void navigate({ to: "/u/$username/$treasure", params: { username: trimmedUsername, treasure } });
    else
      void navigate({
        to: "/u/$username/$treasure/$",
        params: { username: trimmedUsername, treasure, _splat: subPath },
      });
  }

  return (
    <>
      <MainHeader />
      <main className="relative flex min-h-screen items-center justify-center overflow-hidden py-22.5 bg-background">
        <GemBackground />
        <div className="relative z-10 mx-auto w-280 max-w-[90%] text-center">
          <h1 className="text-center text-5xl text-accent-foreground font-bold mb-4">DiamoMD</h1>
          <p className="text-center text-2xl text-muted-foreground font-normal mb-8">Inline markdown editor, online</p>
          <form onSubmit={onGoToPath} className="w-full">
            <ButtonGroup className="mx-auto mb-4 w-full max-w-160 text-lg">
              <ButtonGroupText className="px-3.5 text-lg">
                {window.location.hostname}
                {import.meta.env.BASE_URL}
              </ButtonGroupText>
              <Select
                items={PATH_PREFIXES}
                defaultValue="a"
                onValueChange={(value) => setPathPrefix(value as "a" | "u")}
              >
                <SelectTrigger className="px-3 text-lg data-[size=default]:h-11 [&_svg:not([class*='size-'])]:size-5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="w-fit min-w-0">
                  <SelectGroup>
                    {PATH_PREFIXES.map((item) => (
                      <SelectItem key={item.value} value={item.value} className="text-base">
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              {pathPrefix === "u" && (
                <InputGroup className="field-sizing-content h-11 w-auto max-w-36">
                  <InputGroupInput
                    name="username"
                    aria-label="Username"
                    placeholder="username"
                    value={username}
                    maxLength={39}
                    required
                    onChange={(e) => setUsername(e.target.value)}
                    className="field-sizing-content h-full w-auto max-w-32 flex-none! px-3 text-lg md:text-lg"
                  />
                  <InputGroupAddon align="inline-end" className="text-lg">
                    /
                  </InputGroupAddon>
                </InputGroup>
              )}
              <Input
                name="path"
                aria-label="Path"
                placeholder="your-secret-gem"
                value={path}
                required={pathPrefix === "a"}
                spellCheck={false}
                onChange={(e) => setPath(e.target.value)}
                className="h-11 px-3 text-lg md:text-lg"
              />
              <Button type="submit" variant="outline" className="h-11 px-5 text-lg">
                Go
              </Button>
            </ButtonGroup>
          </form>
          <p className="text-muted-foreground font-light">Create a public note</p>
        </div>
      </main>
    </>
  );
}

export default HomePage;
