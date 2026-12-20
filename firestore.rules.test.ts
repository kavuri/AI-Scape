/**
 * Phase 0 Payload-First Security TDD Spec & Static Rule Assertion Suite
 * Verifies the 12 "Dirty Dozen" adversarial payloads and schema boundaries
 * against firestore.rules and firebase-blueprint.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const rulesPath = path.resolve(
  process.cwd(),
  fs.existsSync(path.resolve(process.cwd(), 'firestore.rules'))
    ? 'firestore.rules'
    : 'DRAFT_firestore.rules'
);
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');

const rules = fs.readFileSync(rulesPath, 'utf8');
const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8')) as {
  entities: Record<string, { properties: Record<string, { maxLength?: number; pattern?: string }> }>;
  firestore: Record<string, unknown>;
};

const VALID_VISITOR_ID = 'vis_0123456789abcdef0123456789abcdef0123';

export const DIRTY_DOZEN_PAYLOADS = [
  {
    id: 1,
    name: 'Visitor Enumeration / PII Scraping',
    operation: 'LIST /visitors',
    expected: 'PERMISSION_DENIED',
    verify: () => assert.match(rules, /match \/visitors\/\{visitorId\}[\s\S]*?allow list:\s*if false;/),
  },
  {
    id: 2,
    name: 'Weak / Guessable Visitor ID Poisoning',
    operation: 'CREATE /visitors/user-1',
    payload: { visitorId: 'user-1' },
    expected: 'PERMISSION_DENIED',
    verify: () => {
      assert.match(rules, /function isValidVisitorId\(id\)/);
      assert.ok(!/^vis_[a-f0-9]{36}$/.test('user-1'));
      assert.ok(/^vis_[a-f0-9]{36}$/.test(VALID_VISITOR_ID));
    },
  },
  {
    id: 3,
    name: 'Shadow Field Injection',
    operation: `CREATE /visitors/${VALID_VISITOR_ID}`,
    payload: { visitorId: VALID_VISITOR_ID, isAdmin: true, role: 'superadmin' },
    expected: 'PERMISSION_DENIED',
    verify: () => assert.match(rules, /isValidVisitorProfile\(data\)[\s\S]*?data\.keys\(\)\.hasOnly\(/),
  },
  {
    id: 4,
    name: 'Spoofed userId on Anonymous Create',
    operation: `CREATE /visitors/${VALID_VISITOR_ID}`,
    payload: { visitorId: VALID_VISITOR_ID, userId: 'victim-uid' },
    expected: 'PERMISSION_DENIED',
    verify: () =>
      assert.match(
        rules,
        /function isValidUserIdField\(data\)[\s\S]*?isVerifiedUser\(\)[\s\S]*?data\.userId == request\.auth\.uid/
      ),
  },
  {
    id: 5,
    name: 'Hijacking Claimed Account',
    operation: `GET / UPDATE /visitors/${VALID_VISITOR_ID}`,
    payload: { existingUserId: 'uid-A', callerUid: 'uid-B' },
    expected: 'PERMISSION_DENIED',
    verify: () =>
      assert.match(
        rules,
        /function canAccessVisitorData\(visitorData\)[\s\S]*?isVerifiedUser\(\) && visitorData\.userId == request\.auth\.uid/
      ),
  },
  {
    id: 6,
    name: 'Client Timestamp Forgery',
    operation: `CREATE /visitors/${VALID_VISITOR_ID}`,
    payload: { createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
    verify: () => {
      assert.match(rules, /incoming\(\)\.createdAt == request\.time/);
      assert.match(rules, /incoming\(\)\.updatedAt == request\.time/);
    },
  },
  {
    id: 7,
    name: 'Orphaned Subcollection Write',
    operation: 'CREATE /visitors/vis_ffffffffffffffffffffffffffffffffffff/savedDesigns/snap-1',
    expected: 'PERMISSION_DENIED',
    verify: () =>
      assert.match(
        rules,
        /function canAccessParentVisitor\(visitorId\)[\s\S]*?exists\(\/databases\/\$\(database\)\/documents\/visitors\/\$\(visitorId\)\)/
      ),
  },
  {
    id: 8,
    name: 'Cross-Visitor Ownership Spoofing',
    operation: `CREATE /visitors/${VALID_VISITOR_ID}/savedDesigns/snap-1`,
    payload: { visitorId: 'vis_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' },
    expected: 'PERMISSION_DENIED',
    verify: () => assert.match(rules, /match \/savedDesigns\/\{designId\}[\s\S]*?incoming\(\)\.visitorId == visitorId/),
  },
  {
    id: 9,
    name: 'Immutable Field Tampering',
    operation: `UPDATE /visitors/${VALID_VISITOR_ID}/generations/gen-1`,
    payload: { visitorId: 'vis_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', createdAt: '2025-01-01' },
    expected: 'PERMISSION_DENIED',
    verify: () => {
      assert.match(rules, /incoming\(\)\.visitorId == existing\(\)\.visitorId/);
      assert.match(rules, /incoming\(\)\.createdAt == existing\(\)\.createdAt/);
    },
  },
  {
    id: 10,
    name: 'Oversized Array / Denial of Wallet',
    operation: `CREATE /visitors/${VALID_VISITOR_ID}/generations/gen-1`,
    payload: { optionsSummary: new Array(25).fill({}), prompt: 'x'.repeat(3000) },
    expected: 'PERMISSION_DENIED',
    verify: () => {
      assert.match(rules, /data\.optionsSummary is list && data\.optionsSummary\.size\(\) <= 9/);
      assert.match(rules, /data\.prompt is string && data\.prompt\.size\(\) <= 2000/);
      assert.equal(blueprint.entities.DesignGeneration.properties.prompt.maxLength, 2000);
    },
  },
  {
    id: 11,
    name: 'Value Poisoning on Allowed Update Key',
    operation: `UPDATE /visitors/${VALID_VISITOR_ID}`,
    payload: { city: 12345 },
    expected: 'PERMISSION_DENIED',
    verify: () =>
      assert.match(rules, /allow update:\s*if isValidVisitorProfile\(incoming\(\)\)/),
  },
  {
    id: 12,
    name: 'Terminal WorkOrder Tampering',
    operation: `UPDATE /visitors/${VALID_VISITOR_ID}/workOrders/ord-1`,
    payload: { existingStatus: 'Completed', status: 'Site Visit Scheduled' },
    expected: 'PERMISSION_DENIED',
    verify: () =>
      assert.match(
        rules,
        /existing\(\)\.status != 'Completed' &&[\s\S]*?existing\(\)\.status != 'Cancelled'/
      ),
  },
];

// Verify global default-deny catch-all and every blueprint collection has a match block
assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write:\s*if false;\s*\}/);
for (const collectionPath of Object.keys(blueprint.firestore)) {
  const leafSegment = collectionPath.split('/').slice(-2).join('/');
  assert.ok(
    rules.includes(`match /${leafSegment}`),
    `Missing match block for blueprint path ${collectionPath}`
  );
}

for (const testCase of DIRTY_DOZEN_PAYLOADS) {
  testCase.verify();
}

// Verify accountProfiles blocks client role/phone tampering
assert.match(rules, /match \/accountProfiles\/\{accountId\}[\s\S]*?incoming\(\)\.role == existing\(\)\.role/);
assert.match(rules, /match \/accountProfiles\/\{accountId\}[\s\S]*?incoming\(\)\.phone == existing\(\)\.phone/);
assert.match(rules, /function isValidWhatsAppMessage\(data\)[\s\S]*?data\.body is string && data\.body\.size\(\) >= 1 && data\.body\.size\(\) <= 2000/);
assert.match(rules, /match \/whatsappMessages\/\{messageId\}[\s\S]*?isValidWhatsAppMessage\(incoming\(\)\)/);

console.log(`All ${DIRTY_DOZEN_PAYLOADS.length} Dirty Dozen + persona/WhatsApp security assertions passed against ${path.basename(rulesPath)}.`);
