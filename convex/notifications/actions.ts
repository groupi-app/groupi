'use node';

import { deliveryCaptureConfig } from '../deliveryCapture/config';
import { captureDelivery } from '../deliveryCapture/adapter';
import { makeFunctionReference } from 'convex/server';
import type { Id } from '../_generated/dataModel';
import { internalAction } from '../_generated/server';
import { v } from 'convex/values';
import { Resend } from 'resend';

// Initialize Resend client for email sending
const resendApiKey = process.env.RESEND_API_KEY;
const resendClient = resendApiKey ? new Resend(resendApiKey) : null;
const canDeliverEventNotification = makeFunctionReference<
  'query',
  { notificationId: Id<'notifications'>; contextFreeRemovalNotice?: boolean },
  boolean
>('notifications/queries:canDeliverEventNotification');

/**
 * Send external notifications (email and webhooks)
 * This action is scheduled by mutations to handle HTTP requests
 */
export const sendExternalNotifications = internalAction({
  args: {
    notificationId: v.optional(v.id('notifications')),
    contextFreeRemovalNotice: v.optional(v.boolean()),
    emails: v.array(
      v.object({
        to: v.string(),
        subject: v.string(),
        html: v.string(),
      })
    ),
    webhooks: v.array(
      v.object({
        url: v.string(),
        payload: v.string(), // JSON stringified payload
        headers: v.optional(v.record(v.string(), v.string())),
      })
    ),
  },
  handler: async (
    ctx,
    { emails, webhooks, notificationId, contextFreeRemovalNotice }
  ) => {
    const canDeliver = () =>
      notificationId
        ? ctx.runQuery(canDeliverEventNotification, {
            notificationId,
            contextFreeRemovalNotice,
          })
        : Promise.resolve(true);
    const results = {
      emailsSent: 0,
      emailsFailed: 0,
      webhooksSent: 0,
      webhooksFailed: 0,
    };

    // Send emails
    if ((deliveryCaptureConfig() || resendClient) && emails.length > 0) {
      const fromEmail =
        process.env.RESEND_FROM_EMAIL || 'Groupi <notifications@groupi.gg>';

      for (const email of emails) {
        if (!(await canDeliver())) return results;
        const captured = await captureDelivery(ctx, {
          channel: 'email',
          recipient: email.to,
          message: JSON.stringify(email),
        });
        if (captured !== null) {
          if (captured) results.emailsSent++;
          else results.emailsFailed++;
          continue;
        }
        try {
          if (!resendClient) throw new Error('Sender unavailable');
          const result = await resendClient.emails.send({
            from: fromEmail,
            to: email.to,
            subject: email.subject,
            html: email.html,
          });

          if (result.error) {
            console.error(
              `Resend API error for ${email.to}:`,
              result.error.message,
              result.error
            );
            results.emailsFailed++;
          } else {
            console.log(
              `Notification email sent to ${email.to}, id: ${result.data?.id}`
            );
            results.emailsSent++;
          }
        } catch (error) {
          console.error(
            `Failed to send notification email to ${email.to}:`,
            error
          );
          results.emailsFailed++;
        }
      }
    }

    // Send webhooks
    for (const webhook of webhooks) {
      if (!(await canDeliver())) return results;
      try {
        const captured = await captureDelivery(ctx, {
          channel: 'webhook',
          recipient: webhook.url,
          message: webhook.payload,
        });
        if (captured !== null) {
          if (captured) results.webhooksSent++;
          else results.webhooksFailed++;
          continue;
        }
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          ...webhook.headers,
        };

        const response = await fetch(webhook.url, {
          method: 'POST',
          headers,
          body: webhook.payload,
        });

        if (response.ok) {
          console.log(`Webhook notification sent to ${webhook.url}`);
          results.webhooksSent++;
        } else {
          console.error(
            `Webhook notification failed for ${webhook.url}: ${response.status} ${response.statusText}`
          );
          results.webhooksFailed++;
        }
      } catch (error) {
        console.error(
          `Failed to send webhook notification to ${webhook.url}:`,
          error
        );
        results.webhooksFailed++;
      }
    }

    return results;
  },
});

/** Collect current Group post context immediately before external delivery. */
export const sendDiscussionNotification = internalAction({
  args: { notificationId: v.id('notifications') },
  returns: v.null(),
  handler: async (ctx, args) => {
    const data = await ctx.runMutation(
      makeFunctionReference<
        'mutation',
        { notificationId: Id<'notifications'> },
        {
          emails: { to: string; subject: string; html: string }[];
          webhooks: {
            url: string;
            payload: string;
            headers?: Record<string, string>;
          }[];
        }
      >('notifications/discussionDispatch:collect'),
      args
    );
    if (data.emails.length || data.webhooks.length)
      await ctx.runAction(
        makeFunctionReference<
          'action',
          typeof data,
          {
            emailsSent: number;
            emailsFailed: number;
            webhooksSent: number;
            webhooksFailed: number;
          }
        >('notifications/actions:sendExternalNotifications'),
        data
      );
    return null;
  },
});
