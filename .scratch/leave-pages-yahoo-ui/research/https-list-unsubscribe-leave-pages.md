# HTTPS List-Unsubscribe Leave pages

Research findings for [HTTPS List-Unsubscribe leave pages](../issues/02-https-list-unsubscribe-leave-pages.md).

Question: When a `List-Unsubscribe` header contains one or more HTTPS URIs, and sometimes also `mailto:` URIs, which URI should a client open in a browser as the **Leave page**, what does opening that HTTPS URI actually do versus RFC 8058 one-click POST, and what can go wrong if the app only opens the page?

Local context: [docs/next-steps-unsubscribe.md](../../../docs/next-steps-unsubscribe.md) and [GLOSSARY.md](../../../GLOSSARY.md). Facts below are cited to the sources that own them. Local notes are not used as evidence. Pages were fetched on 2026-12-25.

## Sources fetched

| Source | URL | Role |
| --- | --- | --- |
| RFC 2369 | https://www.rfc-editor.org/rfc/rfc2369.html | Owns `List-Unsubscribe` URI syntax and client preference |
| RFC 2369 (IETF HTML) | https://datatracker.ietf.org/doc/html/rfc2369 | Same RFC; confirms the HTTP `List-Unsubscribe` example |
| RFC 8058 | https://www.rfc-editor.org/rfc/rfc8058.html | Owns one-click POST signaling and GET-versus-POST split |
| RFC 8058 (IETF HTML) | https://datatracker.ietf.org/doc/html/rfc8058 | Same RFC |
| RFC 8058 errata | https://www.rfc-editor.org/errata/rfc8058 | Example-only corrections; does not change the GET/POST rules |
| RFC 2369 errata | https://www.rfc-editor.org/errata/rfc2369 | No matching errata |
| Gmail Email sender guidelines | https://support.google.com/mail/answer/81126?hl=en | Owns Gmail one-click header and POST example |
| Gmail Email sender guidelines FAQ | https://support.google.com/mail/answer/14229414?hl=en | Gmail guidelines page points here for latest updates |
| Gmail Email subscription guidelines for senders | https://support.google.com/mail/answer/15263077?hl=en | Owns Gmail 48-hour honor rule for subscription mail |
| Gmail Postmaster Tools dashboards | https://support.google.com/mail/answer/14668346?hl=en | Confirms 48-hour honor via the Honor-unsubscribe dashboard |
| Yahoo Sender best practices | https://senders.yahooinc.com/best-practices/?version=published | Owns Yahoo bulk-sender unsubscribe requirements |
| Yahoo Sender Hub FAQs | https://senders.yahooinc.com/faqs/ | Yahoo best practices point here for more information |
| RFC 9110 | https://www.rfc-editor.org/rfc/rfc9110.html | Owns HTTP GET and safe-method semantics, cited only for what a browser GET is |

The Gmail sender guidelines page says: "For the latest updates about sender requirements, visit the Email sender guidelines FAQ." https://support.google.com/mail/answer/81126?hl=en

Yahoo best practices say: "Please refer to our FAQs and the additional recommendations below for more information." https://senders.yahooinc.com/best-practices/?version=published

RFC 8058 verified errata only correct multipart-boundary and example POST-target typos in Section 8.3. They do not change sender or receiver rules. https://www.rfc-editor.org/errata/rfc8058

## Gist

Open the leftmost `List-Unsubscribe` URI a browser can load as a page. That is the HTTPS URI. RFC 2369 also lists `http:` URLs. Skip `mailto:` for **Open leave page**: RFC 2369 treats `mailto:` as a mail command, ranks URIs left to right, and says to try another URI only if the first one used failed. https://www.rfc-editor.org/rfc/rfc2369.html

Opening that URI in a browser is the manual GET path. Senders often return a landing page with a confirmation step. RFC 8058 one-click is a separate HTTPS POST of `List-Unsubscribe=One-Click` to the same HTTPS URI, with no cookies, and only after user consent. https://www.rfc-editor.org/rfc/rfc8058.html

If the app only opens the page, the **Subscription** may still be active. The owner may still need to confirm on a landing page. https://www.rfc-editor.org/rfc/rfc8058.html After a leave request, Gmail senders are told to honor it within 48 hours and Yahoo senders within 2 days. https://support.google.com/mail/answer/15263077?hl=en and https://senders.yahooinc.com/best-practices/?version=published The app cannot honestly report that the leave completed.

## 1. Which URI to open as the Leave page

### Header shape

`List-Unsubscribe` holds one or more angle-bracket URLs. A comma-separated list of alternate URLs is allowed. Internal whitespace inside the brackets is ignored. https://www.rfc-editor.org/rfc/rfc2369.html

A message MUST have no more than one `List-Unsubscribe` field. https://www.rfc-editor.org/rfc/rfc2369.html

If the field content, after leading whitespace and comments, does not begin with `<`, the field SHOULD be ignored. If a comma-separated item is not an angle-bracket URL, that item and all later items SHOULD be ignored. Characters after a URL SHOULD be ignored unless a comma is the next non-whitespace, non-comment character. https://www.rfc-editor.org/rfc/rfc2369.html

RFC 2369 examples include HTTP plus `mailto:`:

```
List-Unsubscribe: <http://www.host.com/list.cgi?cmd=unsub&lst=list>,
    <mailto:list-request@host.com?subject=unsubscribe>
```

https://www.rfc-editor.org/rfc/rfc2369.html

RFC 8058 one-click examples put `mailto:` first and HTTPS second:

```
List-Unsubscribe:
    <mailto:listrequest@example.com?subject=unsubscribe>,
    <https://example.com/unsubscribe.html?opaque=123456789>
```

https://www.rfc-editor.org/rfc/rfc8058.html

### Preference order

The URLs have order of preference from left to right. The client should use the leftmost protocol that it supports, or knows how to access by a separate application. HTTP may be listed while still providing `mailto:` for clients without non-mail protocols. The client should use only one of the available URLs for a command, and use another only if the first one used failed. https://www.rfc-editor.org/rfc/rfc2369.html

RFC 2369 expected `mailto:` to be the focus of most use, and told generating MTAs they SHOULD usually include a `mailto:` command in addition to any other protocols. https://www.rfc-editor.org/rfc/rfc2369.html

### What that means for opening a browser Leave page

In this repo, a **Leave page** is the HTTP or HTTPS page named by a **Leave signal** that the **Mailbox** owner can open to try to leave a **Subscription**. That local definition is in `GLOSSARY.md`. RFC 2369 lists `http` URLs in `List-Unsubscribe`. https://www.rfc-editor.org/rfc/rfc2369.html

When the client action is "open this in a browser," the leftmost URI whose scheme the browser can open is the RFC 2369 choice. If `mailto:` appears to the left of HTTPS, `mailto:` is a mail command rather than a web page, so the HTTPS URI is the leftmost usable **Leave page**. If two HTTPS URIs appear, RFC 2369 prefers the leftmost, and allows the next URI only if the first failed. https://www.rfc-editor.org/rfc/rfc2369.html

RFC 8058 does not change RFC 2369 URI selection for non-one-click use: "This document does not update [RFC2369], so the usage of List-Unsubscribe URIs other than for one-click remains unchanged." https://www.rfc-editor.org/rfc/rfc8058.html

A naive "open the first URI in the header" rule would fail on RFC 8058's own examples, which put `mailto:` first. https://www.rfc-editor.org/rfc/rfc8058.html

### One-click HTTPS is a single URI

A sender that enables one-click MUST put one HTTPS URI in `List-Unsubscribe`. The field MAY also contain non-HTTP/S URIs such as `MAILTO:`. https://www.rfc-editor.org/rfc/rfc8058.html

Gmail: to meet one-click, senders must include one HTTPS URL in `List-Unsubscribe`. https://support.google.com/mail/answer/14229414?hl=en

Gmail setup example uses a single HTTPS URI plus `List-Unsubscribe-Post`:

```
List-Unsubscribe-Post: List-Unsubscribe=One-Click
List-Unsubscribe: <https://solarmora.com/unsubscribe/example>
```

https://support.google.com/mail/answer/81126?hl=en

When several HTTPS URIs appear, that header is outside the RFC 8058 one-click shape. The browser **Leave page** is still the leftmost browser-openable URI under RFC 2369. https://www.rfc-editor.org/rfc/rfc2369.html and https://www.rfc-editor.org/rfc/rfc8058.html

### HTTP versus HTTPS

RFC 2369 examples and the preference rule speak of `http`. https://www.rfc-editor.org/rfc/rfc2369.html

RFC 8058 one-click requires HTTPS. https://www.rfc-editor.org/rfc/rfc8058.html

Gmail one-click requires an HTTPS URL. https://support.google.com/mail/answer/14229414?hl=en

An `http:` URI is still a web URL a browser can open. https://www.rfc-editor.org/rfc/rfc2369.html The glossary **Leave page** includes HTTP or HTTPS pages (`GLOSSARY.md`).

### Mailto is a different leave path

RFC 2369 `List-Unsubscribe` "describes the command (preferably using mail) to directly unsubscribe the user." https://www.rfc-editor.org/rfc/rfc2369.html

Leaving via `mailto:` means sending that command mail. RFC 2369 requires the user to confirm any action before it is executed. For `mailto:`, the client may create the formatted message without sending it, so the user can approve or discard it. https://www.rfc-editor.org/rfc/rfc2369.html

Yahoo accepts the mail-to method for bulk senders. https://senders.yahooinc.com/best-practices/?version=published

Gmail continues to support `mailto:` links. They do not meet Gmail's one-click requirement. https://support.google.com/mail/answer/14229414?hl=en

A `mailto:`-only `List-Unsubscribe` has no browser **Leave page**, because RFC 2369 treats `mailto:` as a mail command. https://www.rfc-editor.org/rfc/rfc2369.html

## 2. What opening the HTTPS URI does versus RFC 8058 POST

### Opening a URI in a browser is GET

HTTP GET requests transfer of a current selected representation of the target resource. https://www.rfc-editor.org/rfc/rfc9110.html

GET is a safe method: the client does not request, and does not expect, any state change on the origin server. That definition does not stop a server from including side effects the client did not request. https://www.rfc-editor.org/rfc/rfc9110.html

RFC 8058 treats GET of the `List-Unsubscribe` HTTPS URI as the manual unsubscribe path, and POST as the one-click path: "The target of the POST action is the same as the one in the GET action for a manual unsubscription." https://www.rfc-editor.org/rfc/rfc8058.html

### What GET is for

"In that header field, the HTTPS URI is intended to unsubscribe the recipient of the message from the list." Anti-spam software often fetches header URLs automatically. Senders therefore "return landing pages with a confirmation step to finish the unsubscribe request." A live user can act on that confirmation. An automated fetch would not. https://www.rfc-editor.org/rfc/rfc8058.html

"If a mail recipient is unsubscribing manually and the unsubscription process requires confirmation, the resulting web page is presented to the recipient who can then click the appropriate button." https://www.rfc-editor.org/rfc/rfc8058.html

RFC 2369 requires that the user have a chance to confirm any action before it is executed. https://www.rfc-editor.org/rfc/rfc2369.html

So a user-initiated browser open of the HTTPS URI:

1. Issues GET to that URI. https://www.rfc-editor.org/rfc/rfc9110.html and https://www.rfc-editor.org/rfc/rfc8058.html
2. May show a landing or confirmation page. Completing leave then needs a further click on that page. https://www.rfc-editor.org/rfc/rfc8058.html
3. Does not itself send `List-Unsubscribe=One-Click`. https://www.rfc-editor.org/rfc/rfc8058.html

Gmail and Yahoo also allow a *body* unsubscribe link to go to a preferences page. That is a separate **Leave signal** from the header HTTPS URI. Gmail: additional body links "can link to a preferences web page." Yahoo: the body unsubscribe link "may direct to a preference page." https://support.google.com/mail/answer/14229414?hl=en and https://senders.yahooinc.com/best-practices/?version=published

Gmail: "One-click unsubscribe links that link to a landing or other type of web page don't comply with RFC 8058." That statement is about the one-click POST behavior. It does not say that GET of the same URI never returns a page. https://support.google.com/mail/answer/14229414?hl=en

Gmail subscription guidelines: one-click must work "in a way that no additional user action is needed to unsubscribe." That is the POST path Gmail uses, not a browser GET. https://support.google.com/mail/answer/15263077?hl=en

### What RFC 8058 one-click POST does

A mail receiver performs one-click by HTTPS POST to the HTTPS URI in `List-Unsubscribe`, with the `List-Unsubscribe-Post` key/value pair as the request body. https://www.rfc-editor.org/rfc/rfc8058.html

Required signaling, all of:

- one `List-Unsubscribe` with one HTTPS URI
- one `List-Unsubscribe-Post: List-Unsubscribe=One-Click`
- a valid DKIM signature covering at least those two headers

https://www.rfc-editor.org/rfc/rfc8058.html

The URI MUST identify the recipient and the list so unsubscribe can finish with no extra user answers. One-click has no way to ask which address or list. https://www.rfc-editor.org/rfc/rfc8058.html

The POST MUST NOT include cookies, HTTP authorization, or other context. https://www.rfc-editor.org/rfc/rfc8058.html

The mail receiver MUST NOT POST without user consent. https://www.rfc-editor.org/rfc/rfc8058.html

The sender MUST NOT return an HTTPS redirect on that POST. https://www.rfc-editor.org/rfc/rfc8058.html

If the DKIM coverage is missing, the receiver SHOULD NOT offer one-click. https://www.rfc-editor.org/rfc/rfc8058.html

Gmail's documented one-click request is:

```
POST /unsubscribe/example HTTP/1.1
Host: solarmora.com
Content-Type: application/x-www-form-urlencoded
Content-Length: 26

List-Unsubscribe=One-Click
```

https://support.google.com/mail/answer/81126?hl=en

Gmail: "List-Unsubscribe headers unsubscribe users directly by removing them from the mailing list. Other types of one-click unsubscribe, such as mailto and URL unsubscribe links, don't meet our one-click unsubscribe requirement." https://support.google.com/mail/answer/14229414?hl=en

### Side-by-side

| | Browser open of the HTTPS URI | RFC 8058 one-click |
| --- | --- | --- |
| HTTP method | GET, the manual unsubscribe action | POST with body `List-Unsubscribe=One-Click` |
| Needs `List-Unsubscribe-Post` | No. RFC 2369 HTTPS/HTTP URIs work without it | Yes |
| Needs DKIM over those headers | RFC 2369 does not require it for opening a URI | Yes, or the receiver SHOULD NOT offer one-click |
| User interaction | Often a landing or confirmation page | None after consent. Sender handles it without the recipient using the website |
| Cookies / redirects | GET of the URI; RFC 8058's no-cookie and no-redirect rules are written for the POST | POST must not include cookies or authorization. Sender must not redirect |
| App can treat leave as done | No. Confirmation may still be required | The receiver can know the sender can fully process it, still without a documented success receipt to a third-party app |

Sources: https://www.rfc-editor.org/rfc/rfc8058.html , https://www.rfc-editor.org/rfc/rfc2369.html , https://support.google.com/mail/answer/81126?hl=en , https://support.google.com/mail/answer/14229414?hl=en

Yahoo bulk senders must implement a functioning `list-unsubscribe` header that supports one-click for marketing and subscribed messages. The POST (RFC 8058) method is highly recommended. The mail-to method is acceptable. https://senders.yahooinc.com/best-practices/?version=published

Yahoo FAQs: a body unsubscribe link alone is not enough. Senders must implement the `list-unsubscribe` header, preferably according to RFC 8058. The body link may direct to a preference page. https://senders.yahooinc.com/faqs/

## 3. What can go wrong if the app only opens the page

### Leave may not have started, or may still need the owner

GET often returns a confirmation page. Opening the page is the start of manual leave, not the finish. https://www.rfc-editor.org/rfc/rfc8058.html

Yahoo recommends an unsubscribe process that does not require the user to log in. That is a sender recommendation, not a guarantee that every **Leave page** works without login. https://senders.yahooinc.com/best-practices/?version=published

RFC 8058 forbids cookies and authorization on the one-click POST, and forbids the sender from redirecting that POST. https://www.rfc-editor.org/rfc/rfc8058.html A GET may be redirected: a user agent MAY automatically redirect its request to the URI in `Location`. https://www.rfc-editor.org/rfc/rfc9110.html

Gmail and Yahoo allow body unsubscribe links to open a preferences page. A header **Leave page** can still be a confirmation landing page under RFC 8058. https://support.google.com/mail/answer/14229414?hl=en , https://senders.yahooinc.com/best-practices/?version=published , and https://www.rfc-editor.org/rfc/rfc8058.html

The URI can be expired, forged, or missing the opaque component RFC 8058 says the URI SHOULD include. The server SHOULD verify that component. A bad token can make the page fail even though the header was present. https://www.rfc-editor.org/rfc/rfc8058.html

Gmail: if the unsubscribe link is unavailable for an extended period, messages fail the one-click requirement. https://support.google.com/mail/answer/14229414?hl=en

### The app cannot see that leave completed

RFC 8058 one-click lets a receiving system process unsubscribe in the background and know the sender can fully process it. A third-party app that only opens a browser page has no such signal. https://www.rfc-editor.org/rfc/rfc8058.html

Even after a successful leave, mail can continue for a while:

- Gmail subscription guidelines: process and honor unsubscribe requests within 48 hours. https://support.google.com/mail/answer/15263077?hl=en
- Gmail FAQ: fulfill unsubscribe requests within 48 hours. The enforcement table lists "Unsubscribe requests aren't honored within 48 hours" as a sender-guideline issue. https://support.google.com/mail/answer/14229414?hl=en
- Gmail Postmaster Tools: "Honor unsubscribe" shows "Needs work" if requests are not honored within 48 hours. https://support.google.com/mail/answer/14668346?hl=en
- Yahoo: honor unsubscribes within 2 days. Requests should be processed within 2 days. https://senders.yahooinc.com/best-practices/?version=published
- Yahoo FAQs: if unsubscribe is not honored in 2 days, the sender does not meet the requirement. https://senders.yahooinc.com/faqs/

One-click removes the recipient from the mailing list associated with that message, not from every list of the same sender. A later message from another list can still arrive. https://support.google.com/mail/answer/14229414?hl=en

### Wrong URI, or no Leave page

Using `mailto:` as if it were a page fails: it is a mail command, not an HTTPS page. https://www.rfc-editor.org/rfc/rfc2369.html

Using a later HTTPS URI when an earlier browser-openable URI exists ignores RFC 2369 left-to-right preference. https://www.rfc-editor.org/rfc/rfc2369.html

Using only the first URI and never the next, after the first failed, also ignores RFC 2369, which allows another URL if the first failed. https://www.rfc-editor.org/rfc/rfc2369.html

A `mailto:`-only **Leave signal** has no **Leave page**. Yahoo still treats mail-to as an acceptable bulk-sender method. https://senders.yahooinc.com/best-practices/?version=published

Some **Subscriptions** have no `List-Unsubscribe` at all. Gmail does not look in the message body for a one-click link when the header is missing. A body link can still exist for a human to open, but that is a different **Leave signal**. https://support.google.com/mail/answer/14229414?hl=en

### Opening GET is not one-click, including on one-click mail

Gmail bulk marketing and subscribed mail must support one-click. Opening the HTTPS URI in a browser still performs GET, not the documented POST. The owner may see a page that RFC 8058 senders keep for manual use. https://support.google.com/mail/answer/81126?hl=en and https://www.rfc-editor.org/rfc/rfc8058.html

Yahoo highly recommends POST and accepts `mailto:`. A Yahoo sender can be compliant without a browser **Leave page** that finishes leave by itself. https://senders.yahooinc.com/best-practices/?version=published

If DKIM does not cover the one-click headers, a receiver SHOULD NOT offer one-click. The HTTPS URI may still be present and openable as a manual page. https://www.rfc-editor.org/rfc/rfc8058.html

### Accidental GET

RFC 8058 exists because automatic fetches of header URLs caused accidental unsubscriptions. Senders added confirmation pages so a live user must finish the request. https://www.rfc-editor.org/rfc/rfc8058.html

HTTP GET is defined as safe, but that definition does not stop a server from causing side effects the client did not request. A GET that immediately unsubscribes is a sender behavior RFC 8058 was written to avoid. https://www.rfc-editor.org/rfc/rfc9110.html and https://www.rfc-editor.org/rfc/rfc8058.html

A client that prefetches or otherwise GETs the URI without the owner asking can hit that old failure mode. RFC 8058 also notes that an unsubscribe operation is a strong hint that the address is valid. https://www.rfc-editor.org/rfc/rfc8058.html

RFC 2369: mail clients should not support list-header URLs that could compromise the user's system, including `file://`. https://www.rfc-editor.org/rfc/rfc2369.html

### The app must not claim the Subscription was left

Opening the **Leave page** lets the owner try to leave. It does not perform RFC 8058 POST, does not send `mailto:` leave mail, and does not prove the sender removed the address. https://www.rfc-editor.org/rfc/rfc8058.html and https://www.rfc-editor.org/rfc/rfc2369.html

Local product context, not a primary source: `docs/next-steps-unsubscribe.md` already records that an HTTPS URI without one-click usually opens a confirmation page, and that the app cannot honestly claim the leave completed. The primary sources above support that limit.

## Implications for this app (from the sources)

These are research conclusions, not product decisions.

1. For **Open leave page**, choose the leftmost `List-Unsubscribe` URI whose scheme a browser can open (`https:`, and `http:` if the product treats it as openable). Do not open `mailto:` as a **Leave page**. https://www.rfc-editor.org/rfc/rfc2369.html
2. Opening the **Leave page** is a user-driven GET of the manual unsubscribe URI. It is not RFC 8058 one-click. https://www.rfc-editor.org/rfc/rfc8058.html
3. After the page opens, tell the owner to finish whatever the sender's page asks. Do not mark the **Subscription** as left. Mail may continue for 48 hours or 2 days. https://support.google.com/mail/answer/15263077?hl=en and https://senders.yahooinc.com/best-practices/?version=published
4. When there is no browser-openable URI, there is no **Leave page**. A `mailto:` **Leave signal** is a different path. https://www.rfc-editor.org/rfc/rfc2369.html
5. RFC 8058 POST, sending `mailto:`, and claiming leave completed are outside opening a **Leave page**. https://www.rfc-editor.org/rfc/rfc8058.html
6. Do not prefetch the **Leave page** URI. RFC 8058 exists because automatic GET of those URIs caused accidental unsubscriptions. https://www.rfc-editor.org/rfc/rfc8058.html
