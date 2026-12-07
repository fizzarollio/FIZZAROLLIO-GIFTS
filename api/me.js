import { createHmac, timingSafeEqual } from "node:crypto";

function verifyTelegramInitData(initData, botToken) {
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return null;
  params.delete("hash");
  const authDate = Number(params.get("auth_date"));
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(authDate) || authDate > now + 30 || now - authDate > 86400) return null;
  const dataCheckString = [...params.entries()].sort(([a],[b]) => a.localeCompare(b)).map(([k,v]) => k + "=" + v).join("\n");
  const secretKey = createHmac("sha256", "WebAppData").update(botToken).digest();
  const calculated = createHmac("sha256", secretKey).update(dataCheckString).digest();
  let supplied;
  try { supplied = Buffer.from(hash, "hex"); } catch { return null; }
  if (supplied.length !== calculated.length || !timingSafeEqual(supplied, calculated)) return null;
  try { return JSON.parse(params.get("user") || "null"); } catch { return null; }
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!botToken || !supabaseUrl || !serviceKey) return res.status(503).json({ error: "Telegram login is not configured yet" });
  const user = verifyTelegramInitData(req.body?.initData || "", botToken);
  if (!user || !user.id) return res.status(401).json({ error: "Invalid Telegram session" });
  const payload = {
    telegram_id: user.id,
    username: user.username || null,
    first_name: user.first_name || null,
    last_name: user.last_name || null,
    photo_url: user.photo_url || null,
    updated_at: new Date().toISOString()
  };
  try {
    const response = await fetch(supabaseUrl + "/rest/v1/collectors?on_conflict=telegram_id", {
      method: "POST",
      headers: {
        apikey: serviceKey,
        Authorization: "Bearer " + serviceKey,
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=representation"
      },
      body: JSON.stringify(payload)
    });
    if (!response.ok) return res.status(502).json({ error: "Could not load collector profile" });
    const rows = await response.json();
    return res.status(200).json({ collector: rows[0] || null });
  } catch {
    return res.status(500).json({ error: "Internal server error" });
  }
}
