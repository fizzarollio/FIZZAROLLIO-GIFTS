const API = (method, token, body) => fetch("https://api.telegram.org/bot" + token + "/" + method, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body)
});

async function signalApi(payload) {
  const url = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY;
  const statsSecret = process.env.TELEGRAM_STATS_SECRET;
  if (!url || !anonKey || !statsSecret) throw new Error("Signal storage is not configured");
  const response = await fetch(url.replace(/\/$/, "") + "/functions/v1/telegram-stats", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "apikey": anonKey,
      "Authorization": "Bearer " + anonKey,
      "x-stats-secret": statsSecret
    },
    body: JSON.stringify(payload)
  });
  if (!response.ok) throw new Error("Signal API failed: " + response.status);
  const data = await response.json();
  if (!data.ok) throw new Error(data.error || "Signal API rejected request");
  return data;
}

async function scheduleApplicationPrompt(token, chatId, telegramUserId) {
  return signalApi({ action: "schedule_prompt", botToken: token, chatId, telegramUserId });
}

async function sendText(token, chatId, text, reply_markup) {
  return API("sendMessage", token, { chat_id: chatId, text, ...(reply_markup ? { reply_markup } : {}) });
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ ok: false });
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!token || !webhookSecret) return res.status(503).json({ ok: false });
  if (req.headers["x-telegram-bot-api-secret-token"] !== webhookSecret) return res.status(401).json({ ok: false });

  const update = req.body || {};
  const adminId = process.env.TELEGRAM_ADMIN_ID;

  // Ensure Telegram forwards channel posts so SIGNAL can detect its private channel ID.
  if (adminId && String(update.message?.from?.id || "") === String(adminId)) {
    try {
      await API("setWebhook", token, {
        url: "https://fizzarollio-gifts.vercel.app/api/telegram-webhook",
        secret_token: webhookSecret,
        allowed_updates: ["message", "callback_query", "channel_post", "chat_join_request"],
        drop_pending_updates: false
      });
    } catch (_) {}
  }

  // Capture the channel ID from a post after the bot is added as an administrator.
  if (update.channel_post?.chat?.id && update.channel_post.chat.type === "channel") {
    try { await signalApi({ action: "channel_detect", channelId: String(update.channel_post.chat.id) }); } catch (_) {}
    return res.status(200).json({ ok: true });
  }

  // Validate every join request against the Telegram account that was approved.
  if (update.chat_join_request) {
    const request = update.chat_join_request;
    const requesterId = request.from?.id;
    const channelId = request.chat?.id;
    const inviteLink = request.invite_link?.invite_link;
    try {
      const access = await signalApi({ action: "authorize_join", telegramUserId: requesterId, inviteLink });
      if (access.allowed) {
        const approved = await API("approveChatJoinRequest", token, { chat_id: channelId, user_id: requesterId });
        const approvedData = await approved.json();
        if (approved.ok && approvedData.ok) {
          await API("revokeChatInviteLink", token, { chat_id: channelId, invite_link: inviteLink });
          await signalApi({ action: "consume_invite", id: access.applicationId });
          await sendText(token, requesterId, "ДОПУСК ПОДТВЕРЖДЁН. Ты вошёл в SIGNAL.");
        }
      } else {
        await API("declineChatJoinRequest", token, { chat_id: channelId, user_id: requesterId });
      }
    } catch (_) {
      // Keep the request pending if verification or Telegram API temporarily fails.
    }
    return res.status(200).json({ ok: true });
  }

  if (update.callback_query) {
    const q = update.callback_query;
    const userId = q.from?.id;
    const chatId = q.message?.chat?.id;
    const data = String(q.data || "");
    await API("answerCallbackQuery", token, { callback_query_id: q.id });

    if (data === "sig_apply" && chatId && q.message?.chat?.type === "private") {
      try {
        const draft = await signalApi({
          action: "draft",
          telegramUserId: userId,
          username: q.from?.username,
          firstName: q.from?.first_name
        });
        if (draft.existing && draft.status === "pending") {
          await sendText(token, chatId, "Твоя заявка уже находится на рассмотрении. Повторно отправлять её не нужно.");
        } else {
          await sendText(token, chatId,
            "ЗАЯВКА НА ДОСТУП\n\nОтветь одним сообщением: почему именно ты хочешь попасть в закрытое пространство SIGNAL?\n\nНе отправляй личные данные. Ответ можно написать свободно.");
        }
      } catch (_) {
        await sendText(token, chatId, "Сейчас не удалось открыть форму заявки. Попробуй немного позже.");
      }
      return res.status(200).json({ ok: true });
    }

    if (data.startsWith("sig_review:")) {
      if (!adminId || String(userId) !== String(adminId)) {
        if (chatId) await sendText(token, chatId, "Нет доступа.");
        return res.status(200).json({ ok: true });
      }
      const parts = data.split(":");
      const decision = parts[1];
      const applicationId = parts[2];
      const status = decision === "approve" ? "approved" : decision === "reject" ? "rejected" : null;
      if (!status) return res.status(200).json({ ok: true });
      try {
        const reviewed = await signalApi({ action: "review", id: applicationId, status });
        const applicantId = reviewed.application.telegram_user_id;
        if (status === "rejected") {
          await sendText(token, applicantId, "Твоя заявка в SIGNAL рассмотрена. На этот раз доступ не предоставлен.");
          if (chatId) await sendText(token, chatId, "Заявка отклонена.");
        } else {
          let channelId = process.env.SIGNAL_CHANNEL_ID || "";
          if (!channelId) {
            try {
              const channel = await signalApi({ action: "get_channel" });
              channelId = channel.channelId || "";
            } catch (_) {}
          }
          if (channelId) {
            const inviteResponse = await API("createChatInviteLink", token, {
              chat_id: channelId,
              creates_join_request: true,
              expire_date: Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60,
              name: "SIGNAL " + String(applicantId)
            });
            const inviteData = await inviteResponse.json();
            if (inviteResponse.ok && inviteData.ok && inviteData.result?.invite_link) {
              const inviteLink = inviteData.result.invite_link;
              await signalApi({ action: "store_invite", id: reviewed.application.id, telegramUserId: applicantId, inviteLink });
              await sendText(token, applicantId, "ТВОЯ ЗАЯВКА ОДОБРЕНА.\\n\\nДоступ закреплён лично за твоим аккаунтом. Нажми кнопку ниже, чтобы отправить запрос на вход.\\n\\nНе пересылай приглашение: бот проверит, кому оно выдано.", {
                inline_keyboard: [[{ text: "ПРИНЯТЬ ДОПУСК", url: inviteLink }]]
              });
              if (chatId) await sendText(token, chatId, "Заявка одобрена. Персональный допуск отправлен.");
            } else {
              await sendText(token, applicantId, "Твоя заявка одобрена, но создать допуск сейчас не удалось. Администратор отправит его отдельно.");
              if (chatId) await sendText(token, chatId, "Заявка одобрена, но Telegram не создал приглашение. Проверь права администратора бота в канале.");
            }
          } else {
            await sendText(token, applicantId, "Твоя заявка одобрена, но канал пока не подключён. Администратор отправит допуск отдельно.");
            if (chatId) await sendText(token, chatId, "Заявка одобрена. Не найден ID канала — проверь, что бот администратор SIGNAL.");
          }
        }
      } catch (_) {
        if (chatId) await sendText(token, chatId, "Не удалось обработать заявку. Обнови список командой /applications.");
      }
      return res.status(200).json({ ok: true });
    }
    return res.status(200).json({ ok: true });
  }

  const message = update.message;
  if (!message?.chat?.id) return res.status(200).json({ ok: true });
  const chatId = message.chat.id;
  const text = (message.text || "").trim();
  const telegramUserId = message.from?.id;

  if (message.chat.type === "private" && text === "/id") {
    await sendText(token, chatId, "Твой Telegram ID: " + String(telegramUserId || "не определён"));
    return res.status(200).json({ ok: true });
  }

  if (message.chat.type === "private" && text === "/stats") {
    if (!adminId) {
      await sendText(token, chatId, "Админ-доступ ещё не настроен. Отправь /id и пришли мне полученное число.");
      return res.status(200).json({ ok: true });
    }
    if (String(telegramUserId) !== String(adminId)) {
      await sendText(token, chatId, "Нет доступа.");
      return res.status(200).json({ ok: true });
    }
    try {
      const stats = await signalApi({ action: "stats", telegramUserId });
      await sendText(token, chatId,
        "FIZZAROLLIO | SIGNAL — СТАТИСТИКА\n\n" +
        "Всего запустили: " + stats.total + "\n" +
        "Сегодня: " + stats.today + "\n" +
        "За 7 дней: " + stats.last7Days + "\n" +
        "Получили голосовое: " + stats.voiceSent);
    } catch (_) {
      await sendText(token, chatId, "Не удалось получить статистику. Попробуй ещё раз позже.");
    }
    return res.status(200).json({ ok: true });
  }

  if (message.chat.type === "private" && text === "/signal_broadcast") {
    if (!adminId || String(telegramUserId) !== String(adminId)) {
      await sendText(token, chatId, "Нет доступа.");
      return res.status(200).json({ ok: true });
    }
    try {
      const result = await signalApi({ action: "broadcast_prompt", botToken: token });
      if (result.alreadySent) {
        await sendText(token, chatId, "Эта рассылка уже запускалась. Повторно сообщения не отправлялись.");
      } else {
        await sendText(token, chatId, "РАССЫЛКА ЗАВЕРШЕНА\\n\\nПолучателей: " + result.total + "\\nДоставлено: " + result.sent + "\\nНе доставлено: " + result.failed);
      }
    } catch (_) {
      await sendText(token, chatId, "Не удалось выполнить рассылку. Попробуй позже.");
    }
    return res.status(200).json({ ok: true });
  }

  if (message.chat.type === "private" && text === "/applications") {
    if (!adminId || String(telegramUserId) !== String(adminId)) {
      await sendText(token, chatId, "Нет доступа.");
      return res.status(200).json({ ok: true });
    }
    try {
      const result = await signalApi({ action: "list_pending" });
      if (!result.applications.length) {
        await sendText(token, chatId, "Новых заявок пока нет.");
      } else {
        await sendText(token, chatId, "ЗАЯВКИ SIGNAL — " + result.applications.length + " шт.");
        for (const app of result.applications) {
          const username = app.telegram_username ? "@" + app.telegram_username : "не указан";
          const name = app.first_name || "Без имени";
          await sendText(token, chatId,
            "ЗАЯВКА\n" + name + " · " + username + "\nID: " + app.telegram_user_id + "\n\n" + app.answer,
            { inline_keyboard: [[
              { text: "ОДОБРИТЬ", callback_data: "sig_review:approve:" + app.id },
              { text: "ОТКЛОНИТЬ", callback_data: "sig_review:reject:" + app.id }
            ]] });
        }
      }
    } catch (_) {
      await sendText(token, chatId, "Не удалось загрузить заявки.");
    }
    return res.status(200).json({ ok: true });
  }

  if (message.voice?.file_id) {
    await sendText(token, chatId, "Голосовое получено. ID файла для настройки:\n" + message.voice.file_id);
    return res.status(200).json({ ok: true });
  }

  if (message.chat.type === "private" && (text === "/start" || text.startsWith("/start "))) {
    if (telegramUserId) {
      try { await signalApi({ action: "start", telegramUserId }); } catch (_) {}
    }
    const welcome = "Привет.\n\nДля тебя оставили кое-что личное. Это сообщение не появилось здесь случайно.\n\nПрослушай до конца.";
    const first = await API("sendMessage", token, { chat_id: chatId, text: welcome });
    if (!first.ok) return res.status(200).json({ ok: true });
    const voiceFileId = process.env.PROMO_VOICE_FILE_ID;
    if (voiceFileId) {
      const voice = await API("sendVoice", token, { chat_id: chatId, voice: voiceFileId });
      if (voice.ok && telegramUserId) {
        try { await signalApi({ action: "voice_sent", telegramUserId }); } catch (_) {}
        try { await scheduleApplicationPrompt(token, chatId, telegramUserId); } catch (_) {}
      }
    }
    return res.status(200).json({ ok: true });
  }

  if (message.chat.type === "private" && telegramUserId && text && !text.startsWith("/")) {
    try {
      const submitted = await signalApi({ action: "submit", telegramUserId, answer: text });
      if (submitted.ok) {
        await sendText(token, chatId, "Заявка зарегистрирована.\n\nТвой сигнал принят. Ожидай ответа.");
        if (adminId) {
          await sendText(token, adminId, "Получена новая заявка в SIGNAL.\nОткрой /applications, чтобы рассмотреть её.");
        }
        return res.status(200).json({ ok: true });
      }
    } catch (_) {
      // No open application draft: leave ordinary messages untouched.
    }
  }

  return res.status(200).json({ ok: true });
}
