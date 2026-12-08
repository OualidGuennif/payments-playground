// Spec: knowledge/operations/build-and-test.md
// Where a local `next dev` or `next start` listens: loopback unless asked otherwise. A loopback
// PUBLIC_ORIGIN makes the agentic store fetch loopback client documents and profiles, so a server
// reachable from the network would let a neighbour aim it at the developer's own services (F40).
// PLAYGROUND_DEV_HOST opens it on purpose, for a phone on the same network.
export function hostArgs(
  script: string,
  rest: readonly string[],
  env: Record<string, string | undefined>,
): string[] {
  if (script !== "dev" && script !== "start") return [];
  const named = rest.some(
    (arg) => arg === "-H" || arg === "--hostname" || arg.startsWith("--hostname="),
  );
  return named ? [] : ["--hostname", env.PLAYGROUND_DEV_HOST || "127.0.0.1"];
}
