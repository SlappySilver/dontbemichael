# dbm-relay

A tiny Cloudflare Worker that passes locked messages between the owner's PC and phone when they are not on the same network. It cannot read them (the PC and the phone lock them end to end), stores nothing, logs nothing, sets no alarms. One Durable Object (SQLite-backed, WebSocket hibernation) per paired phone, found by the room name.

It is a separate Worker called `dbm-relay` on the account's workers.dev address. It has no routes and no zone settings, so it does not touch the website. The deploy steps below only name `dbm-relay`.

Free plan: 100,000 requests a day for the whole account; going over gives errors, not a bill. A stranger who knows the address can burn that limit with refused requests, and any other Worker or Pages Function of the account (part of the website, if it has one) would give errors until the next day too. Plain static pages are not counted. The Worker cannot stop that, so its name gets a random end (below) and the address is never published. An idle day costs about 200 requests; eight busy hours with the phone app open, about 7,300 (both worked out, not measured on Cloudflare).

## Check before deploying (no account needed)
    cd relay
    npx wrangler deploy --dry-run --outdir %TEMP%\dbm-relay-dry

(The dry run parses the config and lists the one Durable Object binding `ROOM`.)

## Deploy (your own Cloudflare account)
Use wrangler, run inside `relay/` so it only sees this config. (`cf deploy` offers to rewrite a wrangler file with `cf migrate`; say no, or use wrangler.)

0. Choose the name: `dbm-relay-` plus 12 random letters and digits (`node -e "console.log(require('crypto').randomBytes(6).toString('hex'))"`). Add `--name <that name>` to every wrangler command below and use it wherever this page says `dbm-relay.<account>`.
1. Sign in once: `npx wrangler login` (or `npx wrangler whoami` to see which account it would use; it must be your own).
2. Make the secret (random, 32 bytes) and keep it for `phone-relay.json`:
   `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`
3. Deploy the code: `npx wrangler deploy --name <name>` . It prints `https://dbm-relay.<account>.workers.dev`. Until the secret is set every request is answered 503 with an empty body.
4. Set the secret: `npx wrangler secret put RELAY_SECRET --name <name>` and paste the value from step 2. (This makes a new version and deploys it.)
5. Write the PC file `phone-relay.json` in the app's data folder: `{ "url": "wss://dbm-relay.<account>.workers.dev", "secret": "<the same value>" }`.

## Check it is up
- `curl -i https://dbm-relay.<account>.workers.dev/` -> `404`, empty body.
- `curl -i -H "Upgrade: websocket" -H "Connection: Upgrade" -H "Sec-WebSocket-Version: 13" -H "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==" "https://dbm-relay.<account>.workers.dev/v1/00000000000000000000000000000000?role=pc"` -> `401`, empty body (no ticket). A real ticket gives `101`.
- Then pair a phone; the PC's Phone view should show it connected away from home.

## Change the secret
Do this after a phone is lost: Disconnect on the PC already closes the office to it, but its old ticket can still open its own empty room and use up requests.
Run step 2 and step 4 again, update `phone-relay.json`, and pair the phones again (rooms and tickets depend on the secret).

## Remove it
`npx wrangler delete --name <name>` (run in `relay/`). Deletes only this Worker and its Durable Object. Delete `phone-relay.json` on the PC, and the PC falls back to home network only.
Nothing else in the account is touched: this config sets no route and no zone.

## Run it on this PC only (tests)
`node relay/local.mjs <port> <secret>` prints `READY ws://127.0.0.1:<port>`. Needs wrangler: set `RELAY_TOOLS` to a folder that has `node_modules/wrangler` (default: this project, after `npm i -D wrangler`). `test/relay-local.test.cjs` runs the whole set against it.

## What it does
`GET /v1/<room>?role=pc|phone` with `Authorization: Bearer <ticket>`, a WebSocket upgrade. Anything else (path, method, role, extra query, room not 32 lowercase hex, missing or wrong ticket) is 4xx with an empty body, decided before any room is touched. The ticket is HMAC-SHA256(secret, "ticket|" + room), base64url, compared in constant time.
- One pc and one phone per room; a newer one replaces the older (the older is closed with code 4000, the other side is not told "down").
- Binary messages are passed on unread, at most 128 KB (over closes that socket with 1009).
- More than 1500 messages in a minute from one socket closes it (1008).
- Text: `ping` is answered `pong` by the runtime without waking the object. `{"peer":"up"}` / `{"peer":"down"}` are sent by the relay when the other side comes or goes. Any other text closes the sender (1003).
