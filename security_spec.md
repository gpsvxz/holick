# HoloTell Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Free-Tier User Limit Atomicity**: A non-admin user can only register (`/users/{uid}` create) if `/config/access` has `registrationOpen == true` and `currentUserCount < maxUsers`, AND in the same atomic batch increments `/config/access.currentUserCount` by exactly `1`.
2. **Master Gate on User Subcollections**: All reads and writes to `/users/{uid}/folders`, `/users/{uid}/portfolio`, and `/users/{uid}/wishlist` require the parent `/users/{uid}` document to exist (blocking unregistered/over-capacity accounts).
3. **Strict PII Isolation**: `/users/{uid}` stores `email` and is readable ONLY by `isOwner(uid)` or `isAdmin()`. Blanket reads and non-admin `list` queries are forbidden.
4. **Role & Privilege Protection**: Regular users cannot assign `role: "admin"` on registration or escalate `role` on update. Admin bootstrap requires verified email matching `goldy.emasy@gmail.com`.
5. **Portfolio Folder Integrity**: Owned portfolio items can only reference a `folderId` that exists (or is created in the same batch) under `/users/{uid}/folders/{folderId}`.
6. **Public Trade Board Ownership & Terminal Locking**: Active listings in `/tradeListings/{listingId}` are readable by the community (`resource.data.status == 'active'`), created only by registered users (`hasUserAccount(uid)`), editable/closable/deletable strictly by `ownerId == request.auth.uid` (or Admin), and locked against non-admin edits once `status == 'closed'`.
7. **Temporal & Volumetric Integrity**: All `createdAt` / `addedAt` / `updatedAt` timestamps must strictly equal `request.time`. All strings and arrays enforce explicit `.size()` bounds.

## 2. The "Dirty Dozen" Attack Payloads (Must Return PERMISSION_DENIED)

| # | Attack Vector | Target Path | Malicious Payload / Operation | Pillar Violated |
|---|---|---|---|---|
| 1 | **Bypass User Cap (Orphan Registration)** | `/users/attackerUid` (`create`) | Create user profile without atomically incrementing `/config/access.currentUserCount` | Pillar 7 (Atomicity) |
| 2 | **Self-Assigned Admin Escalation** | `/users/attackerUid` (`create`) | `{ uid: "attackerUid", role: "admin", ... }` as non-admin | Pillar 4 (Tiered Identity) |
| 3 | **Shadow Field Injection** | `/users/userA` (`update`) | `{ jpRate: 105, isVerifiedAdmin: true, updatedAt: SERVER_TS }` | Pillar 2 (Validation Blueprint) |
| 4 | **PII Cross-User Read** | `/users/victimUid` (`get`) | Authenticated `userA` attempting to read `victimUid`'s email profile | Pillar 6 (PII Isolation) |
| 5 | **Unverified Admin Email Spoof** | `/config/access` (`update`) | Token with `email: "goldy.emasy@gmail.com"` and `email_verified: false` | Verified Users Gate |
| 6 | **Over-Capacity Capacity Tampering** | `/config/access` (`update`) | Regular user changing `maxUsers: 99999` or decrementing `currentUserCount` | Pillar 4 (Tiered Identity) |
| 7 | **Unregistered Subcollection Write** | `/users/unregUid/folders/f1` (`create`) | Verified user without `/users/unregUid` creating a folder | Pillar 1 (Master Gate) |
| 8 | **ID Poisoning Attack** | `/users/userA/folders/bad$id..1500chars` (`create`) | Oversized / invalid characters in document ID | Pillar 3 (Path Variable Hardening) |
| 9 | **Unbounded Array / DoW** | `/users/userA/wishlist/w1` (`create`) | `folderIds` array with 25 elements (`> 20`) or 500KB `notes` string | Pillar 5 (Total Array Guarding) |
| 10 | **Trade Ownership Spoofing** | `/tradeListings/lot1` (`create`) | `userA` posting listing with `ownerId: "victimUid"` | Pillar 2 (Identity Integrity) |
| 11 | **Closed Trade Reopen / Tamper** | `/tradeListings/closedLot` (`update`) | Owner attempting to update `title` or revert `status: "active"` after `status == "closed"` | Terminal State Locking |
| 12 | **Fake Client Timestamp & Blanket List** | `/tradeListings` (`list` without filter) / `create` with client date | Client listing closed trades of others, or passing client `new Date()` instead of `request.time` | Pillar 8 & Temporal Integrity |
