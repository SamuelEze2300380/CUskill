// Shared payment logic: verifies a Paystack payment, then records it in Supabase.
// Runs on the server only, so the secret keys never reach the browser.

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const PAYSTACK_SECRET = process.env.PAYSTACK_SECRET_KEY;

// Works with both key styles:
// - new Supabase secret keys (sb_secret_...) go in the apikey header only
// - old service_role keys (long eyJ... tokens) also go in the Authorization header
const sbHeaders = () => {
  const h = { apikey: SERVICE_KEY, 'Content-Type': 'application/json' };
  if (SERVICE_KEY && SERVICE_KEY.startsWith('eyJ')) h.Authorization = `Bearer ${SERVICE_KEY}`;
  return h;
};

async function paystackVerify(reference) {
  const r = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
    { headers: { Authorization: `Bearer ${PAYSTACK_SECRET}` } }
  );
  const j = await r.json();
  if (!r.ok || !j.status) throw new Error(j.message || 'Paystack verification failed');
  return j.data;
}

async function getRows(path) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: sbHeaders() });
  const rows = await r.json();
  return Array.isArray(rows) ? rows : [];
}

async function confirmPayment({ reference, bookingId, userId }) {
  // 1. Ask Paystack directly whether this payment really happened
  const tx = await paystackVerify(reference);
  if (tx.status !== 'success') return { ok: false, error: 'Payment was not successful.' };

  // 2. Find the booking it belongs to
  const id = bookingId || (tx.metadata && tx.metadata.booking_id);
  if (!id) return { ok: false, error: 'No booking linked to this payment.' };
  if (tx.metadata && tx.metadata.booking_id && tx.metadata.booking_id !== id) {
    return { ok: false, error: 'Payment does not match this booking.' };
  }

  const [booking] = await getRows(
    `bookings?id=eq.${encodeURIComponent(id)}&select=id,student_id,status,total_amount`
  );
  if (!booking) return { ok: false, error: 'Booking not found.' };
  if (userId && booking.student_id !== userId) return { ok: false, error: 'This is not your booking.' };
  if (booking.status !== 'confirmed') {
    return { ok: false, error: 'This booking is not awaiting payment. Please contact support.' };
  }

  // 3. The amount paid must match the booking price exactly
  const expectedKobo = Math.round(Number(booking.total_amount) * 100);
  if (tx.amount !== expectedKobo || tx.currency !== 'NGN') {
    return { ok: false, error: 'Amount paid does not match the booking price.' };
  }

  // 4. Already recorded? Then we're done (safe to call twice)
  const existing = await getRows(`payments?booking_id=eq.${encodeURIComponent(booking.id)}&select=id`);
  if (existing.length) return { ok: true, already: true };

  // 5. Save the payment (the unique reference stops one payment being reused)
  const r = await fetch(`${SUPABASE_URL}/rest/v1/payments`, {
    method: 'POST',
    headers: { ...sbHeaders(), Prefer: 'return=minimal' },
    body: JSON.stringify({
      booking_id: booking.id,
      provider_reference: reference,
      amount: Number(booking.total_amount),
      status: 'paid',
      paid_at: new Date().toISOString(),
    }),
  });
  if (!r.ok) {
    console.error('Insert payment failed', await r.text());
    return { ok: false, error: 'Could not record the payment. This reference may already be used.' };
  }
  return { ok: true };
}

module.exports = { confirmPayment };
