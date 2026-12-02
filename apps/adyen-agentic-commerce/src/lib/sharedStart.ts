// Spec: knowledge/components/adyen-agentic-commerce.md
// One request per key while it is under way. Each express session the store starts is a new
// payment attempt, and only the newest may pay: two wallets drawn at once for one checkout (React
// mounts twice in development, a bag redrawn while its first request is still out) would each
// start one, and whichever request the store heard first would leave its wallet on an attempt that
// can no longer pay. Callers that overlap share one answer instead; a later caller starts anew.
const underWay = new Map<string, Promise<unknown>>();

export function sharedStart<T>(key: string, start: () => Promise<T>): Promise<T> {
  const running = underWay.get(key) as Promise<T> | undefined;
  if (running) return running;
  const made = start().finally(() => {
    if (underWay.get(key) === made) underWay.delete(key);
  });
  underWay.set(key, made);
  return made;
}
