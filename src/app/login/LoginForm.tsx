"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Fields";
import { api } from "@/lib/api";

export function LoginForm({ allowRegistration }: { allowRegistration: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [error, setError] = useState("");

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    const f = new FormData(e.currentTarget);
    const email = String(f.get("email") ?? "");
    const password = String(f.get("password") ?? "");
    try {
      if (mode === "register") await api.register(String(f.get("name") ?? ""), email, password);
      else await api.login(email, password);
      router.replace("/overview");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="card w-full max-w-md">
        <h1 className="mb-1">IndexPilot</h1>
        <p className="muted mb-5">
          {mode === "login" ? "Sign in to monitor and manage your indexing." : "Create your IndexPilot account."}
        </p>

        {error && (
          <div className="note" role="alert" style={{ background: "var(--red-s)" }}>
            <div>{error}</div>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          {mode === "register" && <Field label="Name" name="name" type="text" required minLength={2} autoComplete="name" />}
          <Field label="Email" name="email" type="email" required autoComplete="email" />
          <Field
            label={mode === "register" ? "Password (min. 10 characters)" : "Password"}
            name="password"
            type="password"
            required
            minLength={mode === "register" ? 10 : 1}
            autoComplete={mode === "register" ? "new-password" : "current-password"}
          />
          <Button type="submit" variant="primary" className="w-full justify-center">
            {mode === "login" ? "Sign in" : "Create account"}
          </Button>
        </form>

        {allowRegistration && (
          <div className="mt-5 text-center small muted">
            {mode === "login" ? "No account yet? " : "Already registered? "}
            <button
              type="button"
              className="link"
              onClick={() => {
                setError("");
                setMode(mode === "login" ? "register" : "login");
              }}
            >
              {mode === "login" ? "Register" : "Sign in"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
