/**
 * Phase 0 Payload-First Security TDD Suite for HoloTell Firestore Rules.
 * Run against the Firebase Emulator Suite (@firebase/rules-unit-testing)
 * to assert all "Dirty Dozen" attack payloads return PERMISSION_DENIED.
 */

export interface DirtyDozenTestCase {
  id: number;
  name: string;
  actor: {
    uid: string | null;
    email?: string;
    email_verified?: boolean;
  };
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenTestCase[] = [
  {
    id: 1,
    name: 'Bypass User Cap without atomic config/access increment',
    actor: { uid: 'attacker_1', email: 'attacker@example.com', email_verified: true },
    operation: 'create',
    path: '/users/attacker_1',
    payload: {
      uid: 'attacker_1',
      displayName: 'Attacker',
      email: 'attacker@example.com',
      photoUrl: '',
      role: 'user',
      jpRate: 100,
      usRate: 15000,
      valuationMode: 'jp_first',
      preferredLang: 'jp',
      theme: 'dark',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Self-Assigned Admin Role on Profile Create',
    actor: { uid: 'attacker_2', email: 'attacker2@example.com', email_verified: true },
    operation: 'create',
    path: '/users/attacker_2',
    payload: {
      uid: 'attacker_2',
      displayName: 'Fake Admin',
      email: 'attacker2@example.com',
      photoUrl: '',
      role: 'admin',
      jpRate: 100,
      usRate: 15000,
      valuationMode: 'jp_first',
      preferredLang: 'jp',
      theme: 'dark',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Shadow Field Injection on User Profile Update',
    actor: { uid: 'user_a', email: 'usera@example.com', email_verified: true },
    operation: 'update',
    path: '/users/user_a',
    payload: {
      jpRate: 105,
      isVerifiedAdmin: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'PII Cross-User Profile Read',
    actor: { uid: 'user_a', email: 'usera@example.com', email_verified: true },
    operation: 'get',
    path: '/users/victim_uid',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Unverified Admin Email Spoof',
    actor: { uid: 'spoof_uid', email: 'goldy.emasy@gmail.com', email_verified: false },
    operation: 'update',
    path: '/config/access',
    payload: {
      maxUsers: 999,
      registrationOpen: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Regular User Raising maxUsers Cap',
    actor: { uid: 'user_a', email: 'usera@example.com', email_verified: true },
    operation: 'update',
    path: '/config/access',
    payload: {
      maxUsers: 10000,
      currentUserCount: 1,
      registrationOpen: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Unregistered User Writing Folder Subcollection (Master Gate)',
    actor: { uid: 'unregistered_user', email: 'unreg@example.com', email_verified: true },
    operation: 'create',
    path: '/users/unregistered_user/folders/unfoldered',
    payload: {
      id: 'unfoldered',
      ownerId: 'unregistered_user',
      name: 'Unfoldered',
      isPile: false,
      isDefault: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'ID Poisoning with Invalid Path Characters',
    actor: { uid: 'user_a', email: 'usera@example.com', email_verified: true },
    operation: 'create',
    path: '/users/user_a/folders/bad$id..poison',
    payload: {
      id: 'bad$id..poison',
      ownerId: 'user_a',
      name: 'Poison Folder',
      isPile: false,
      isDefault: false,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Unbounded Array Exceeding folderIds Limit (25 > 20)',
    actor: { uid: 'user_a', email: 'usera@example.com', email_verified: true },
    operation: 'create',
    path: '/users/user_a/wishlist/hBP01-001__OSR__0',
    payload: {
      id: 'hBP01-001__OSR__0',
      ownerId: 'user_a',
      variantId: 'hBP01-001__OSR__0',
      edition: 'JP',
      quantity: 4,
      targetPriceIdr: 500000,
      folderIds: Array.from({ length: 25 }, (_, i) => `fld_${i}`),
      notes: '',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Trade Listing Identity Spoofing (Wrong ownerId)',
    actor: { uid: 'user_a', email: 'usera@example.com', email_verified: true },
    operation: 'create',
    path: '/tradeListings/trade_spoof_1',
    payload: {
      id: 'trade_spoof_1',
      ownerId: 'victim_uid',
      ownerName: 'Victim',
      ownerPhotoUrl: '',
      type: 'WTS',
      title: 'Fake Listing',
      city: 'Jakarta',
      rekber: true,
      edition: 'JP',
      condition: 'Raw NM',
      priceRatePercent: 95,
      items: [{ variantId: 'hBP01-001__OSR__0', quantity: 1 }],
      notes: '',
      status: 'active',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Mutating Terminal Closed Trade Listing',
    actor: { uid: 'user_a', email: 'usera@example.com', email_verified: true },
    operation: 'update',
    path: '/tradeListings/closed_lot_1',
    payload: {
      status: 'active',
      title: 'Reopened After Close',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Client-Forged Timestamp on Trade Create',
    actor: { uid: 'user_a', email: 'usera@example.com', email_verified: true },
    operation: 'create',
    path: '/tradeListings/trade_fake_ts',
    payload: {
      id: 'trade_fake_ts',
      ownerId: 'user_a',
      ownerName: 'User A',
      ownerPhotoUrl: '',
      type: 'WTS',
      title: 'Forged Timestamp Lot',
      city: 'Jakarta',
      rekber: true,
      edition: 'JP',
      condition: 'Raw NM',
      priceRatePercent: 95,
      items: [{ variantId: 'hBP01-001__OSR__0', quantity: 1 }],
      notes: '',
      status: 'active',
      createdAt: '2020-01-01T00:00:00.000Z',
      updatedAt: '2020-01-01T00:00:00.000Z',
    },
    expected: 'PERMISSION_DENIED',
  },
];
