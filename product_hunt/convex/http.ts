import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { Webhook } from "svix";
import type { WebhookEvent } from "@clerk/backend";
import { internal } from "./_generated/api";

const http = httpRouter();

http.route({
  path: "/clerk-users-webhook",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const event = await verifyClerkWebhook(request);
    if (!event) {
      return new Response("Invalid signature", { status: 400 });
    }

    switch (event.type) {
      case "user.created":
      case "user.updated":
        await ctx.runMutation(internal.users.upsertFromClerk, {
          data: event.data,
        });
        break;
      case "user.deleted": {
        const clerkId = event.data.id;
        if (clerkId) {
          await ctx.runMutation(internal.users.deleteFromClerk, { clerkId });
        }
        break;
      }
      // Subscription lifecycle. All non-cancel events upsert the row with
      // the latest status so gating logic (getActiveSubByClerkId in
      // subscriptions.ts) can enforce access decisions server-side.
      // "subscription.past_due" (renewal failure) is stored as-is; the Pro
      // gate refuses non-"active" rows, so Pro access drops immediately
      // without waiting for a cancellation event.
      case "subscription.created" as WebhookEvent["type"]:
      case "subscription.updated" as WebhookEvent["type"]:
      case "subscription.active" as WebhookEvent["type"]:
      case "subscription.past_due" as WebhookEvent["type"]:
        await ctx.runMutation(internal.subscriptions.upsertFromClerk, {
          data: event.data,
        });
        break;
      // Soft-delete: patches status to "canceled", does not remove the row.
      case "subscription.canceled" as WebhookEvent["type"]:
        await ctx.runMutation(internal.subscriptions.deleteFromClerk, {
          data: event.data,
        });
        break;
      default:
        break;
    }

    return new Response(null, { status: 200 });
  }),
});

async function verifyClerkWebhook(
  req: Request,
): Promise<WebhookEvent | null> {
  const secret = process.env.CLERK_WEBHOOK_SECRET;
  if (!secret) throw new Error("CLERK_WEBHOOK_SECRET is not set");

  const svixId = req.headers.get("svix-id");
  const svixTimestamp = req.headers.get("svix-timestamp");
  const svixSignature = req.headers.get("svix-signature");
  if (!svixId || !svixTimestamp || !svixSignature) return null;

  const payload = await req.text();
  try {
    return new Webhook(secret).verify(payload, {
      "svix-id": svixId,
      "svix-timestamp": svixTimestamp,
      "svix-signature": svixSignature,
    }) as WebhookEvent;
  } catch (err) {
    console.error("Clerk webhook verification failed", err);
    return null;
  }
}

export default http;
