# Security Specification — Transport for London Live Showcase Firestore

## 1. Data Invariants

1. **Owner-Only Write Authority**: Only the verified platform owner (`request.auth.token.email_verified == true && request.auth.token.email == 'bhanuprakashpakanati@gmail.com'`) may `create`, `update`, or `delete` documents in `/showcase_meta/{docId}` or `/slide_overrides/{slideId}`.
2. **No PII Storage**: Neither `/showcase_meta` nor `/slide_overrides` stores user emails, phone numbers, addresses, or credentials. Public read access exposes only public slide presentation copy and release banners.
3. **Canonical Document IDs**:
   - `/showcase_meta/{docId}` permits only `docId == 'current'`.
   - `/slide_overrides/{slideId}` permits only canonical slide IDs (`what`, `why`, `how`, `page_live`, `page_map`, `page_history`, `page_analytics`, `page_signalbox`) and enforces `incoming().slideId == slideId`.
4. **Strict Field Allowlists & Bounded Payloads**:
   - Every string enforces explicit minimum and maximum lengths matching `firebase-blueprint.json`.
   - `bullets` is bounded to `1 <= size <= 5`, and elements are strictly validated `{ heading (<= 80), text (<= 240) }` maps.
   - `keys().hasAll(...)` + `keys().hasOnly(...)` + `diff(existing()).affectedKeys().hasOnly(...)` prevent shadow/ghost field injection.
5. **Identity & Temporal Integrity**:
   - `updatedByUid` must equal `request.auth.uid` on every write.
   - `updatedAt` must equal `request.time` (server timestamp) on every create and update.
6. **Public Query Guarding**:
   - `/showcase_meta` disallows `list` completely (`get` only for `current`).
   - `/slide_overrides` `list` explicitly evaluates `resource.data.isPublic == true && resource.data.slideId in [...]` without any `get()` or `exists()` lookups.
   - `/test/connection` allows read-only `get` for startup connectivity verification (`getDocFromServer`), with zero `list` or `write`.

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Attack Vector | Target Collection | Expected Outcome |
|---|---|---|---|
| 1 | Unauthenticated `create` on `showcase_meta/current` | `/showcase_meta/current` | `PERMISSION_DENIED` |
| 2 | Authenticated non-owner (`other@example.com`, `email_verified: true`) `update` | `/slide_overrides/what` | `PERMISSION_DENIED` |
| 3 | Unverified owner email spoof (`bhanuprakashpakanati@gmail.com`, `email_verified: false`) | `/showcase_meta/current` | `PERMISSION_DENIED` |
| 4 | UID spoofing (`updatedByUid != request.auth.uid`) by owner | `/slide_overrides/what` | `PERMISSION_DENIED` |
| 5 | Client-supplied backdated `updatedAt` (`updatedAt != request.time`) | `/showcase_meta/current` | `PERMISSION_DENIED` |
| 6 | Shadow/ghost field injection (`{ ..., adminOverride: true }`) on create or update | `/slide_overrides/what` | `PERMISSION_DENIED` |
| 7 | Path ID poisoning (`docId = 'arbitrary_123'` or 1.5KB string) | `/showcase_meta/arbitrary_123` | `PERMISSION_DENIED` |
| 8 | Slide ID mismatch (`slideId: 'how'` written under `/slide_overrides/what`) | `/slide_overrides/what` | `PERMISSION_DENIED` |
| 9 | Unbounded string exhaustion (`summary` > 600 chars) | `/slide_overrides/what` | `PERMISSION_DENIED` |
| 10 | Array flooding / type poisoning (`bullets` > 5 items or `bullets[0]` is a number) | `/slide_overrides/what` | `PERMISSION_DENIED` |
| 11 | Type confusion (`bannerText: 12345` or `enabled: 'true'`) | `/showcase_meta/current` | `PERMISSION_DENIED` |
| 12 | Arbitrary write or listing on `/test/connection` or unknown `/users/abc` collection | `/test/connection`, `/users/abc` | `PERMISSION_DENIED` |
