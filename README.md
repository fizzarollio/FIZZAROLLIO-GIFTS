# FIZZAROLLIO Telegram Bot

Бот отправляет приветственный текст, а затем личное голосовое сообщение после команды /start.

## Vercel environment variables

- TELEGRAM_BOT_TOKEN — токен Telegram-бота (secret)
- TELEGRAM_WEBHOOK_SECRET — случайный секрет для проверки Telegram webhook (secret)
- PROMO_VOICE_FILE_ID — file_id подготовленного голосового сообщения (secret)

Webhook endpoint: /api/telegram-webhook

Мини-приложение и его API удалены. Бот работает напрямую в личном чате Telegram.
