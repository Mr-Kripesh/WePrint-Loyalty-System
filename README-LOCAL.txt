WEPRINT NFC - LOCAL WINDOWS EDITION (TEST BUILD)

1. Install Node.js 22.13 or newer from https://nodejs.org/ (a supported LTS version recommended).
2. Extract the entire ZIP to a permanent folder, e.g. C:\WePrint-Local.
3. Double-click Start WePrint.cmd and leave its window open.
4. Open Dashboard.cmd (or visit http://127.0.0.1:8787).
   Customer display: http://127.0.0.1:8787/display
5. In Program settings, confirm your store name and timezone (America/Chicago for Texas).

NFC (optional; only on the same Windows PC)
- Install Python 3 with PATH enabled and the ACS ACR1552U reader driver.
- Plug in the reader. Use fresh compatible DESFire EV3 cards.
- Run nfc\Setup NFC.cmd. Enter http://127.0.0.1:8787 as the origin.
- Enter the station credential printed by Start WePrint.cmd when prompted (hidden input).
- In Program settings > NFC reader, register nfc\Register-reader.json.
- Run nfc\Start NFC.cmd. Wait for Reader connected, enroll a test member/card, then enable rewards.
- Verify one daily award per card, payout behavior, restart and the display before real use.
- Do not copy an already activated station into this folder.

LIMITATIONS AND BACKUPS
This adaptation uses SQLite and a local owner identity instead of Cloudflare D1 and Sites authentication. No npm installation, hosting account, or ChatGPT sign-in is required. It listens only on 127.0.0.1. Anyone with access to this computer's local server can act as owner. Staff account sign-in, remote access, and iPad access are not supported. Do not expose this server to a network or use a reverse proxy. Use a dedicated trusted Windows account. The NFC Windows hardware workflow has not been physically tested in this edition. It retains signed device requests and encrypted Windows station state, and permits plain HTTP only for the exact local loopback origin in addition to the original HTTPS validation.
The database and station credential are generated in data\ on first run. Back up the data folder after stopping the server and companion. NFC keys are in nfc\state.dpapi (and backup) tied to the Windows profile; they cannot simply be transferred to another computer. Keep private files secure. No original store data, enrolled card keys, or credentials are shipped.
Tested with Node 22.16 on Linux: original NFC unit tests, local state/member creation API, dashboard/display HTTP responses. Windows launchers and reader need testing on your PC. This is not a production security audit.
