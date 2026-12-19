// Backup: Paystack calls this itself after a payment, in case the student
// closed the page before the website could confirm it.
// We never trust the message itself. We re-check the payment with Paystack.
const { confirmPayment } = require('../lib/payments');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).end();
  try {
    const event = req.body || {};
    if (event.event === 'charge.success' && event.data && event.data.reference) {
      await confirmPayment({ reference: event.data.reference });
    }
  } catch (e) {
    console.error(e);
  }
  return res.status(200).json({ received: true });
};
