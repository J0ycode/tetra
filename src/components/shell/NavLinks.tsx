"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  Boxes,
  ClipboardList,
  FileMinus,
  Home,
  LayoutDashboard,
  Menu,
  Package,
  PackageCheck,
  PlusCircle,
  Settings,
  SlidersHorizontal,
  Store,
  Users,
  Truck,
  Undo2,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import type { Role } from "@/lib/auth";
import { cn } from "@/components/ui/cn";

type NavItem = { href: string; label: string; icon: LucideIcon };

export const links: Record<Role, NavItem[]> = {
  admin: [
    { href: "/admin", label: "Dashboard", icon: LayoutDashboard },
    { href: "/admin/orders", label: "Orders", icon: ClipboardList },
    { href: "/products", label: "Products", icon: Package },
    { href: "/customers", label: "Customers", icon: Store },
    { href: "/admin/payments", label: "Payments", icon: Wallet },
    { href: "/admin/credit-notes", label: "Credit notes", icon: FileMinus },
    { href: "/admin/staff", label: "Staff", icon: Users },
    { href: "/admin/settings", label: "Settings", icon: Settings },
  ],
  inventory: [
    { href: "/inventory", label: "Stock", icon: Boxes },
    { href: "/inventory/packing", label: "Packing", icon: PackageCheck },
    { href: "/inventory/inward", label: "Inward", icon: Truck },
    { href: "/inventory/adjust", label: "Adjust", icon: SlidersHorizontal },
    { href: "/inventory/returns", label: "Returns", icon: Undo2 },
    { href: "/products", label: "Products", icon: Package },
  ],
  salesman: [
    { href: "/sales", label: "Home", icon: Home },
    { href: "/sales/order/new", label: "New order", icon: PlusCircle },
    { href: "/sales/orders", label: "Orders", icon: ClipboardList },
    { href: "/sales/collections", label: "Collections", icon: Wallet },
    { href: "/customers", label: "Customers", icon: Store },
    { href: "/sales/products", label: "Products", icon: Package },
  ],
};

/** Longest matching href wins so /sales/orders does not also light up /sales. */
function activeHref(items: NavItem[], pathname: string): string | undefined {
  return items
    .filter((i) => pathname === i.href || pathname.startsWith(i.href + "/"))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
}

export function SidebarNav({ role }: { role: Role }) {
  const pathname = usePathname();
  const items = links[role];
  const active = activeHref(items, pathname);
  return (
    <ul className="space-y-0.5">
      {items.map(({ href, label, icon: Icon }) => {
        const on = href === active;
        return (
          <li key={href}>
            <Link
              href={href}
              aria-current={on ? "page" : undefined}
              title={label}
              className={cn(
                "flex h-8 items-center gap-2.5 rounded-md border px-2.5 text-sm font-medium transition-colors",
                on ? "border-border bg-surface text-primary shadow-[0_1px_2px_rgba(0,0,0,.06)]" : "border-transparent text-fg-2 hover:bg-hover hover:text-fg",
              )}
            >
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{label}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function BottomTabs({ role }: { role: Role }) {
  const pathname = usePathname();
  const items = links[role];
  const active = activeHref(items, pathname);
  return (
    <nav aria-label="Primary" className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface md:hidden">
      <ul className="grid auto-cols-fr grid-flow-col">
        {items.map(({ href, label, icon: Icon }) => {
          const on = href === active;
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={on ? "page" : undefined}
                className={cn("flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors", on ? "text-primary" : "text-muted")}
              >
                <Icon className="size-5" aria-hidden="true" />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function MobileMenu({ role, footer }: { role: Role; footer: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open menu"
        aria-expanded={open}
        className="grid size-11 place-items-center rounded-md text-fg hover:bg-surface-muted"
      >
        <Menu className="size-5" aria-hidden="true" />
      </button>
      {open && (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-slate-950/30" onClick={() => setOpen(false)} aria-hidden="true" />
          <div className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col border-r border-border bg-surface shadow-lg">
            <div className="flex h-14 items-center justify-between border-b border-border px-4">
              <span className="text-[15px] font-semibold tracking-tight">Tetra</span>
              <button
                ref={closeRef}
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close menu"
                className="grid size-11 place-items-center rounded-md hover:bg-surface-muted"
              >
                <X className="size-5" aria-hidden="true" />
              </button>
            </div>
            <nav aria-label="Primary" className="flex-1 overflow-y-auto p-3" onClick={(e) => (e.target as HTMLElement).closest("a") && setOpen(false)}>
              <MobileList role={role} />
            </nav>
            <div className="pb-safe border-t border-border p-3">{footer}</div>
          </div>
        </div>
      )}
    </>
  );
}

function MobileList({ role }: { role: Role }) {
  const pathname = usePathname();
  const items = links[role];
  const active = activeHref(items, pathname);
  return (
    <ul className="space-y-0.5">
      {items.map(({ href, label, icon: Icon }) => (
        <li key={href}>
          <Link
            href={href}
            aria-current={href === active ? "page" : undefined}
            className={cn(
              "flex min-h-11 items-center gap-2.5 rounded-md px-2.5 text-sm font-medium",
              href === active ? "bg-primary-soft text-primary" : "text-fg hover:bg-hover",
            )}
          >
            <Icon className="size-4" aria-hidden="true" />
            {label}
          </Link>
        </li>
      ))}
    </ul>
  );
}
