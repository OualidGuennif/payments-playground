// Spec: knowledge/components/adyen-digital.md
// The digital playground's platform context and the Adyen client for a request's profile.
import { dirname, join } from "node:path";
import { createPlatformContext, selectedSecrets } from "@suite/platform/base-api.ts";
import { AdyenTestClient } from "@suite/platform/adyen.ts";
import { FeedbackStore } from "@suite/platform/feedback.ts";
import { resolveEncryptionKey } from "@suite/platform/profiles.ts";
import { LikeStore } from "./likes.ts";

export const context = createPlatformContext("digital");

let feedbackStore: FeedbackStore | undefined;

/** The feedback store (ADR-037), opened on first use; its files sit beside the database, never
 *  under public/. */
export function feedback(): FeedbackStore {
  feedbackStore ??= new FeedbackStore({
    database: context.repository.database,
    blobDir: join(dirname(context.config.databasePath), "feedback-blobs"),
    masterKey: () => resolveEncryptionKey(context.config.databasePath),
  });
  return feedbackStore;
}

export async function profileClient(request: Request) {
  const selected = await selectedSecrets(context, request);
  if (!selected.secrets.merchantAccount) {
    throw new Error("The selected TEST profile has no merchant account.");
  }
  return { ...selected, client: new AdyenTestClient(selected.secrets) };
}

let likeStore: LikeStore | undefined;

/** The header's like count (ADR-037), opened on first use. */
export function likes(): LikeStore {
  likeStore ??= new LikeStore({
    database: context.repository.database,
    signingSecret: context.config.signingSecret,
  });
  return likeStore;
}
