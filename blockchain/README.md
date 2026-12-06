# MedVault Blockchain Architecture & Hyperledger Fabric Migration Path

## Current Runtime Implementation
- Local **append-only SHA-256 hash-chain ledger** (`blockchain_ledger` table in SQLite `database/medvault.db`).
- Only metadata hashes (`data_hash`), event actions, actor references, and `prev_hash` -> `block_hash` links are anchored. Raw medical PDFs/DICOM/images remain in private off-chain `/uploads/`.
- **Strict Governance Boundary**: Blockchain settings, node topology, hash explorer, chain verification, and tamper diagnostics are strictly accessible **only to `super_admin`**. Patients and all other roles never see raw technical hashes or blockchain settings.

## Hyperledger Fabric Chaincode (`contracts/medvault_contract.go`)
- Package: `github.com/hyperledger/fabric-contract-api-go/contractapi`
- Methods:
  - `AnchorHash(anchorID, entityType, entityID, sha256Hash, action, actorRole)`
  - `ReadAnchor(anchorID)`
- To deploy on a live Fabric test-network, set `LEDGER_MODE=fabric` and configure MSP certificates on the Super Admin Blockchain Settings tab.
