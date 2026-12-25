# 08: Reconnect, disconnect, and delete

**What to build:** Expired access marks a **Mailbox** as needing reconnect and skips it on scan while keeping its inventory; reconnect restores scanning; disconnect removes secrets and keeps inventory; delete wipes the **Mailbox** and its rows.

**Blocked by:** 02 Connect Gmail Mailboxes, 03 Connect Yahoo Mailboxes, 04 Scan a Gmail Mailbox into the inventory

**Status:** ready-for-agent

- [x] When a Google token or Yahoo app password no longer works, that **Mailbox** is marked as needing reconnect
- [x] A **Mailbox** that needs reconnect keeps its inventory and is skipped on scan
- [x] A Gmail **Mailbox** can be reconnected with Google sign-in
- [x] A Yahoo **Mailbox** can be reconnected by pasting a new app password
- [x] Disconnect removes secrets, stops scans for that **Mailbox**, and keeps its inventory
- [x] Delete removes the **Mailbox**, its secrets, and its inventory rows
- [x] Disconnect and delete are separate actions in the UI
- [x] Tests cover reconnect-needed skip, disconnect, and delete at the local HTTP API
