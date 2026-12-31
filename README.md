# Mastermind

A Connections-style word puzzle for a home escape room. Players sort 16 tiles
into 4 hidden groups on their phones. When they solve it, Home Assistant runs
whatever you like: lights off, blacklight on.

It runs on your own computer, has no packages to install, and works without
internet as long as Home Assistant is on the same network.

## Try it (5 minutes, no smart home needed)

You need [Node.js](https://nodejs.org) 20.12 or newer. Check with `node --version`.

```sh
cp .env.example .env      # then open .env and set HOST_PIN
npm run mock              # terminal 1: a practice webhook that prints each call
npm start                 # terminal 2: the game
```

The game prints two addresses, one for players and one for the host. The
placeholder answers are in `config.js`.

`npm run mock -- fail` and `npm run mock -- hang` let you see what happens when
the smart home breaks. `npm test` runs the automated tests.

## Add your own puzzle

Copy `config.js` to `config.local.js` and edit the copy. It holds the puzzle,
messages, mistake limit, retry delay and colors. The game uses
`config.local.js` whenever it exists, and git ignores it.

**Don't put your real puzzle in `config.js` if this repo is public**, or players
can look up the answers.

Restart the game after any change. If something is wrong, such as a repeated
tile, it won't start and tells you what to fix. Changing the puzzle starts a
new game.

Tiles read best on phones with words of 12 letters or fewer. Longer ones shrink,
and very long ones get split across lines.

Check that each tile fits only one possible solution. The game can't check that
for you.

## Connect Home Assistant

1. In Home Assistant, go to **Settings > Automations & scenes > Create
   automation**, open the three-dot menu and choose **Edit in YAML**.
2. Paste this, with your own entity names and a long random webhook ID
   (`openssl rand -hex 24` makes one):

   ```yaml
   alias: Mastermind solved
   triggers:
     - trigger: webhook
       webhook_id: "PASTE-A-LONG-RANDOM-ID"
       allowed_methods: [POST]
       local_only: true
   actions:
     - action: light.turn_off
       target:
         entity_id: light.living_room
     - action: switch.turn_on
       target:
         entity_id: switch.blacklight_plug
   mode: single
   ```

   Use `turn_on` and `turn_off`, never `toggle`. Then running it a second time
   by hand can't undo it.

3. Put the address in `.env`, using Home Assistant's IP address:

   ```sh
   SOLVE_WEBHOOK_URL=http://192.168.1.50:8123/api/webhook/PASTE-A-LONG-RANDOM-ID
   ```

4. Optional but useful: make a second automation with a different webhook ID
   that does something harmless, like sending you a notification. Put its
   address in `TEST_WEBHOOK_URL`. If you don't, blank that line out, and
   **Test Webhook** will run the real action after a warning.
5. Restart the game. On the host page, press **Trigger Solve Action Manually**
   and **watch the room**.

> **Home Assistant replies "200 OK" even when the webhook ID is wrong.** So
> "Accepted" on the host page only proves Home Assistant answered. Seeing the
> lights change is the real test.

To run something on a loss as well, set `lossWebhook.enabled` to `true` in your
config and fill in `LOSS_WEBHOOK_URL`. It fires on every loss.

Resetting the game doesn't reset the room. Turn the lights back yourself, or
make a "reset room" scene in Home Assistant.

## Open it on players' phones

1. Put the phones on the same Wi-Fi as the computer. Guest networks often block
   this.
2. Open the **Players** address that the game printed, such as
   `http://192.168.1.20:3000`. Type the `http://`. If a computer has several
   addresses, use the one that starts like your phone's own IP address.
3. If it won't load, allow Node through the computer's firewall. On a Mac, click
   **Allow** when asked about incoming connections.

Every phone shows **the same game**. Taps are private to each phone, but guesses
and mistakes are shared, and other phones catch up within about 2 seconds.

Give the computer a fixed IP address in your router so the link doesn't change.
You can turn the link into a QR code to use as a prop.

To keep a phone on this page only:

- **iPhone or iPad:** Settings > Accessibility > Guided Access. Turn it on, open
  the game, then triple-click the side or Home button.
- **Android:** search Settings for "App pinning" (or "Pin app").

## The host page

Go to `/admin` (or `/host`, it's the same page) on **your own** phone and enter the PIN. Don't log in on a phone
that players will use.

| Button | What it does |
| --- | --- |
| Reset Game | Starts a new game on every phone. The solve action can fire again. |
| Give an Extra Life | Adds one life for everyone, up to 6 per attempt. If the board is locked, it reopens where players left off. |
| Trigger Solve Action Manually | Runs the real action now, whatever the game state. |
| Test Webhook | Calls `TEST_WEBHOOK_URL`, or the real action if there isn't one. |

Keep the page open while people play. A red box appears if a webhook fails.
Five wrong PINs lock that device out for a minute.

## Good to know

- **If two people submit at once**, the game takes the guesses one at a time, in
  the order they arrive. The same right answer counts once, and the second
  person isn't charged. The same wrong answer costs one mistake. Two *different*
  wrong answers cost two. Agree on a guess before anyone presses Submit.
- **The action fires once per game.** The game saves "started" before it calls
  Home Assistant, so refreshes, double taps and restarts can't send it twice.
  Triggering by hand is separate and doesn't use up the automatic one.
- **It only retries if it never connected.** If it connected but got no reply,
  the action may have run, so it alerts you instead. Check the room before
  triggering by hand.
- **After a loss**, a retry starts over: all 16 tiles, no mistakes, and earlier
  guesses are forgotten.
- **Progress** is saved in `data/game.json`, and every webhook attempt is in
  `data/webhook.log`. Webhook IDs are never written there.
- **Home network only.** Traffic isn't encrypted, so don't open the port to the
  internet.

## Run it in Docker

Good for a home server: it starts on boot and restarts itself if it crashes.

```sh
cp .env.example .env            # then set HOST_PIN and the webhook addresses
cp config.js config.local.js    # then put your puzzle in config.local.js
docker compose up -d --build
docker compose logs -f game     # check that it started
```

Then open `http://<server IP>:3000` on a phone, or `/admin` on yours. To use
another port, change `PORT` in `.env`.

| To do this | Run |
| --- | --- |
| Apply changes to `config.local.js` | `docker compose restart game` |
| Apply changes to `.env` | `docker compose up -d` |
| Update to the latest version | `git pull && docker compose up -d --build` |
| Stop it | `docker compose down` (adding `-v` also deletes the saved game) |
| See every webhook attempt | `docker compose exec game cat data/webhook.log` |

**Practice first:** set these in `.env`, then run
`docker compose --profile practice up -d --build`. Calls show up in
`docker compose logs -f mock`.

```sh
SOLVE_WEBHOOK_URL=http://mock:4000/solve
TEST_WEBHOOK_URL=http://mock:4000/test
```

**Webhook addresses:** inside a container, `localhost` means the container
itself, and names ending in `.local` usually don't work. Use Home Assistant's
IP address, even if it runs on the same server.

**Docker Desktop (Mac or Windows):** every phone can look like the same device to
the game, so five wrong PINs from anyone may lock you out of `/admin` for a
minute. Log in before players arrive.

## Keep it running without Docker

**Mac:** `caffeinate -is npm start` stops the Mac from sleeping. Keep it plugged
in with the lid open.

**Raspberry Pi:** to start the game automatically, create
`/etc/systemd/system/mastermind.service`. Change the user and path, and check
the Node path with `which node`:

```ini
[Unit]
Description=Mastermind
After=network-online.target
Wants=network-online.target

[Service]
User=pi
WorkingDirectory=/home/pi/mastermind
ExecStart=/usr/bin/node src/main.js
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

Then run `sudo systemctl enable --now mastermind`. To see the log, run
`journalctl -u mastermind -f`.

## Pre-game checklist

- [ ] `.env` points at Home Assistant, not the practice webhook (the host page
      shows where it goes)
- [ ] The game started with "puzzle from config.local.js"
- [ ] In Docker: `docker compose ps` says the game is "healthy"
- [ ] The computer is plugged in and won't sleep
- [ ] Pressed **Trigger Solve Action Manually** and saw the room change
- [ ] Put the room back to its starting state
- [ ] Phones are charged, on the right Wi-Fi, and set not to auto-lock
- [ ] Every phone loads the puzzle and all tiles fit on screen
- [ ] Your phone is logged in to `/admin`
- [ ] You know how to run the action by hand in the Home Assistant app
- [ ] Last step: **Reset Game**, and check it says "Playing" with 0 mistakes
