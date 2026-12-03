"use client";

import { useActionState, useEffect } from "react";
import { Button } from "@/components/ui/Button";
import { Field, FormError, Input } from "@/components/ui/Field";
import { login } from "./actions";

export default function LoginPage() {
  const [error, action, pending] = useActionState(login, null);
  // Shared devices: drop the previous user's offline catalog/customer snapshot (queued orders are kept).
  useEffect(() => {
    // Logout redirects client-side, so the service worker never sees a /login navigation: clear cached pages here too.
    if ("caches" in window) {
      void caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("tetra-pages")).map((k) => caches.delete(k))));
    }
    if (!("indexedDB" in window)) return;
    const req = indexedDB.open("tetra-offline");
    // Never create the DB here: an empty v1 DB would skip the offline module's store setup.
    req.onupgradeneeded = () => req.transaction?.abort();
    req.onerror = (e) => e.preventDefault();
    req.onsuccess = () => {
      const db = req.result;
      if (db.objectStoreNames.contains("kv")) db.transaction("kv", "readwrite").objectStore("kv").clear();
      db.close();
    };
  }, []);
  return (
    <main className="flex flex-1 flex-col items-center justify-center bg-sidebar px-4 py-10">
      <div className="w-full max-w-[400px]">
        <div className="mb-6 flex items-center justify-center gap-2">
          <span aria-hidden="true" className="grid size-7 place-items-center rounded-md bg-primary text-sm font-semibold text-primary-fg">T</span>
          <p className="text-[17px] font-semibold tracking-tight text-fg">Tetra</p>
        </div>
        <form action={action} className="space-y-4 rounded-lg border border-border bg-surface p-8 shadow-[0_1px_3px_rgba(0,0,0,.06)]">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Sign in to your account</h1>
            <p className="mt-1 text-sm text-fg-2">Distribution operations</p>
          </div>
          <Field label="ID">
            <Input name="id" type="text" required autoComplete="username" autoCapitalize="none" spellCheck={false} />
          </Field>
          <Field label="Password">
            <Input name="password" type="password" required autoComplete="current-password" />
          </Field>
          <FormError>{error}</FormError>
          <Button type="submit" loading={pending} className="w-full">
            {pending ? "Signing in…" : "Sign in"}
          </Button>
        </form>
      </div>
    </main>
  );
}
