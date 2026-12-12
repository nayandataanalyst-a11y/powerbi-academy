-- One-time: store your Brevo API key in Supabase Vault (encrypted), for notification emails.
-- 1. In Brevo: your name (top right) > SMTP & API > API keys > Generate a new API key. Copy it.
-- 2. Paste it between the quotes below (replacing PASTE_YOUR_BREVO_API_KEY_HERE) and click Run.
-- 3. Clear the editor afterwards. Never share the key in chat or commit it to GitHub.
select vault.create_secret('PASTE_YOUR_BREVO_API_KEY_HERE', 'brevo_api_key', 'Brevo API key for notification emails');

-- To replace the key later, run this instead:
-- select vault.update_secret((select id from vault.secrets where name = 'brevo_api_key'), 'PASTE_NEW_KEY_HERE');

-- To check recent email attempts (201 = accepted by Brevo):
-- select created, status_code, content from net._http_response order by created desc limit 10;
