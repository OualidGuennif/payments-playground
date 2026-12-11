// Spec: knowledge/components/adyen-digital.md
// The header's like count (ADR-037). serveSecurely has run the CSRF check on the POST and made the
// visitor's session; the like is counted under that session, never under anything the body says.
import { cookiesOf } from "@suite/platform/base-api.ts";
import { clientAddress, clientKey, ensureSession } from "@suite/platform/security.ts";
import { Elysia } from "elysia";
import { context, likes } from "../context.ts";
import { LikeRefusal } from "../likes.ts";

const NO_STORE = { "cache-control": "no-store" };

const sessionOf = async (request: Request) =>
  (await ensureSession(request, cookiesOf(request), context.config.signingSecret)).id;

export const likeRoutes = new Elysia()
  .get("/api/digital/likes", async ({ request }) =>
    Response.json(likes().read(await sessionOf(request)), { headers: NO_STORE }),
  )
  .post(
    "/api/digital/likes",
    async ({ request }) => {
      const client = clientKey(clientAddress(request) ?? "local");
      try {
        return Response.json(likes().like(await sessionOf(request), client), {
          headers: NO_STORE,
        });
      } catch (error) {
        if (!(error instanceof LikeRefusal)) throw error;
        return Response.json(
          { error: error.message, ...likes().read(await sessionOf(request)) },
          {
            status: 429,
            headers: { ...NO_STORE, "retry-after": String(error.retryAfterSec) },
          },
        );
      }
    },
    { parse: "none" },
  );
