import { createHmac, timingSafeEqual } from "node:crypto";

function verifyTelegramInitData(initData, botToken) {
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return null;
  params.delete("hash");
  const authDate = Number(params.get("auth_date"));
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(authDate) || authDate > now + 30 || now - authDate > 86400) return null;
  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => key + "=" + value)
    .join("\n");
  const secretKey = createHmac("sha256", "WebAppData").update(botToken).digest();
  const calculated = createHmac("sha256", secretKey).update(dataCheckString).digest();
  let supplied;
  try { supplied = Buffer.from(hash, "hex"); } catch { return null; }
  if (supplied.length !== calculated.length || !timingSafeEqual(supplied, calculated)) return null;
  try { return JSON.parse(params.get("user") || "null"); } catch { return null; }
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const voiceFileId = process.env.PROMO_VOICE_FILE_ID;
  if (!token || !voiceFileId) {
    return res.status(503).json({ error: "Голосовое пока не подключено. Не настроен файл сообщения." });
  }
  const user = verifyTelegramInitData(req.body?.initData || "", token);
  if (!user?.id) return res.status(401).json({ error: "Не удалось подтвердить Telegram-сессию." });
  try {
    const telegramResponse = await fetch("https://api.telegram.org/bot" + token + "/sendVoice", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: user.id, voice: voiceFileId })
    });
    const result = await telegramResponse.json();
    if (!telegramResponse.ok || !result.ok) {
      return res.status(502).json({ error: "Telegram не смог отправить голосовое сообщение." });
    }
    return res.status(200).json({ ok: true });
  } catch {
    return res.status(502).json({ error: "Не удалось связаться с Telegram." });
  }
}
