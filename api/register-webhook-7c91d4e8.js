export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ ok: false });
  if (req.query?.key !== "7c91d4e8") return res.status(404).json({ ok: false });

  const token = process.env.TELEGRAM_BOT_TOKEN;
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!token || !secret) return res.status(503).json({ ok: false, error: "Missing Telegram environment variables" });

  const api = async (method, body) => {
    const response = await fetch("https://api.telegram.org/bot" + token + "/" + method, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {})
    });
    return response.json();
  };

  const info = await api("getWebhookInfo");
  if (!info.ok) return res.status(502).json({ ok: false, error: "Telegram API error" });
  const expected = "https://fizzarollio-gifts.vercel.app/api/telegram-webhook";
  if (info.result?.url && info.result.url !== expected) {
    return res.status(409).json({ ok: false, error: "This bot already has a different webhook configured. Not changed." });
  }
  const result = await api("setWebhook", {
    url: expected,
    secret_token: secret,
    allowed_updates: ["message"],
    drop_pending_updates: false
  });
  return res.status(result.ok ? 200 : 502).json({ ok: result.ok, description: result.description || "Webhook registration attempted" });
}
