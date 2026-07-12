# Telnyx SMS Webhook

A minimal webhook receiver for inbound Telnyx SMS messages, deployable to Vercel as a serverless function.

## Endpoint

```
POST /api/telnyx-webhook
```

- `GET` returns a small health-check JSON so you can confirm the endpoint is live.
- `POST` accepts Telnyx webhook events. `message.received` events (inbound SMS) are logged with sender, recipient, and text; all other event types (delivery receipts, etc.) are logged by type. The endpoint always responds `200` quickly so Telnyx does not retry.

## Configure Telnyx

1. In the [Telnyx portal](https://portal.telnyx.com), go to **Messaging → Messaging Profiles** and open the profile attached to your phone number.
2. Under **Inbound Settings / Webhooks**, set the **Webhook URL** to your deployed endpoint, e.g.:
   ```
   https://<your-deployment>.vercel.app/api/telnyx-webhook
   ```
3. Save. Send a text to your Telnyx number and watch the logs (`vercel logs` or the Vercel dashboard → Runtime Logs).

## Signature verification (recommended)

Telnyx signs webhooks with Ed25519. To enable verification, copy your public key from the Telnyx portal (**Account Settings → Keys & Credentials → Public Key**) and set it as an environment variable on the deployment:

```
TELNYX_PUBLIC_KEY=<base64 public key>
```

When set, requests with missing/invalid signatures or timestamps older than 5 minutes are rejected with `401`. When unset, all requests are accepted (fine for testing, not for production).

## Deploy

```
vercel deploy --prod
```

No dependencies to install — the function uses only Node's built-in `crypto`.
