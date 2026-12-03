// Spec: knowledge/components/adyen-agentic-commerce.md
import { redirect } from "next/navigation";
import { ConnectShell } from "@/components/ConnectShell";
import { SignInForm } from "@/components/SignInForm";
import { connectStep } from "@/lib/connect";
import { resumeAfterSignIn } from "@/lib/resume";
import { currentCustomer, safeNext } from "@/lib/session";

export const metadata = { title: "Create an account" };
export const dynamic = "force-dynamic";

export default async function SignUp({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const next = resumeAfterSignIn(safeNext((await searchParams).next));
  if (await currentCustomer()) redirect(next);
  const connect = connectStep(next);
  if (!connect) return <SignInForm mode="sign-up" next={next} />;
  return (
    <ConnectShell>
      <SignInForm mode="sign-up" next={next} agent={connect.agent ?? "your agent"} />
    </ConnectShell>
  );
}
