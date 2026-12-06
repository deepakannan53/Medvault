import crypto from 'crypto';
import type { BlockchainBlockItem } from '../../src/types/medvault';

export function computeSha256(input: Buffer | string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export interface NewBlockInput {
  blockIndex: number;
  previousHash: string;
  timestamp: string;
  txType: string;
  recordId: string;
  documentHash: string;
  actorRef: string;
  metadata: string;
}

export function computeBlockHash(block: NewBlockInput): string {
  const payload = [
    block.blockIndex,
    block.previousHash,
    block.timestamp,
    block.txType,
    block.recordId,
    block.documentHash,
    block.actorRef,
    block.metadata,
  ].join('|');
  return computeSha256(payload);
}

export function createBlock(input: NewBlockInput): BlockchainBlockItem {
  const currentHash = computeBlockHash(input);
  return {
    block_index: input.blockIndex,
    previous_hash: input.previousHash,
    current_hash: currentHash,
    timestamp: input.timestamp,
    tx_type: input.txType,
    record_id: input.recordId,
    document_hash: input.documentHash,
    actor_ref: input.actorRef,
    metadata: input.metadata,
  };
}

export interface ChainVerificationResult {
  valid: boolean;
  totalBlocks: number;
  verifiedBlocks: number;
  brokenAtBlock: number | null;
  errors: string[];
}

export function verifyBlockchain(blocks: BlockchainBlockItem[]): ChainVerificationResult {
  if (blocks.length === 0) {
    return {
      valid: true,
      totalBlocks: 0,
      verifiedBlocks: 0,
      brokenAtBlock: null,
      errors: [],
    };
  }

  const sorted = [...blocks].sort((a, b) => a.block_index - b.block_index);
  const errors: string[] = [];
  let brokenAtBlock: number | null = null;
  let verifiedBlocks = 0;

  for (let i = 0; i < sorted.length; i++) {
    const b = sorted[i];
    const expectedHash = computeBlockHash({
      blockIndex: b.block_index,
      previousHash: b.previous_hash,
      timestamp: b.timestamp,
      txType: b.tx_type,
      recordId: b.record_id,
      documentHash: b.document_hash,
      actorRef: b.actor_ref,
      metadata: b.metadata,
    });

    let blockOk = true;

    if (b.current_hash !== expectedHash) {
      blockOk = false;
      errors.push(`Block #${b.block_index} hash mismatch (expected ${expectedHash.slice(0, 12)}..., got ${b.current_hash.slice(0, 12)}...)`);
    }

    if (i === 0) {
      if (b.previous_hash !== '0'.repeat(64)) {
        blockOk = false;
        errors.push(`Genesis block #${b.block_index} invalid previous_hash`);
      }
    } else {
      const prev = sorted[i - 1];
      if (b.previous_hash !== prev.current_hash) {
        blockOk = false;
        errors.push(`Block #${b.block_index} previous_hash link broken from block #${prev.block_index}`);
      }
    }

    if (blockOk) {
      verifiedBlocks++;
    } else if (brokenAtBlock === null) {
      brokenAtBlock = b.block_index;
    }
  }

  return {
    valid: errors.length === 0,
    totalBlocks: sorted.length,
    verifiedBlocks,
    brokenAtBlock,
    errors,
  };
}

export interface BlockchainTransactionRow {
  tx_uid: string;
  block_index: number;
  tx_type: string;
  record_id: string;
  document_hash: string;
  actor_ref: string;
  created_at: string;
}

export interface BlockchainOperationRow {
  id: number;
  created_at: string;
  actor_name: string;
  actor_role: string;
  action: string;
  resource_type: string;
  resource_id: string;
  status: string;
  details: string;
}

export interface BlockchainAuditBlockEntry {
  block_index: number;
  tx_uid: string;
  timestamp: string;
  tx_type: string;
  record_id: string;
  actor_ref: string;
  actor_name: string;
  document_hash: string;
  previous_hash: string;
  current_hash: string;
  integrity_status: 'Verified' | 'Tampered';
  metadata: string;
}

export interface BlockchainAuditTimelineEntry {
  entry_category: 'BLOCK_CREATED' | 'BLOCKCHAIN_OPERATION';
  timestamp: string;
  block_index: number | '';
  tx_uid: string;
  operation: string;
  record_id: string;
  actor: string;
  status: string;
  hash_ref: string;
  details: string;
}

export interface BlockchainOperationWithHash extends BlockchainOperationRow {
  blockchain_hash: string;
}

export function buildBlockchainAuditDataset(params: {
  blocks: BlockchainBlockItem[];
  transactions: BlockchainTransactionRow[];
  operations: BlockchainOperationRow[];
  actorLabels?: Record<string, string>;
}) {
  const sortedBlocks = [...params.blocks].sort((a, b) => a.block_index - b.block_index);
  const verification = verifyBlockchain(sortedBlocks);

  const txByBlock = new Map<number, BlockchainTransactionRow>();
  for (const tx of params.transactions) {
    txByBlock.set(tx.block_index, tx);
  }

  const brokenSet = new Set<number>();
  for (let i = 0; i < sortedBlocks.length; i++) {
    const b = sortedBlocks[i];
    const expectedHash = computeBlockHash({
      blockIndex: b.block_index,
      previousHash: b.previous_hash,
      timestamp: b.timestamp,
      txType: b.tx_type,
      recordId: b.record_id,
      documentHash: b.document_hash,
      actorRef: b.actor_ref,
      metadata: b.metadata,
    });
    const prevBroken = i === 0 ? b.previous_hash !== '0'.repeat(64) : b.previous_hash !== sortedBlocks[i - 1].current_hash;
    if (b.current_hash !== expectedHash || prevBroken) {
      brokenSet.add(b.block_index);
    }
  }

  const createdBlocks: BlockchainAuditBlockEntry[] = sortedBlocks.map((b) => {
    const tx = txByBlock.get(b.block_index);
    const actorName = params.actorLabels?.[b.actor_ref] || b.actor_ref;
    return {
      block_index: b.block_index,
      tx_uid: tx?.tx_uid || `BLK-${b.block_index}`,
      timestamp: b.timestamp,
      tx_type: b.tx_type,
      record_id: b.record_id,
      actor_ref: b.actor_ref,
      actor_name: actorName,
      document_hash: b.document_hash,
      previous_hash: b.previous_hash,
      current_hash: b.current_hash,
      integrity_status: brokenSet.has(b.block_index) ? 'Tampered' : 'Verified',
      metadata: b.metadata,
    };
  });

  const hashByRecordId = new Map<string, string>();
  const hashByBlockIndex = new Map<number, string>();
  for (const b of createdBlocks) {
    hashByRecordId.set(b.record_id, b.current_hash);
    hashByBlockIndex.set(b.block_index, b.current_hash);
  }
  const latestChainHash = createdBlocks.length > 0 ? createdBlocks[createdBlocks.length - 1].current_hash : '';

  const enrichedOperations: BlockchainOperationWithHash[] = params.operations.map((op) => {
    let resolvedHash = hashByRecordId.get(op.resource_id) || '';
    if (!resolvedHash && op.resource_id.includes(':')) {
      const [left, right] = op.resource_id.split(':');
      if (left === 'block' && Number.isFinite(Number(right))) {
        resolvedHash = hashByBlockIndex.get(Number(right)) || '';
      } else {
        resolvedHash = hashByRecordId.get(left) || hashByRecordId.get(right) || '';
      }
    }
    if (!resolvedHash && (op.resource_type === 'blockchain' || op.action.includes('BLOCKCHAIN'))) {
      resolvedHash = latestChainHash;
    }
    return {
      ...op,
      blockchain_hash: resolvedHash,
    };
  });

  const combinedTimeline: BlockchainAuditTimelineEntry[] = [
    ...createdBlocks.map((b) => ({
      entry_category: 'BLOCK_CREATED' as const,
      timestamp: b.timestamp,
      block_index: b.block_index,
      tx_uid: b.tx_uid,
      operation: b.tx_type,
      record_id: b.record_id,
      actor: b.actor_name,
      status: b.integrity_status,
      hash_ref: b.current_hash,
      details: `Block Hash: ${b.current_hash} | Prev Hash: ${b.previous_hash} | Doc SHA-256: ${b.document_hash} | ${b.metadata}`,
    })),
    ...enrichedOperations.map((op) => ({
      entry_category: 'BLOCKCHAIN_OPERATION' as const,
      timestamp: op.created_at,
      block_index: '' as const,
      tx_uid: `AUD-${op.id}`,
      operation: op.action,
      record_id: op.resource_id,
      actor: `${op.actor_name} (${op.actor_role})`,
      status: op.status,
      hash_ref: op.blockchain_hash || op.resource_type,
      details: op.details,
    })),
  ].sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  return {
    verification,
    createdBlocks: [...createdBlocks].reverse(),
    operations: enrichedOperations,
    combinedTimeline,
  };
}

