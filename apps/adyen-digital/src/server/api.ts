// Spec: knowledge/components/adyen-digital.md
// The digital playground's API: the platform's shared routes (health, bootstrap,
// profiles, inspector), then one plugin per flow. Each route file mirrors the
// Checkout API endpoints its flow calls; the helpers they share sit beside this file.
import { createPlatformApi, serveSecurely } from "@suite/platform/base-api.ts";
import {
  FEEDBACK_PATH,
  FEEDBACK_UPLOAD,
  feedbackConsoleRoutes,
  feedbackRoutes,
} from "@suite/platform/feedback-api.ts";
import { context, feedback, likes } from "./context.ts";
import { likeRoutes } from "./routes/likes.ts";
import { backOfficeRoutes } from "./routes/back-office.ts";
import { sessionsRoutes } from "./routes/sessions.ts";
import { advancedRoutes } from "./routes/advanced.ts";
import { partialPaymentRoutes } from "./routes/partial-payments.ts";
import { payByLinkRoutes } from "./routes/pay-by-link.ts";
import { mitRoutes } from "./routes/mit.ts";
import { shopperRoutes } from "./routes/shopper.ts";
import { apiOnlyRoutes } from "./routes/api-only.ts";
import { webhookRoutes } from "./routes/webhooks.ts";
import { settleAwaitingWebhooks } from "./webhook-items.ts";

// The console's figures beyond the shared counts: the likes and the feedback still to read.
const app = createPlatformApi(context, () => ({
  likes: likes().total(),
  newFeedback: feedback().countNew(),
}))
  .use(backOfficeRoutes)
  .use(sessionsRoutes)
  .use(advancedRoutes)
  .use(partialPaymentRoutes)
  .use(payByLinkRoutes)
  .use(mitRoutes)
  .use(shopperRoutes)
  .use(apiOnlyRoutes)
  .use(webhookRoutes)
  .use(likeRoutes)
  .use(feedbackRoutes(feedback))
  .use(feedbackConsoleRoutes(context, feedback));

export type App = typeof app;

// A stored profile's webhooks wait for its browser (ADR-024): a digital API request from a
// browser holding the profile's key settles them first, so it reads the state they make.
export const handle = serveSecurely(
  {
    async handle(request: Request) {
      if (new URL(request.url).pathname.startsWith("/api/digital/")) {
        await settleAwaitingWebhooks(request);
      }
      return await app.handle(request);
    },
  },
  context,
  { [FEEDBACK_PATH]: FEEDBACK_UPLOAD },
);

/**
 * /api/bootstrap answered in-process for a page render, with the page
 * request's headers so the preferred-profile cookie applies. Cookies it would
 * issue are dropped: src/proxy.ts sets them on the page response.
 */
export async function bootstrapFor(incoming: Headers): Promise<unknown> {
  const response = await app.handle(
    new Request("http://internal/api/bootstrap", { headers: new Headers(incoming) }),
  );
  return await response.json();
}
