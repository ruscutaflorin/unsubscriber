# 04: Scan a Gmail Mailbox into the inventory

**What to build:** Scanning a Gmail **Mailbox** fills the **Subscription inventory**: classify by `List-Unsubscribe` or `List-Id`, identity and display label, first/last seen, **Active**, **Leave signals**, no stored bodies, skip Spam and Trash, first scan looks back one year. The table shows the agreed columns, newest last-seen first, including the empty “none found” state.

**Blocked by:** 02 Connect Gmail Mailboxes

**Status:** ready-for-agent

- [ ] A connected Gmail **Mailbox** can be scanned through the local HTTP API and UI
- [ ] The first scan looks back one year
- [ ] Gmail Spam and Trash are not scanned
- [ ] A message becomes a **Subscription** only when it has `List-Unsubscribe` or `List-Id`
- [ ] A body unsubscribe link alone does not create a **Subscription**
- [ ] Identity is `List-Id` when present, otherwise From address
- [ ] The row label is the From display name when present, otherwise the From address
- [ ] Each row shows **Mailbox**, last subject, first seen, last seen, **Active**, and whether a **Leave signal** was found
- [ ] **Active** means last seen within 90 days, using a controllable clock in tests
- [ ] Default sort is last seen, newest first
- [ ] **Leave signals** stored are latest `List-Unsubscribe`, latest `List-Unsubscribe-Post`, and whether a body unsubscribe link was seen
- [ ] Qualifying message bodies may be read to detect a body **Leave signal** and are not stored
- [ ] After a successful scan that finds no **Subscriptions**, the UI shows a “none found” empty state distinct from “not scanned yet”
- [ ] Inventory rows persist in SQLite across app restart
- [ ] Tests use a fake Gmail mail source and the local HTTP API
