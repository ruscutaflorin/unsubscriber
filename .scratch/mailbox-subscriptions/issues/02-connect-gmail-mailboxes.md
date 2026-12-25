# 02: Connect Gmail Mailboxes

**What to build:** The owner can add one or more Gmail **Mailboxes** with Google sign-in, see them listed, and keep tokens in the Keychain. Secrets never come back through the API.

**Blocked by:** 01 Local app shell

**Status:** ready-for-agent

- [ ] Add Mailbox offers Sign in with Google for a Gmail **Mailbox**
- [ ] Completing Google sign-in connects that Gmail **Mailbox** with read-only mail access
- [ ] More than one Gmail **Mailbox** can be connected and listed separately
- [ ] Connected **Mailboxes** appear in the UI
- [ ] Google tokens are stored in the macOS Keychain, not in the SQLite inventory file
- [ ] **Mailbox** records persist in local SQLite under Application Support
- [ ] HTTP API responses never include tokens or other secrets
- [ ] Tests fake Google OAuth and the Keychain behind the local HTTP API
