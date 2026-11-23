/**
 * Phase 0 Payload-First Security Test Suite for CapitalGrid-ETF Firestore Rules.
 * Verifies all 12 Dirty Dozen adversarial payloads are rejected (PERMISSION_DENIED)
 * when evaluated against firestore.rules in the Firebase Emulator Suite.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  collection: string;
  operation: 'create' | 'update' | 'delete' | 'get' | 'list';
  expected: 'PERMISSION_DENIED';
  auth: { uid: string; email: string; email_verified: boolean } | null;
  docId?: string;
  payload?: Record<string, unknown>;
  reason: string;
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Identity Spoofing on Fund Create',
    collection: 'funds',
    operation: 'create',
    docId: 'fund_spoof',
    auth: { uid: 'attacker_uid', email: 'attacker@example.com', email_verified: true },
    payload: { ownerId: 'victim_uid', name: 'Spoofed Fund' },
    expected: 'PERMISSION_DENIED',
    reason: 'incoming().ownerId must strictly equal request.auth.uid',
  },
  {
    id: 2,
    name: 'Unverified Email Write',
    collection: 'funds',
    operation: 'create',
    docId: 'fund_unverified',
    auth: { uid: 'u1', email: 'u1@example.com', email_verified: false },
    payload: { ownerId: 'u1', name: 'Unverified Fund' },
    expected: 'PERMISSION_DENIED',
    reason: 'isVerifiedUser() requires request.auth.token.email_verified == true',
  },
  {
    id: 3,
    name: 'Admin Email Spoofing without Verification',
    collection: 'funds',
    operation: 'get',
    docId: 'victim_fund',
    auth: { uid: 'spoof_uid', email: 'katharsuyash9@gmail.com', email_verified: false },
    expected: 'PERMISSION_DENIED',
    reason: 'isAdmin() requires both matching email and email_verified == true',
  },
  {
    id: 4,
    name: 'Shadow Field Injection on Fund Create',
    collection: 'funds',
    operation: 'create',
    docId: 'fund_shadow',
    auth: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    payload: { ownerId: 'u1', name: 'Shadow', ghostField: true },
    expected: 'PERMISSION_DENIED',
    reason: 'data.keys().hasOnly(...) rejects undeclared fields',
  },
  {
    id: 5,
    name: 'Orphaned Tranche Position',
    collection: 'tranche_positions',
    operation: 'create',
    docId: 'pos_orphan',
    auth: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    payload: { fundId: 'nonexistent_fund', ownerId: 'u1', symbol: 'NIFTYBEES' },
    expected: 'PERMISSION_DENIED',
    reason: 'ownsParentFund(fundId) requires existing parent /funds/{fundId} owned by caller',
  },
  {
    id: 6,
    name: 'Terminal State Violation on Closed Tranche',
    collection: 'tranche_positions',
    operation: 'update',
    docId: 'pos_closed',
    auth: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    payload: { status: 'OPEN' },
    expected: 'PERMISSION_DENIED',
    reason: 'existing().status == OPEN required for operator updates',
  },
  {
    id: 7,
    name: 'Immutable Ledger Tampering',
    collection: 'treasury_ledger',
    operation: 'update',
    docId: 'led_1',
    auth: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    payload: { notes: 'Altered audit record' },
    expected: 'PERMISSION_DENIED',
    reason: 'treasury_ledger is append-only; non-admin updates/deletes denied',
  },
  {
    id: 8,
    name: 'Client Timestamp Forgery',
    collection: 'treasury_ledger',
    operation: 'create',
    docId: 'led_backdated',
    auth: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    payload: { createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
    reason: 'incoming().createdAt == request.time strictly enforced',
  },
  {
    id: 9,
    name: 'ID Poisoning via Oversized/Invalid Document ID',
    collection: 'funds',
    operation: 'create',
    docId: 'invalid!@#'.repeat(20),
    auth: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    payload: { ownerId: 'u1' },
    expected: 'PERMISSION_DENIED',
    reason: 'isValidId(fundId) blocks invalid chars and length > 128',
  },
  {
    id: 10,
    name: 'Oversized Headline Denial of Wallet',
    collection: 'etf_signal_runs',
    operation: 'create',
    docId: 'run_big',
    auth: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    payload: { macroRegimeHeadline: 'A'.repeat(2000) },
    expected: 'PERMISSION_DENIED',
    reason: 'macroRegimeHeadline.size() <= 400 enforced',
  },
  {
    id: 11,
    name: 'Unbounded Array Injection',
    collection: 'etf_signal_runs',
    operation: 'create',
    docId: 'run_array_overflow',
    auth: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    payload: { rankedEtfs: Array.from({ length: 150 }, () => ({})) },
    expected: 'PERMISSION_DENIED',
    reason: 'rankedEtfs.size() <= 100 enforced',
  },
  {
    id: 12,
    name: 'Blanket Query Scraping on Partner Accounts',
    collection: 'partner_accounts',
    operation: 'list',
    auth: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
    reason: 'allow list requires resource.data.ownerId == request.auth.uid',
  },
];
