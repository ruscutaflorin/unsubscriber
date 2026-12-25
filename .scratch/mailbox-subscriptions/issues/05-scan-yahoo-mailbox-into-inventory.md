# 05: Scan a Yahoo Mailbox into the inventory

**What to build:** Scanning a Yahoo **Mailbox** uses the same inventory rules over IMAP and skips Bulk, Junk, and Trash. The same list on two **Mailboxes** stays two rows.

**Blocked by:** 03 Connect Yahoo Mailboxes, 04 Scan a Gmail Mailbox into the inventory

**Status:** ready-for-agent

- [ ] A connected Yahoo **Mailbox** can be scanned over IMAP
- [ ] Yahoo Bulk, Junk, and Trash are not scanned
- [ ] Yahoo scans use the same classification, identity, **Active**, and **Leave signal** rules as Gmail
- [ ] The first Yahoo scan looks back one year
- [ ] The same **Subscription** identity on a Gmail **Mailbox** and a Yahoo **Mailbox** appears as two inventory rows
- [ ] Yahoo access stays read-only
- [ ] Tests use a fake Yahoo mail source and the local HTTP API
