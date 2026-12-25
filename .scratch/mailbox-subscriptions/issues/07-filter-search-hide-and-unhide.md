# 07: Filter, search, hide, and unhide

**What to build:** The combined inventory can be filtered by **Mailbox** and **Active**, searched by name or From, hidden from the default list, and restored from a Hidden filter.

**Blocked by:** 04 Scan a Gmail Mailbox into the inventory

**Status:** ready-for-agent

- [x] The default view is a combined inventory across **Mailboxes**
- [x] The owner can filter by **Mailbox**
- [x] The owner can filter by **Active** versus not
- [x] The owner can search by list name or From
- [x] Hiding a row removes it from the default list without deleting the **Mailbox**
- [x] **Hidden** rows stay out of the default list
- [x] A Hidden filter shows **Hidden** rows
- [x] A **Hidden** row can be unhidden
- [x] Tests cover filter, search, hide, and unhide at the local HTTP API and in the UI behaviour those endpoints drive
