// Demo credentials shared by contracts/scripts/seed.js (creates them) and tools/smoke.mjs (checks them).
//
// Defined ONCE so the two can never drift apart: the document text below is hashed on-chain, so any
// difference between the seeder and the checker would make the smoke test fail.

// Mirrors the Status enum in contracts/contracts/SourcifyRegistry.sol.
const STATUS = Object.freeze({ NotFound: 0, Valid: 1, Revoked: 2, Expired: 3 });

const DOCUMENT_HEADING = "DEMO CERTIFICATE";

// `revoke: true` makes the seeder revoke that credential right after issuing it.
const DEMO_CREDENTIALS = Object.freeze([
  Object.freeze({
    name: "Amara Okafor",
    type: "Master of Science",
    program: "MSc Data Science · Distinction",
    date: "2026-09-18",
  }),
  Object.freeze({
    name: "Luis Moreno",
    type: "Research Fellowship",
    program: "Research Fellowship · Applied Cryptography",
    date: "2026-09-18",
  }),
  Object.freeze({
    name: "Marcus Reed",
    type: "Safety Certification",
    program: "Laboratory Safety Certification",
    date: "2026-09-17",
    revoke: true,
  }),
]);

// Deterministic document text: the same seed index always produces the same document hash,
// so seeding a mode repeatedly never creates duplicates.
const demoDocumentText = (credential, index) =>
  [DOCUMENT_HEADING, credential.name, credential.program, credential.date, `seed-${index}`].join("\n");

// Status the registry should report once seeding has finished.
const expectedStatus = (credential) => (credential.revoke ? STATUS.Revoked : STATUS.Valid);

module.exports = { STATUS, DEMO_CREDENTIALS, demoDocumentText, expectedStatus };
