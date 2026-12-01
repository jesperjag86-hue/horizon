import { DEMO_PASSWORD, DEMO_USERS } from "@/lib/demoData";
import { isDemoMode } from "@/lib/demoMode";
import { LoginForm } from "./LoginForm";

// Read DEMO_MODE on every request, not once at build time.
export const dynamic = "force-dynamic";

export default function LoginPage() {
  const demo = isDemoMode();
  return (
    <LoginForm
      demoAccounts={demo ? DEMO_USERS.map(({ email, name }) => ({ email, name })) : []}
      demoPassword={demo ? DEMO_PASSWORD : null}
    />
  );
}
