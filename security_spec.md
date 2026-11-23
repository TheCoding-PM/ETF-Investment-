# CapitalGrid-ETF Firestore Security Specification

## 1. Data Invariants
1. Every document across all six collections (`funds`, `etf_instruments`, `etf_signal_runs`, `tranche_positions`, `treasury_ledger`, `partner_accounts`) must be owned by an authenticated, email-verified user (`ownerId == request.auth.uid`), and `ownerId` and `createdAt` are immutable after creation.
2. Every child record (`etf_instruments`, `etf_signal_runs`, `tranche_positions`, `treasury_ledger`, `partner_accounts`) must reference an existing parent `/funds/{fundId}` document whose `ownerId` matches `request.auth.uid`.
3. `treasury_ledger` is strictly append-only for operators: no client update or delete is permitted (except bootstrapped Admin override).
4. `tranche_positions` enforces a terminal state lock on `status == 'CLOSED_6PCT'`: once closed, a tranche cannot be reopened or modified by non-admin writes.
5. `partner_accounts` enforces a terminal state lock on `activeFlag == false`: once a partner exits, their settled account cannot be modified by non-admin writes.
6. Every document ID must pass `isValidId(id)` (`^[a-zA-Z0-9_\\-]+$`, length `<= 128`), every string has an explicit `.size()` bound, and every array (`rankedEtfs`, `groundingSources`) is size-bounded (`<= 100` / `<= 30`) with element type checks.
7. Every `allow list` rule enforces `resource.data.ownerId == request.auth.uid || isAdmin()` without calling `get()` or `exists()`.
8. Every `createdAt` / `updatedAt` timestamp must equal `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Identity Spoofing on Fund Create**: Creating `/funds/fund_1` with `ownerId: "victim_uid"` while signed in as `"attacker_uid"`.
2. **Unverified Email Write**: Creating `/funds/fund_1` with matching `ownerId`, but `request.auth.token.email_verified == false`.
3. **Admin Email Spoofing**: Reading another user's `/funds/victim_fund` using `email: "katharsuyash9@gmail.com"` with `email_verified: false`.
4. **Shadow Field Injection on Fund Create**: Creating `/funds/fund_1` with an extra undeclared field `{ isVerified: true }`.
5. **Orphaned Tranche Position**: Creating `/tranche_positions/pos_1` referencing a non-existent `fundId: "ghost_fund"` or a `fundId` owned by another user.
6. **Terminal State Violation on Closed Tranche**: Updating `/tranche_positions/pos_closed` where `existing().status == "CLOSED_6PCT"` back to `"OPEN"`.
7. **Immutable Ledger Tampering**: Updating or deleting an existing `/treasury_ledger/led_1` entry as a regular operator.
8. **Timestamp Forgery**: Creating `/treasury_ledger/led_2` with a backdated client timestamp instead of `request.time`.
9. **ID Poisoning / Oversized Document ID**: Writing to `/funds/<200-char-invalid-id!@#>` violating `isValidId()`.
10. **Denial-of-Wallet Oversized String**: Writing `/etf_signal_runs/run_1` with a 10KB `macroRegimeHeadline` exceeding `.size() <= 400`.
11. **Unbounded Array Injection**: Writing `/etf_signal_runs/run_1` with `rankedEtfs` containing 150 elements (`> 100`) or invalid element type.
12. **Blanket Query Scraping**: Listing `/partner_accounts` without filtering to `ownerId == request.auth.uid` as a non-admin user.
