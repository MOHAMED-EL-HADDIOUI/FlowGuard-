import type { FastifyInstance } from 'fastify';
import crypto from 'node:crypto';
import { pool } from '../db.js';
import { config } from '../config.js';

const STRIPE_WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET || '';

/**
 * Verify Stripe webhook signature.
 * @see https://docs.stripe.com/webhooks/signatures
 */
function verifyStripeSignature(payload: string, sigHeader: string): boolean {
  if (!STRIPE_WEBHOOK_SECRET) {
    console.warn('[BILLING] STRIPE_WEBHOOK_SECRET not set — skipping signature verification (dev only)');
    return config.NODE_ENV === 'development';
  }

  const elements = sigHeader.split(',');
  const sigMap: Record<string, string> = {};
  for (const element of elements) {
    const [key, value] = element.trim().split('=');
    sigMap[key] = value;
  }

  const timestamp = sigMap['t'];
  const signature = sigMap['v1'];

  if (!timestamp || !signature) return false;

  // Reject if timestamp is older than 5 minutes
  const timestampMs = parseInt(timestamp, 10) * 1000;
  if (Date.now() - timestampMs > 5 * 60 * 1000) return false;

  const signedPayload = `${timestamp}.${payload}`;
  const expectedSig = crypto
    .createHmac('sha256', STRIPE_WEBHOOK_SECRET)
    .update(signedPayload)
    .digest('hex');

  try {
    const expected = Buffer.from(expectedSig, 'hex');
    const actual = Buffer.from(signature, 'hex');
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

/**
 * Stripe Webhook Handler
 */
export async function stripeRoutes(fastify: FastifyInstance) {
  fastify.post('/webhooks/stripe', async (request, reply) => {
    const sigHeader = request.headers['stripe-signature'] as string;
    const rawBody = JSON.stringify(request.body);

    // Verify Stripe signature
    if (!verifyStripeSignature(rawBody, sigHeader || '')) {
      return reply.status(401).send({ error: { code: 'INVALID_SIGNATURE', message: 'Invalid Stripe webhook signature' } });
    }

    const event = request.body as any;

    if (event.type === 'customer.subscription.updated' || event.type === 'customer.subscription.created') {
      const sub = event.data.object;
      const customerId = sub.customer;
      const status = sub.status;

      // Map Stripe price ID to FlowGuard plan types
      let plan: 'free' | 'pro' | 'enterprise' = 'free';
      if (status === 'active') {
        const priceId = sub.plan?.id || sub.items?.data?.[0]?.plan?.id || '';
        if (priceId.includes('enterprise') || priceId.includes('ent_')) {
          plan = 'enterprise';
        } else {
          plan = 'pro';
        }
      }

      await pool.query(
        `UPDATE organizations
         SET plan = $1, stripe_sub_id = $2
         WHERE stripe_customer_id = $3`,
        [plan, sub.id, customerId],
      );

      fastify.log.info({ customerId, plan }, 'Organization plan updated via Stripe');
    }

    return reply.send({ received: true });
  });
}