# 06: Scan controls, progress, and failure

**What to build:** Opening the app and Scan refresh every connected **Mailbox**; one **Mailbox** can be scanned alone; later scans are incremental; progress is shown per **Mailbox**; the previous inventory stays visible; a failed scan keeps the old inventory and marks that **Mailbox** failed.

**Blocked by:** 04 Scan a Gmail Mailbox into the inventory, 05 Scan a Yahoo Mailbox into the inventory

**Status:** ready-for-agent

- [ ] Opening the app refreshes every connected **Mailbox**
- [ ] A Scan control refreshes every connected **Mailbox**
- [ ] The owner can scan one **Mailbox** without scanning the others
- [ ] A later scan reads mail since the last successful scan
- [ ] Per-**Mailbox** progress is visible while a scan runs
- [ ] The previous inventory stays visible until a scan finishes
- [ ] A failed or interrupted scan keeps the previous inventory and marks that **Mailbox** scan as failed
- [ ] A later successful scan updates first-seen and last-seen from mail since the last successful scan
- [ ] Tests cover incremental scan, progress, and failed-scan preservation at the local HTTP API
