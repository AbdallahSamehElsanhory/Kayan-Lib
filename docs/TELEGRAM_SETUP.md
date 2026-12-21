# Telegram Bot Setup Guide

The Telegram integration sends a teacher's **order debt summary** only to the **library owner's configured Chat ID**. It never messages teachers directly and never alters financial records.

## 1. Create a Bot
1. Open Telegram and message `@BotFather`.
2. Send `/newbot` and follow the prompts.
3. Copy the returned Bot Token (format: `123456789:AAH...`).

## 2. Get the Owner's Chat ID
1. Open a chat with your new bot in Telegram and send any message (e.g. `hello`).
2. Visit `https://api.telegram.org/bot<YOUR_TOKEN>/getUpdates` in your browser.
3. Find `"chat":{"id":...}` and copy that numeric ID.

## 3. Configure Encryption Key
In `.env`, set a 64-character hex string (32 random bytes):
```bash
SETTINGS_ENCRYPTION_KEY=$(openssl rand -hex 32)
```
Back up this key safely. Without it, the encrypted bot token in PostgreSQL cannot be decrypted.

## 4. Save & Test in the App
1. Sign in as an **OWNER** user.
2. Open **الإعدادات وتيليجرام** from the sidebar.
3. Paste the Bot Token and Chat ID and click **حفظ إعدادات تيليجرام**.
   - The token is encrypted with AES-256-GCM before saving.
   - After saving, the API only returns a masked value (`••••XXXX`).
4. Click **اختبار الاتصال** to verify delivery.

## 5. Send a Teacher Debt Summary
1. Open a teacher's details page (or use the preview tool inside Settings).
2. Click **إرسال تفاصيل حساب المدرس**.
3. Review the exact generated Arabic message (which explicitly separates order debt from cash balance and pending commissions).
4. Use **نسخ الرسالة** to paste it into WhatsApp, or **إرسال إلى تيليجرام المالك** to send it via Telegram.
