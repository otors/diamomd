import { DiamomdDefaultColor } from "@/components/icons/diamomd";
import { DiamomdLockup } from "@/components/icons/diamomd-lockup";
import { GitHub } from "@/components/icons/github";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { ButtonGroup, ButtonGroupText } from "@/components/ui/button-group";
import { Input } from "@/components/ui/input";
import {
  NavigationMenu,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
} from "@/components/ui/navigation-menu";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Link, useNavigate } from "@tanstack/react-router";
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

    if (pathPrefix === "a") {
      navigate({ to: "/a/$", params: { _splat: path } });
    }

    if (pathPrefix === "u") {
      navigate({ to: "/u/$username/$", params: { _splat: path, username } });
    }
  }

  return (
    <>
      <header className="fixed inset-x-0 top-0 z-50 flex items-center justify-center border-b border-transparent bg-background h-22.5">
        <div className="mx-auto w-280 max-w-[90%] flex items-center">
          <Link
            className="header-logo me-4 flex items-center gap-x-2 transition-colors -mt-0.75 text-current"
            to="/"
            aria-label="DiamoMD, Home"
          >
            <DiamomdLockup height={22} variant="no-dot" iconColor={DiamomdDefaultColor} />
          </Link>
          <NavigationMenu aria-label="Main" className="flex max-w-full">
            <NavigationMenuList className="text-sm hidden md:flex items-center text-muted-foreground">
              <NavigationMenuItem>
                <NavigationMenuLink render={<a href="/ecosystem" />}>Ecossistema</NavigationMenuLink>
              </NavigationMenuItem>
              <NavigationMenuItem>
                <NavigationMenuLink render={<a href="/plugin" />}>Obsidian Plugin</NavigationMenuLink>
              </NavigationMenuItem>
              <NavigationMenuItem>
                <NavigationMenuLink render={<a href="/help" />}>Ajuda</NavigationMenuLink>
              </NavigationMenuItem>
              <NavigationMenuItem className="grow" />
              <NavigationMenuItem>
                <Button
                  nativeButton={false}
                  variant="link"
                  size="icon-sm"
                  className="mr-2 p-0!"
                  render={
                    <a
                      href="https://github.com/otors/diamomd"
                      target="_blank"
                      rel="noreferrer"
                      aria-label="DiamoMD on GitHub"
                    />
                  }
                >
                  <GitHub className="size-6!" />
                </Button>
              </NavigationMenuItem>

              <NavigationMenuItem>
                <ThemeToggle />
              </NavigationMenuItem>
              <Separator orientation="vertical" className="mx-2" />
              <NavigationMenuItem>
                <NavigationMenuLink render={<a href="/community" />}>Comunidade</NavigationMenuLink>
              </NavigationMenuItem>
              <NavigationMenuItem>
                <NavigationMenuLink render={<Link to="/signin" />}>Conta</NavigationMenuLink>
              </NavigationMenuItem>
            </NavigationMenuList>
          </NavigationMenu>
        </div>
      </header>
      <main className="flex min-h-dvh items-center justify-center py-22.5 bg-background">
        <div className="mx-auto w-280 max-w-[90%] flex-col items-center text-center px-40">
          <h1 className="text-center text-5xl text-accent-foreground font-bold mb-4">DiamoMD</h1>
          <p className="text-center text-2xl text-muted-foreground font-normal mb-8">Inline markdown editor, online</p>
          <form onSubmit={onGoToPath} className="zoom-120">
            <ButtonGroup className="mx-auto mb-4">
              <ButtonGroupText>
                {window.location.hostname}
                {import.meta.env.BASE_URL}
              </ButtonGroupText>
              <Select
                items={PATH_PREFIXES}
                defaultValue="a"
                onValueChange={(value) => setPathPrefix(value as "a" | "u")}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="w-fit min-w-0">
                  <SelectGroup>
                    {PATH_PREFIXES.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              {pathPrefix === "u" && (
                <Input
                  name="username"
                  aria-label="Username"
                  placeholder="username"
                  value={username}
                  required
                  onChange={(e) => setUsername(e.target.value)}
                  className="field-sizing-content w-auto flex-none! min-w-22 max-w-52"
                />
              )}
              <Input
                name="path"
                aria-label="Path"
                placeholder="your-secret-gem"
                value={path}
                spellCheck={false}
                onChange={(e) => setPath(e.target.value)}
              />
              <Button type="submit" variant="outline">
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
