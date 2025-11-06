import Link from "next/link";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { AuthButton } from "@/components/auth-button";
import { hasEnvVars } from "@/lib/utils";
import { ListChecks, Home } from "lucide-react";

export default function NavBar() {
  return (
    <nav className="w-full flex justify-center border-b border-b-foreground/10 h-16">
      <div className="w-full max-w-5xl flex justify-between items-center p-3 px-5 text-sm">
        <div className="flex gap-6 items-center font-semibold">
          <Link href="/" className="flex items-center gap-2">
            <ListChecks className="h-4 w-4" />
            Calm Todos
          </Link>
          <div className="hidden md:flex items-center gap-4 text-foreground/70">
            <Link href="/" className="hover:text-foreground flex items-center gap-1">
              <Home className="h-4 w-4" /> Home
            </Link>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <ThemeSwitcher />
          {/* If Supabase env vars are missing, avoid creating the client */}
          {hasEnvVars ? (
            // Server Component - safe to use in Nav
            // @ts-expect-error Async Server Component
            <AuthButton />
          ) : (
            <div className="flex gap-2">
              <Link href="/auth/login" className="text-sm underline underline-offset-4">Sign in</Link>
              <Link href="/auth/sign-up" className="text-sm underline underline-offset-4">Sign up</Link>
            </div>
          )}
        </div>
      </div>
    </nav>
  );
}


