import { isRegistrationAllowed } from "@/lib/env";
import { LoginForm } from "./LoginForm";

export const dynamic = "force-dynamic";

export default function LoginPage() {
  return <LoginForm allowRegistration={isRegistrationAllowed()} />;
}
