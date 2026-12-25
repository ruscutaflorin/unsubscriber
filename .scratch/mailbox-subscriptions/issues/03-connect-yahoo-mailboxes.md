# 03: Connect Yahoo Mailboxes

**What to build:** The owner can add a Yahoo **Mailbox** with email plus app password, see a clear error when an app password cannot be used, and keep that secret in the Keychain.

**Blocked by:** 02 Connect Gmail Mailboxes

**Status:** ready-for-agent

- [x] Add Mailbox offers a separate Yahoo action: email address plus app password
- [x] The UI does not offer Sign in with Yahoo
- [x] A valid Yahoo email and app password connect that **Mailbox**
- [x] If the Yahoo account cannot use an app password, the owner sees a clear error and the **Mailbox** is not connected
- [x] Connected Yahoo **Mailboxes** appear in the same **Mailbox** list as Gmail
- [x] Yahoo app passwords are stored in the macOS Keychain
- [x] HTTP API responses never include the app password
- [x] Tests fake Yahoo IMAP login and the Keychain behind the local HTTP API
