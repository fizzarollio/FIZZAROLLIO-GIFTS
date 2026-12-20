const API = (method, token, body) => fetch("https://api.telegram.org/bot" + token + "/" + method, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body)
});

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ ok: false });
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!token || !webhookSecret) return res.status(503).json({ ok: false });
  if (req.headers["x-telegram-bot-api-secret-token"] !== webhookSecret) {
    return res.status(401).json({ ok: false });
  }

  const message = req.body?.message;
  if (!message?.chat?.id) return res.status(200).json({ ok: true });
  const chatId = message.chat.id;

  // When the owner sends the prepared voice note to the bot, return its file_id.
  if (message.voice?.file_id) {
    await API("sendMessage", token, {
      chat_id: chatId,
      text: "Голосовое получено. ID файла для настройки:\n" + message.voice.file_id
    });
    return res.status(200).json({ ok: true });
  }

  const text = (message.text || "").trim();
  if (text === "/start" || text.startsWith("/start ")) {
    const welcome = "Привет.\n\nДля тебя оставили кое-что личное. Это сообщение не появилось здесь случайно.\n\nПрослушай до конца.";
    const first = await API("sendMessage", token, { chat_id: chatId, text: welcome });
    if (!first.ok) return res.status(200).json({ ok: true });

    const voiceFileId = process.env.PROMO_VOICE_FILE_ID;
    if (voiceFileId) {
      await API("sendVoice", token, { chat_id: chatId, voice: voiceFileId });
    } else {
      await API("sendMessage", token, {
        chat_id: chatId,
        text: "Голосовое пока подключается. Скоро оно появится здесь."
      });
    }
  }
  return res.status(200).json({ ok: true });
}
