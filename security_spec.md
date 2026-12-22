# AI Scape — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Cryptographic Visitor Scoping & Future Account Claiming**:
   - Every visitor document resides at `/visitors/{visitorId}` where `visitorId` strictly matches `^vis_[a-f0-9]{36}$` (144-bit server-generated capability token persisted via `HttpOnly; Secure; SameSite=None; Partitioned` cookie).
   - Listing `/visitors` is strictly denied (`allow list: if false;`) so no client can enumerate or scrape other visitors' IPs, cookies, locations, or subcollections.
   - Once a visitor record is linked to a Firebase Auth `userId` (`existing().userId != null`), ONLY that authenticated owner (`request.auth != null && request.auth.uid == existing().userId`) may read or write the visitor document or any of its subcollections.
   - While `existing().userId == null` (anonymous mode before login is enabled), access requires knowing the exact 144-bit `visitorId` path segment AND passing strict schema, key, size, and server-timestamp (`request.time`) validation.
2. **Master Gate Relational Sync**:
   - Every subcollection document under `/visitors/{visitorId}/generations/{generationId}`, `/visitors/{visitorId}/savedDesigns/{designId}`, and `/visitors/{visitorId}/workOrders/{orderId}` requires that the parent `/visitors/{visitorId}` document exists (`get()`), that `incoming().visitorId == visitorId`, and that if the parent has a `userId`, `request.auth != null && request.auth.uid == parent.data.userId`.
3. **Immutable Ownership & Timestamps**:
   - `visitorId`, `id`/`orderId`, and `createdAt` are immutable after creation.
   - `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
4. **Strict Schema & Size Guards (Denial-of-Wallet Protection)**:
   - Every string field has explicit `.size()` bounds matching `firebase-blueprint.json`.
   - Every list (`optionsSummary`, `items`) is strictly bounded (`<= 9` options, `<= 40` cost items) with element type verification.
   - Shadow/ghost keys are rejected via `hasAll(...)` + `hasOnly(...)` on create and `affectedKeys().hasOnly(...)` on update.
5. **Terminal State Locking on Work Orders**:
   - Once a `WorkOrder` reaches `'Completed'` or `'Cancelled'`, no further mutations are permitted.

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Attack Class | Target Path | Adversarial Payload / Operation | Expected Result |
|---|--------------|-------------|----------------------------------|-----------------|
| 1 | Visitor Enumeration / PII Scraping | `LIST /visitors` | Unauthenticated or authenticated collection query on `/visitors` | `PERMISSION_DENIED` |
| 2 | Weak / Guessable Visitor ID Poisoning | `CREATE /visitors/user-1` | `visitorId: "user-1"` (fails `^vis_[a-f0-9]{36}$`) | `PERMISSION_DENIED` |
| 3 | Shadow Field Injection | `CREATE /visitors/vis_<36hex>` | Valid fields + `{ "isAdmin": true, "role": "superadmin" }` | `PERMISSION_DENIED` |
| 4 | Spoofed `userId` on Anonymous Create | `CREATE /visitors/vis_<36hex>` | Unauthenticated create with `{ "userId": "victim-uid" }` | `PERMISSION_DENIED` |
| 5 | Hijacking Claimed Account | `GET / UPDATE /visitors/vis_<36hex>` | Parent has `userId: "uid-A"`, caller is unauthenticated or `uid-B` | `PERMISSION_DENIED` |
| 6 | Client Timestamp Forgery | `CREATE /visitors/vis_<36hex>` | `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time` | `PERMISSION_DENIED` |
| 7 | Orphaned Subcollection Write | `CREATE /visitors/vis_<missing>/savedDesigns/snap-1` | Parent `/visitors/vis_<missing>` does not exist | `PERMISSION_DENIED` |
| 8 | Cross-Visitor Ownership Spoofing | `CREATE /visitors/vis_<A>/savedDesigns/snap-1` | Path is `vis_<A>` but payload has `visitorId: "vis_<B>"` | `PERMISSION_DENIED` |
| 9 | Immutable Field Tampering | `UPDATE /visitors/vis_<A>/generations/gen-1` | Changing `createdAt` or `visitorId` on update | `PERMISSION_DENIED` |
| 10 | Oversized Array / Denial of Wallet | `CREATE /visitors/vis_<A>/generations/gen-1` | `optionsSummary` with 25 items (`> 9`) or `prompt` > 2000 chars | `PERMISSION_DENIED` |
| 11 | Value Poisoning on Allowed Update Key | `UPDATE /visitors/vis_<A>` | `affectedKeys().hasOnly(['city', 'updatedAt'])` with `city: 12345` or 500-char string | `PERMISSION_DENIED` |
| 12 | Terminal WorkOrder Tampering | `UPDATE /visitors/vis_<A>/workOrders/ord-1` | Updating a `WorkOrder` whose existing `status` is `'Completed'` or `'Cancelled'` | `PERMISSION_DENIED` |

## 3. Nursery Catalog & Vendor Store Collections Invariants

6. **Verified Admin Gate (`isCatalogAdmin()`)**:
   - `/vendorStores/{storeId}`, `/vendorStores/{storeId}/items/{itemId}`, `/scraperLogs/{logId}`, and `/scraperSettings/default` require `request.auth != null && request.auth.token.email_verified == true` AND either `request.auth.token.email == 'sateesh.kavuri@gmail.com'` or membership in `/admins/$(request.auth.uid)`.
   - Unverified email spoofing (`email_verified == false`) is strictly denied.
   - `/admins/{uid}` is read-only for the matching `uid` and never client-writable.
7. **Master Gate on Catalog Items**:
   - Every `/vendorStores/{storeId}/items/{itemId}` write verifies `exists(/databases/$(database)/documents/vendorStores/$(storeId))` and `incoming().vendorStoreId == storeId`.
   - `createdAt` is immutable on update and strictly checked against `request.time` on create; `updatedAt == request.time` on create and update.
8. **Strict Bounds & Shadow Field Rejection**:
   - All string fields, arrays (`breadcrumbs <= 30`, `features <= 40`, `benefits <= 25`, `careTips <= 25`, `faqs <= 25`, `proxyUrls <= 50`), and numbers (`price/mrp >= 0`, `minDelayMs/maxDelayMs 1000..45000`, `maxPagesPerCrawl 1..50000`) are bounded in `isValidVendorStore`, `isValidCatalogItem`, `isValidScraperLog`, and `isValidScraperSettings`.
   - `scraperLogs` are append-only (`allow update: if false;`) and `scraperSettings` is locked to doc ID `'default'` with `allow list, delete: if false;`.
9. **Collection Group Queries**:
   - Cross-store `collectionGroup('items')` list queries require `isCatalogAdmin() && resource.data.vendorStoreId is string`.

