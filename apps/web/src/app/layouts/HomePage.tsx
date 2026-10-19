import { DiamomdDefaultColor } from "@/components/icons/diamomd";
import { DiamomdLockup } from "@/components/icons/diamomd-lockup";
import { GitHub } from "@/components/icons/github";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { ButtonGroup, ButtonGroupText } from "@/components/ui/button-group";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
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
                <NavigationMenuLink render={<a href="/ecosystem" />}>Ecosystem</NavigationMenuLink>
              </NavigationMenuItem>
              <NavigationMenuItem>
                <NavigationMenuLink render={<a href="/plugin" />}>Obsidian Plugin</NavigationMenuLink>
              </NavigationMenuItem>
              <NavigationMenuItem>
                <NavigationMenuLink render={<a href="/help" />}>Help</NavigationMenuLink>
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
                <NavigationMenuLink render={<a href="/community" />}>Community</NavigationMenuLink>
              </NavigationMenuItem>
              <NavigationMenuItem>
                <NavigationMenuLink render={<Link to="/signin" />}>Account</NavigationMenuLink>
              </NavigationMenuItem>
            </NavigationMenuList>
          </NavigationMenu>
        </div>
      </header>
      <main className="flex min-h-screen items-center justify-center py-22.5 bg-background">
        <div className="mx-auto w-280 max-w-[90%] text-center">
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
