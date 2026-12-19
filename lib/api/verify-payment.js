// Called by the website right after a student pays.
const { confirmPayment } = require('../lib/payments');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
  try {
    const token = (req.headers.authorization || '').replace('Bearer ', '');
    if (!token) return res.status(401).json({ ok: false, error: 'Please sign in again.' });

    // Find out who is calling by checking their login token with Supabase
    const u = await fetch(`${process.env.SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${token}` },
    });
    if (!u.ok) return res.status(401).json({ ok: false, error: 'Please sign in again.' });
    const user = await u.json();

    const { reference, bookingId } = req.body || {};
    if (!reference || !bookingId) return res.status(400).json({ ok: false, error: 'Missing details.' });

    const result = await confirmPayment({ reference, bookingId, userId: user.id });
    return res.status(result.ok ? 200 : 400).json(result);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ ok: false, error: 'Server error. Please try again.' });
  }
};
