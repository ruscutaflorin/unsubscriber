# Next step: unsubscribing

v1 discovers, displays, and logs **Subscriptions**. It does not unsubscribe. This note records what a later unsubscribe step can actually do, so that work is not guessed at later.

## What is possible

Unsubscribing is possible when a message carries a machine-readable leave path. Neither Gmail nor Yahoo exposes a public "unsubscribe this list" API for third-party apps. The app would act on headers (and sometimes the message body) itself.

### One-click HTTPS (RFC 8058)

If the message has:

- `List-Unsubscribe` with an HTTPS URI
- `List-Unsubscribe-Post: List-Unsubscribe=One-Click`
- a DKIM signature covering those headers

then a mail client may POST `List-Unsubscribe=One-Click` to that URI, with no cookies or login. The receiver must not POST without user consent. Senders must not redirect the POST.

Gmail requires one-click unsubscribe for bulk marketing and subscribed mail. Yahoo requires bulk senders to support easy unsubscribe; RFC 8058 POST is highly recommended, and `mailto:` is acceptable.

Sources: [RFC 8058](https://www.rfc-editor.org/rfc/rfc8058.html), [Gmail sender guidelines](https://support.google.com/mail/answer/81126?hl=en), [Yahoo sender best practices](https://senders.yahooinc.com/best-practices/?version=published).

### Mailto (RFC 2369)

`List-Unsubscribe` may contain a `mailto:` URI. Leaving the list then means sending that unsubscribe email from the **Mailbox**. Yahoo accepts this for bulk senders. It is weaker than one-click HTTPS: delivery can fail, and some senders ignore it.

### HTTPS link that is not one-click

A `List-Unsubscribe` HTTPS URI without `List-Unsubscribe-Post` usually opens a confirmation page. The app can open that page for the owner. It cannot honestly claim the leave completed.

### Body-only unsubscribe link

Some senders put the only leave link in the message body. Finding it requires reading the body, not just headers. Completing it usually needs a browser visit.

### Provider UIs the app cannot call

Gmail's **Manage subscriptions** screen sends an unsubscribe request to the sender. That is a Gmail product feature, not a documented Gmail API method. Yahoo has a Subscription Hub aimed at senders and webmail users, not a third-party unsubscribe API.

Sources: [Manage your subscriptions in Gmail](https://support.google.com/mail/answer/15621070?hl=en), [Gmail API overview](https://developers.google.com/workspace/gmail/api/guides).

## What is not reliably possible

- Unsubscribing a **Subscription** whose recent messages have no `List-Unsubscribe` header and no usable body link.
- Knowing the leave succeeded. Senders may take up to about two days (Gmail: 48 hours; Yahoo: 2 days). Mail may still arrive until then.
- Using Gmail's Manage subscriptions list as the source of truth. The Gmail API lists messages, not that screen.

## What v1 should keep so this step stays possible

For each **Subscription**, keep the latest leave signals seen on its mail: `List-Unsubscribe`, `List-Unsubscribe-Post`, and whether a body link was present. Without those, a later unsubscribe step has to rescan.

## Access notes that affect a later unsubscribe step

- Gmail: v1 uses `gmail.readonly` so a scan can read headers and, for qualifying messages, the body. Sending a `mailto:` unsubscribe needs a send-capable scope. `gmail.readonly` cannot send.
- Yahoo: there is no proprietary Mail API. Personal third-party access is IMAP, often with an app password. Commercial OAuth IMAP scopes require Yahoo approval and are not self-serve.

Sources: [Gmail API scopes](https://developers.google.com/workspace/gmail/api/auth/scopes), [Yahoo developer access](https://senders.yahooinc.com/developer/developer-access/), [Yahoo app passwords](https://help.yahoo.com/kb/generate-app-password-yahoo-mail-sln15241.html).
