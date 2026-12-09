# SAMAY Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict Owner Isolation (Zero-Trust)**: Every document under `/users/{userId}` and its subcollections (`projects`, `memories`, `reminders`, `automations`, `conversations`) is strictly private to `request.auth.uid == userId` with verified email (`request.auth.token.email_verified == true`).
2. **Master Gate Parent Existence**: Subcollection writes require the parent `/users/{userId}` profile document to exist (`exists(...)`), preventing orphaned records.
3. **Immutable Ownership & Timestamps**: `uid`, `ownerId`, and `createdAt` can never be mutated after creation; server timestamps (`request.time`) are strictly enforced on `createdAt` (create) and `updatedAt` (create & update).
4. **Bounded Sizes & Anti-Shadow Keys**: Every string has explicit `.size()` ceilings, every array has a `.size() <= MAX` ceiling and first-element type check, and every create/update strictly enforces `keys().hasOnly(...)` / `affectedKeys().hasOnly(...)`.
5. **Path ID Hardening**: All document IDs (`userId`, `projectId`, `memoryId`, `reminderId`, `automationId`, `conversationId`) match `^[a-zA-Z0-9_-]+$` and `<= 128` chars on single-doc operations.

## 2. The Dirty Dozen Adversarial Payloads (All Must Return PERMISSION_DENIED)
1. **Cross-User Read**: User B reads `/users/userA`.
2. **Cross-User Subcollection List**: User B lists `/users/userA/projects`.
3. **Unverified Email Write**: Auth token with `email_verified: false` attempts to create `/users/{uid}`.
4. **Shadow Field Injection**: Create `/users/{uid}` with extra field `{ "isAdmin": true }`.
5. **Identity Spoofing on Create**: User A creates `/users/userA/projects/p1` with `ownerId: "userB"`.
6. **Immutable Owner Tampering**: User A updates `/users/userA/projects/p1` changing `ownerId`.
7. **Immutable CreatedAt Tampering**: User A updates `/users/userA/projects/p1` changing `createdAt`.
8. **Client Timestamp Forgery**: Create project with client-supplied `createdAt: "2020-01-01T00:00:00Z"` instead of `serverTimestamp()`.
9. **Path ID Poisoning**: Create `/users/userA/projects/bad..id$$$...` exceeding 128 chars or invalid chars.
10. **Denial-of-Wallet Payload Overflow**: Create memory with `content` > 4000 chars or `tags` array > 10 entries.
11. **Value Poisoning on Update**: Update `status` on project to `"hacked_status"` (outside enum).
12. **Orphaned Subcollection Write**: Create `/users/userA/memories/m1` before `/users/userA` parent profile exists.
