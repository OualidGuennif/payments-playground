import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { ClientWorkbench } from "@/components/workbench/ClientWorkbench.tsx";
import { isFlow } from "@/checkout/flows.ts";
import type { Bootstrap } from "@/checkout/flow-helpers.ts";
import { DigitalLayout } from "@/components/Layout.tsx";
import { bootstrapFor } from "@/server/api";

type Query = Record<string, string | string[] | undefined>;

export default async function FlowPage({
  params,
  searchParams,
}: {
  params: Promise<{ flow: string }>;
  searchParams: Promise<Query>;
}) {
  const { flow } = await params;
  if (!isFlow(flow)) notFound();
  // Answering /api/bootstrap in-process with the page removes the
  // client-side fetch that used to hold the checkout back on every flow
  // page. The CSRF cookie its first POST needs comes from src/proxy.ts.
  const bootstrap = (await bootstrapFor(await headers())) as Bootstrap;
  // Only an integration the address names; without one the workbench opens with the setup this
  // browser last used on the flow (ADR-037), so a redirect return keeps the market and the amount.
  const requested = (await searchParams).integration;
  const integration = requested === "component" || requested === "dropin" ? requested : undefined;
  return (
    <DigitalLayout path={`/${flow}`}>
      <ClientWorkbench flow={flow} initialBootstrap={bootstrap} initialIntegration={integration} />
    </DigitalLayout>
  );
}
