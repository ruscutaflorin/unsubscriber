# 01: Local app shell

**What to build:** A terminal command starts the local server, opens the browser on port 3847, and shows an empty state when no **Mailbox** is connected. HTTP tests can hit the running app.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [x] A terminal command starts the local TypeScript/Node server and opens the browser UI
- [x] The UI is served on localhost port 3847
- [x] With no **Mailbox** connected, the UI shows an empty state that makes Add Mailbox the obvious next step
- [x] The local HTTP API responds for the running app
- [x] Automated tests drive the local HTTP API with a temporary data directory
- [x] The app does not unsubscribe, send mail, or change mailbox contents
