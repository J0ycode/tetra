import type { ReactNode } from "react";
import { LogOut } from "lucide-react";
import { logout } from "@/app/login/actions";
import type { Profile } from "@/lib/auth";
import { BottomTabs, MobileMenu, SidebarNav } from "./NavLinks";
import { ThemeToggle } from "./ThemeToggle";

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

function UserBlock({ profile }: { profile: Profile }) {
  const name = profile.full_name || profile.role;
  return (
    <div className="flex items-center gap-2">
      <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full bg-primary-soft text-[11px] font-semibold text-primary">
        {initials(name)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] leading-4 font-medium text-fg">{name}</p>
        <p className="text-xs leading-4 capitalize text-muted">{profile.role}</p>
      </div>
      <ThemeToggle />
      <form action={logout}>
        <button
          type="submit"
          title="Log out"
          className="grid size-11 place-items-center rounded-md text-muted transition-colors hover:bg-hover hover:text-fg md:size-8"
        >
          <LogOut className="size-4" aria-hidden="true" />
          <span className="sr-only">Log out</span>
        </button>
      </form>
    </div>
  );
}

export function AppShell({ profile, title, children }: { profile: Profile; title: string; children: ReactNode }) {
  const isSales = profile.role === "salesman";
  return (
    <div className="flex min-h-dvh flex-1">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] focus:rounded-md focus:bg-surface focus:px-3 focus:py-2 focus:shadow-sm">
        Skip to content
      </a>

      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[220px] flex-col border-r border-border bg-sidebar md:flex">
        <div className="flex h-14 items-center gap-2 px-4">
          <span aria-hidden="true" className="grid size-6 place-items-center rounded-md bg-primary text-xs font-semibold text-primary-fg">T</span>
          <span className="text-[15px] font-semibold tracking-tight text-fg">Tetra</span>
        </div>
        <nav aria-label="Primary" className="flex-1 overflow-y-auto px-2 py-2">
          <SidebarNav role={profile.role} />
        </nav>
        <div className="border-t border-border px-3 py-2">
          <UserBlock profile={profile} />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col md:pl-[220px]">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-1 border-b border-border bg-surface/95 px-2 backdrop-blur md:hidden">
          {!isSales && <MobileMenu role={profile.role} footer={<UserBlock profile={profile} />} />}
          <p className={isSales ? "flex-1 truncate px-2 text-[15px] font-semibold" : "flex-1 truncate text-[15px] font-semibold"}>{title}</p>
          {isSales && (
            <details className="relative">
              <summary className="grid size-11 cursor-pointer list-none place-items-center rounded-full [&::-webkit-details-marker]:hidden">
                <span className="grid size-7 place-items-center rounded-full bg-primary-soft text-[11px] font-semibold text-primary">
                  {initials(profile.full_name || profile.role)}
                </span>
                <span className="sr-only">Account menu</span>
              </summary>
              <div className="absolute right-0 mt-1 w-64 rounded-lg border border-border bg-surface p-3 shadow-lg">
                <UserBlock profile={profile} />
              </div>
            </details>
          )}
        </header>

        <main id="main" tabIndex={-1} className={isSales ? "flex-1 pb-24 md:pb-0" : "flex-1"}>
          <div className="mx-auto w-full max-w-[1200px] px-4 py-5 md:px-8 md:py-6">{children}</div>
        </main>
      </div>

      {isSales && <BottomTabs role={profile.role} />}
    </div>
  );
}
