const API = (method, token, body) => fetch("https://api.telegram.org/bot" + token + "/" + method, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body)
});

async function recordStats(action, telegramUserId) {
  const url = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY;
  const statsSecret = process.env.TELEGRAM_STATS_SECRET;
  if (!url || !anonKey || !statsSecret || !telegramUserId) return null;

  const response = await fetch(url.replace(/\\/$/, "") + "/functions/v1/telegram-stats", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "apikey": anonKey,
      "Authorization": "Bearer " + anonKey,
      "x-stats-secret": statsSecret
    },
    body: JSON.stringify({ action, telegramUserId })
  });

  if (!response.ok) throw new Error("Stats request failed: " + response.status);
  const data = await response.json();
  if (!data.ok) throw new Error("Stats request rejected");
  return data;
}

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
  const text = (message.text || "").trim();
  const telegramUserId = message.from?.id;

  if (message.chat.type === "private" && text === "/id") {
    await API("sendMessage", token, {
      chat_id: chatId,
      text: "Твой Telegram ID: " + String(telegramUserId || "не определён")
    });
    return res.status(200).json({ ok: true });
  }

  if (message.chat.type === "private" && text === "/stats") {
    const adminId = process.env.TELEGRAM_ADMIN_ID;
    if (!adminId) {
      await API("sendMessage", token, {
        chat_id: chatId,
        text: "Админ-доступ ещё не настроен. Отправь /id и пришли мне полученное число."
      });
      return res.status(200).json({ ok: true });
    }
    if (String(telegramUserId) !== String(adminId)) {
      await API("sendMessage", token, { chat_id: chatId, text: "Нет доступа." });
      return res.status(200).json({ ok: true });
    }

    try {
      const stats = await recordStats("stats", telegramUserId);
      await API("sendMessage", token, {
        chat_id: chatId,
        text:
          "FIZZAROLLIO | SIGNAL — СТАТИСТИКА\\n\\n" +
          "Всего запустили: " + stats.total + "\\n" +
          "Сегодня: " + stats.today + "\\n" +
          "За 7 дней: " + stats.last7Days + "\\n" +
          "Получили голосовое: " + stats.voiceSent
      });
    } catch (_) {
      await API("sendMessage", token, {
        chat_id: chatId,
        text: "Не удалось получить статистику. Попробуй ещё раз позже."
      });
    }
    return res.status(200).json({ ok: true });
  }

  // When the owner sends the prepared voice note to the bot, return its file_id.
  if (message.voice?.file_id) {
    await API("sendMessage", token, {
      chat_id: chatId,
      text: "Голосовое получено. ID файла для настройки:\\n" + message.voice.file_id
    });
    return res.status(200).json({ ok: true });
  }

  if (message.chat.type === "private" && (text === "/start" || text.startsWith("/start "))) {
    if (telegramUserId) {
      try { await recordStats("start", telegramUserId); } catch (_) {}
    }

    const welcome = "Привет.\\n\\nДля тебя оставили кое-что личное. Это сообщение не появилось здесь случайно.\\n\\nПрослушай до конца.";
    const first = await API("sendMessage", token, { chat_id: chatId, text: welcome });
    if (!first.ok) return res.status(200).json({ ok: true });

    const voiceFileId = process.env.PROMO_VOICE_FILE_ID;
    if (voiceFileId) {
      const voice = await API("sendVoice", token, { chat_id: chatId, voice: voiceFileId });
      if (voice.ok && telegramUserId) {
        try { await recordStats("voice_sent", telegramUserId); } catch (_) {}
      }
    } else {
      await API("sendMessage", token, {
        chat_id: chatId,
        text: "Голосовое пока подключается. Скоро оно появится здесь."
      });
    }
  }
  return res.status(200).json({ ok: true });
}
