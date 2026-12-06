import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBlockchainAuditDataset, computeSha256, createBlock, verifyBlockchain } from '../server/core/blockchain';

test('Blockchain creates linked blocks, verifies valid chain, and detects tampering', () => {
  const docHash1 = computeSha256('patient-1-mri-report-bytes');
  const genesis = createBlock({
    blockIndex: 0,
    previousHash: '0'.repeat(64),
    timestamp: '2026-11-17T08:00:00.000Z',
    txType: 'GENESIS',
    recordId: 'SYS-0',
    documentHash: computeSha256('MEDVAULT-GENESIS'),
    actorRef: 'system:init',
    metadata: '{"network":"medvault-local-fabric-sim"}',
  });

  const block1 = createBlock({
    blockIndex: 1,
    previousHash: genesis.current_hash,
    timestamp: '2026-11-17T08:05:00.000Z',
    txType: 'DOCUMENT_REGISTER',
    recordId: 'DOC-1001',
    documentHash: docHash1,
    actorRef: 'user:4',
    metadata: '{"category":"MRI"}',
  });

  const validRes = verifyBlockchain([genesis, block1]);
  assert.equal(validRes.valid, true);
  assert.equal(validRes.verifiedBlocks, 2);
  assert.equal(validRes.brokenAtBlock, null);

  // Tamper document hash in block 1 without recomputing block hash
  const tampered = [{ ...genesis }, { ...block1, document_hash: computeSha256('tampered-file') }];
  const invalidRes = verifyBlockchain(tampered);
  assert.equal(invalidRes.valid, false);
  assert.equal(invalidRes.brokenAtBlock, 1);
  assert.ok(invalidRes.errors.length > 0);
});

test('buildBlockchainAuditDataset combines created blocks and operations for admin download', () => {
  const genesis = createBlock({
    blockIndex: 0,
    previousHash: '0'.repeat(64),
    timestamp: '2026-11-17T08:00:00.000Z',
    txType: 'GENESIS',
    recordId: 'GENESIS',
    documentHash: computeSha256('MEDVAULT-GENESIS'),
    actorRef: 'system:init',
    metadata: '{"channel":"medvault-ehr-channel"}',
  });
  const block1 = createBlock({
    blockIndex: 1,
    previousHash: genesis.current_hash,
    timestamp: '2026-11-17T08:05:00.000Z',
    txType: 'DOCUMENT_REGISTER',
    recordId: 'DOC-1001',
    documentHash: computeSha256('doc-1001'),
    actorRef: 'user:4',
    metadata: '{"category":"Lab Report"}',
  });

  const dataset = buildBlockchainAuditDataset({
    blocks: [genesis, block1],
    transactions: [
      {
        tx_uid: 'TX-0-INIT',
        block_index: 0,
        tx_type: 'GENESIS',
        record_id: 'GENESIS',
        document_hash: genesis.document_hash,
        actor_ref: 'system:init',
        created_at: genesis.timestamp,
      },
      {
        tx_uid: 'TX-1-DOC',
        block_index: 1,
        tx_type: 'DOCUMENT_REGISTER',
        record_id: 'DOC-1001',
        document_hash: block1.document_hash,
        actor_ref: 'user:4',
        created_at: block1.timestamp,
      },
    ],
    operations: [
      {
        id: 10,
        created_at: '2026-11-17T08:10:00.000Z',
        actor_name: 'Ananya Krishnan',
        actor_role: 'super_admin',
        action: 'BLOCKCHAIN_CHAIN_VERIFIED',
        resource_type: 'blockchain',
        resource_id: 'blocks:2',
        status: 'success',
        details: 'All blocks verified via SHA-256 chain check',
      },
    ],
    actorLabels: {
      'system:init': 'MedVault System Genesis',
      'user:4': 'Aarav Sharma (patient)',
    },
  });

  assert.equal(dataset.verification.valid, true);
  assert.equal(dataset.createdBlocks.length, 2);
  assert.equal(dataset.createdBlocks[0].tx_uid, 'TX-1-DOC');
  assert.equal(dataset.createdBlocks[0].actor_name, 'Aarav Sharma (patient)');
  assert.equal(dataset.createdBlocks[0].integrity_status, 'Verified');
  assert.equal(dataset.operations.length, 1);
  assert.equal(dataset.operations[0].blockchain_hash, block1.current_hash);
  assert.equal(dataset.combinedTimeline.length, 3);
  assert.equal(dataset.combinedTimeline[0].entry_category, 'BLOCKCHAIN_OPERATION');
  assert.equal(dataset.combinedTimeline[1].entry_category, 'BLOCK_CREATED');
});
