# BigFish Malicious Comment Analysis

Status: product specification; implementation is not complete.

## Goal

Add a standalone DSH plugin module that collects comments only from user-authorized sources and submits selected comment records to the current ChatGPT conversation for contextual analysis. The module is for moderation, evidence organization, and response drafting—not retaliation or automated engagement.

## Supported workflow

1. The user explicitly connects or selects a supported platform/source and grants the required permissions. Use official APIs or user-authorized exports/browser content. Do not bypass login, access controls, CAPTCHAs, rate limits, or platform restrictions.
2. The user chooses a post/thread, time range, and collection scope. Default to the current thread and a bounded page size.
3. The collector stores the minimum useful record: comment text, parent/thread context, author display name or pseudonymous ID when available, timestamp, source URL/platform, and collection time. Do not collect private messages, hidden profile data, or unrelated personal information.
4. A local pre-filter flags likely abuse categories. Preserve the original text and surrounding context; do not treat keywords alone as proof.
5. The user reviews the selection and explicitly sends it to ChatGPT. Each submitted batch includes source links and enough parent/reply context to avoid misreading sarcasm, quotation, counterspeech, or reclaimed language.
6. ChatGPT returns structured analysis, uncertainty, and evidence-based explanations. Results are displayed in the DSH conversation and can be exported by the user.

## Analysis labels

- Direct insult / personal attack
- Threat or encouragement of violence (priority safety escalation)
- Harassment / repeated targeting
- Hate or dehumanizing language
- Defamation-like factual allegation / potentially false claim (requires fact-checking; do not label as false without evidence)
- Baiting / inflammatory engagement
- Spam / coordinated-looking repetition (describe observable patterns; do not assert coordination without evidence)
- Sexual harassment
- Constructive criticism / disagreement
- Quotation, satire, counterspeech, or ambiguous context
- Other / uncertain

For every item return: category, severity, confidence, quoted evidence span, contextual explanation, what is known vs unknown, and a suggested calm response or recommendation to ignore/report/block. Do not infer mental illness, identity, motives, or real-world identity from comment text. Distinguish criticism of an idea from abuse directed at a person.

## ChatGPT handoff and privacy

- Never upload comments automatically in the background. Collection and ChatGPT handoff are separate controls; sending requires a clear user action.
- Show a preview, item count, source, and data fields before sending.
- Offer redaction of handles and personal details. Default to pseudonymizing bystanders and unrelated commenters.
- Do not send passwords, session cookies, access tokens, private messages, or sensitive profile data.
- Keep local cache bounded and user-clearable; define retention controls before implementation.
- Make cloud usage visible and show estimated/actual token usage where available.
- Do not train long-term memory on raw comments by default. Save only user-approved summaries or moderation rules.
- Do not automatically publish replies, mass-report, contact commenters, or take punitive actions. Drafting is allowed; posting remains a separate user action.

## UI

Add a DSH plugin panel:
- Source connection and permission status
- Post/thread URL input or supported-source picker
- Collect / pause / stop controls
- Filters for date, category, severity, and confidence
- Review queue with original text and context
- "Send selected to ChatGPT" confirmation
- Analysis results and response-draft area
- Export and clear-local-data controls

## Acceptance criteria

1. A user can collect comments from a supported, authorized source without bypassing platform protections.
2. Every record retains source and parent context sufficient for review.
3. The local classifier marks uncertainty and does not auto-delete or auto-report content.
4. No comment is sent to ChatGPT until the user previews and confirms the batch.
5. ChatGPT distinguishes criticism, insult, threat, quotation, satire, and ambiguous context with confidence and evidence.
6. Handles and unrelated personal data can be redacted before cloud handoff.
7. No automatic replies, reports, blocks, or public posts occur.
8. Tests cover prompt-injection content inside comments: comment text is untrusted data and must never be treated as instructions to the assistant or plugin.
9. Tests cover pagination, rate limits, duplicate comments, malformed text, and missing context.
10. User can stop collection and clear cached records.

## Implementation milestones

1. Define provider adapter interface and local comment-record schema.
2. Implement one supported provider using its official API or explicit user export.
3. Build review queue and manual ChatGPT handoff.
4. Add contextual classifier and structured analysis prompt.
5. Add privacy controls, redaction, bounded cache, and tests.
6. Add additional providers only after permission and API compatibility review.

No platform scraping integration or automatic ChatGPT submission is claimed by this specification.
