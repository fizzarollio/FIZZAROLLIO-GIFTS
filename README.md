# FIZZAROLLIO GIFTS

Telegram Mini App для цифровой коллекции FIZZAROLLIO.

## Стек
- Vercel static frontend + Node.js Functions
- Supabase Postgres
- Telegram Mini Apps SDK

## Environment variables (Vercel)
- `SUPABASE_URL` — URL проекта
- `SUPABASE_PUBLISHABLE_KEY` — публичный ключ Supabase
- `SUPABASE_SERVICE_ROLE_KEY` — секретный серверный ключ; только server-side
- `TELEGRAM_BOT_TOKEN` — токен бота; только server-side

Не добавляйте секреты в GitHub и не отправляйте их в чат.

## Состояние
Каталог GENESIS 001 отображает четыре закрытых подарка. Авторизация Telegram включится после добавления серверных секретов. Получение подарков, дропы и админ-панель — следующие этапы.

## Local development
Запускать через Vercel CLI, чтобы работали маршруты `/api/catalog` и `/api/me`.
