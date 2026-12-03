"use client";

import { Moon, Sun } from "lucide-react";

/** Toggles the `.dark` class on <html>; the inline script in the root layout applies the stored choice before paint. */
export function ThemeToggle() {
  function toggle() {
    const dark = document.documentElement.classList.toggle("dark");
    try {
      localStorage.setItem("theme", dark ? "dark" : "light");
    } catch {
      // Storage can be unavailable (private mode); the toggle still works for this page view.
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      title="Toggle theme"
      className="grid size-11 shrink-0 place-items-center rounded-md text-muted transition-colors hover:bg-hover hover:text-fg md:size-8"
    >
      <Moon className="size-4 dark:hidden" aria-hidden="true" />
      <Sun className="hidden size-4 dark:block" aria-hidden="true" />
      <span className="sr-only">Toggle dark mode</span>
    </button>
  );
}
