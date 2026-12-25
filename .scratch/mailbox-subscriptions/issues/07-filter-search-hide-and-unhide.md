# 07: Filter, search, hide, and unhide

**What to build:** The combined inventory can be filtered by **Mailbox** and **Active**, searched by name or From, hidden from the default list, and restored from a Hidden filter.

**Blocked by:** 04 Scan a Gmail Mailbox into the inventory

**Status:** ready-for-agent

- [ ] The default view is a combined inventory across **Mailboxes**
- [ ] The owner can filter by **Mailbox**
- [ ] The owner can filter by **Active** versus not
- [ ] The owner can search by list name or From
- [ ] Hiding a row removes it from the default list without deleting the **Mailbox**
- [ ] **Hidden** rows stay out of the default list
- [ ] A Hidden filter shows **Hidden** rows
- [ ] A **Hidden** row can be unhidden
- [ ] Tests cover filter, search, hide, and unhide at the local HTTP API and in the UI behaviour those endpoints drive
