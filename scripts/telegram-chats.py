# Usage: ./keys.sh pipe TELEGRAM_BOT_TOKEN | python3 scripts/telegram-chats.py  (before the webhook is set)
# Reads the bot token from stdin (never printed) and lists private chats that wrote to the bot.
import json, sys, urllib.request
token = sys.stdin.read().strip()
with urllib.request.urlopen(f"https://api.telegram.org/bot{token}/getMe", timeout=20) as r:
    me = json.load(r)["result"]
print("bot:", "@" + me.get("username", "?"))
with urllib.request.urlopen(f"https://api.telegram.org/bot{token}/getUpdates?allowed_updates=%5B%22message%22%5D", timeout=20) as r:
    ups = json.load(r)["result"]
seen = {}
for u in ups:
    m = u.get("message") or {}
    c = m.get("chat") or {}
    if c.get("type") == "private":
        seen[c["id"]] = (c.get("username"), m.get("text", "")[:20])
for cid, (user, text) in seen.items():
    print("chat", cid, "user", user, "said", repr(text))
if not seen:
    print("no private chat has written to the bot yet")
