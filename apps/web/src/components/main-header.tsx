import { Link } from "@tanstack/react-router";
import { DiamomdLockup } from "./icons/diamomd-lockup";
import { NavigationMenu, NavigationMenuItem, NavigationMenuLink, NavigationMenuList } from "./ui/navigation-menu";
import { DiamomdDefaultColor } from "./icons/diamomd";
import { Button } from "./ui/button";
import { GitHub } from "./icons/github";
import { ThemeToggle } from "./theme-toggle";
import { Separator } from "./ui/separator";

export function MainHeader() {
  return (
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
                <GitHub size={24} />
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
  );
}
