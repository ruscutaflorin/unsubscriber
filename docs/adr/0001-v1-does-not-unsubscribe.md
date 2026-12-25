# v1 does not unsubscribe

The repo is named unsubscriber, but v1 only discovers, displays, and logs **Subscriptions**. Unsubscribing is a later step, documented in `docs/next-steps-unsubscribe.md`, because leave paths are uneven across senders and a failed leave is worse than a missing button.

## Considered Options

- Unsubscribe in v1 via `List-Unsubscribe` one-click, `mailto:`, and body links
- Discover and log only in v1, and unsubscribe later

## Consequences

v1 stores **Leave signals** so a later unsubscribe step does not have to rescan from scratch.
