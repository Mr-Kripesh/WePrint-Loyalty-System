# Windows NFC installation

Prerequisites: Windows, Python 3 on PATH, ACS ACR1552U PICC reader with its vendor driver, DESFire EV3 cards, and an independently deployed store backend. Do not run this setup in an existing activated station directory.

1. Extract this package to a permanent local folder. Connect the reader.
2. In nfc, run Setup NFC.cmd. It installs requirements into lib, prompts for the new HTTPS store origin and then the hidden private Site service credential. Bootstrap generates a fresh station identity and encrypted state; Register-reader.json is public registration data.
3. Sign into the new store as owner. Program settings > NFC reader: register Register-reader.json.
4. Run Start NFC.cmd and leave it running. Wait for Reader connected. Rewards initially remain paused.
5. Add/select a member, choose Enroll NFC card, and leave one fresh card on the reader until enrollment succeeds. Enable rewards, lift the card and tap again.
6. Open /display in an authorized browser for welcome and daily-limit animations.

State files contain private station and card keys protected with current-user Windows DPAPI. Do not upload state.dpapi, backup state, lib, status or logs to GitHub. New stores must use new state and credentials; never clone the original store's installed companion. Keys are tied to the Windows profile; plan recovery before replacing the computer. This package does not provide cross-computer key migration or an automatic startup service.

Card provisioning creates the app AID 57 50 52 and unique AES keys without formatting the card or changing its PICC root key. Use fresh cards for a new independent store. The USB reader stays on Windows; an iPad may display the website but does not directly run this companion.

LOCAL EDITION: Follow ../README-LOCAL.txt for local setup instead of the hosted-store instructions above.
