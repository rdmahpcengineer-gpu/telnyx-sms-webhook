const crypto = require('crypto');

// Raw body is required for Ed25519 signature verification, so disable
// Vercel's automatic JSON body parsing for this route.
module.exports.config = {
  api: {
    bodyParser: false,
  },
};

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

// Telnyx publishes a base64-encoded raw Ed25519 public key. Node's crypto
// needs it wrapped in a DER/SPKI envelope before it can verify with it.
function telnyxPublicKeyObject(base64Key) {
  const rawKey = Buffer.from(base64Key, 'base64');
  const spkiPrefix = Buffer.from('302a300506032b6570032100', 'hex');
  return crypto.createPublicKey({
    key: Buffer.concat([spkiPrefix, rawKey]),
    format: 'der',
    type: 'spki',
  });
}

function verifySignature(req, rawBody) {
  const publicKey = process.env.TELNYX_PUBLIC_KEY;
  if (!publicKey) {
    // No key configured — accept the webhook unverified.
    return { ok: true, verified: false };
  }

  const signature = req.headers['telnyx-signature-ed25519'];
  const timestamp = req.headers['telnyx-timestamp'];
  if (!signature || !timestamp) {
    return { ok: false, reason: 'missing signature headers' };
  }

  // Reject events older than 5 minutes to prevent replay.
  const age = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!Number.isFinite(age) || age > 300) {
    return { ok: false, reason: 'timestamp too old' };
  }

  const signedPayload = Buffer.concat([
    Buffer.from(`${timestamp}|`, 'utf8'),
    rawBody,
  ]);

  try {
    const valid = crypto.verify(
      null,
      signedPayload,
      telnyxPublicKeyObject(publicKey),
      Buffer.from(signature, 'base64')
    );
    return valid ? { ok: true, verified: true } : { ok: false, reason: 'invalid signature' };
  } catch (err) {
    return { ok: false, reason: `verification error: ${err.message}` };
  }
}

module.exports = async (req, res) => {
  if (req.method === 'GET') {
    res.status(200).json({
      status: 'ok',
      service: 'telnyx-sms-webhook',
      usage: 'Set this URL as the webhook URL on your Telnyx messaging profile (POST).',
      signatureVerification: process.env.TELNYX_PUBLIC_KEY ? 'enabled' : 'disabled',
    });
    return;
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    res.status(405).json({ error: 'method not allowed' });
    return;
  }

  const rawBody = await readRawBody(req);

  const sig = verifySignature(req, rawBody);
  if (!sig.ok) {
    console.warn(`Rejected webhook: ${sig.reason}`);
    res.status(401).json({ error: sig.reason });
    return;
  }

  let event;
  try {
    event = JSON.parse(rawBody.toString('utf8'));
  } catch {
    res.status(400).json({ error: 'invalid JSON' });
    return;
  }

  const data = event.data || {};
  const payload = data.payload || {};

  if (data.event_type === 'message.received') {
    console.log(
      JSON.stringify({
        kind: 'inbound_sms',
        verified: sig.verified,
        messageId: payload.id,
        from: payload.from && payload.from.phone_number,
        to: Array.isArray(payload.to)
          ? payload.to.map((t) => t.phone_number)
          : undefined,
        text: payload.text,
        receivedAt: payload.received_at,
      })
    );
  } else {
    // Delivery receipts (message.sent, message.finalized, etc.) and other events.
    console.log(
      JSON.stringify({
        kind: 'telnyx_event',
        eventType: data.event_type,
        id: data.id,
      })
    );
  }

  // Always ack quickly so Telnyx doesn't retry.
  res.status(200).json({ received: true });
};
