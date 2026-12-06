package main

import (
	"encoding/json"
	"fmt"
	"time"

	"github.com/hyperledger/fabric-contract-api-go/contractapi"
)

// MedVaultContract provides immutable metadata & SHA-256 document hash anchoring
// for Hyperledger Fabric migration. Raw clinical files stay off-chain.
type MedVaultContract struct {
	contractapi.Contract
}

type RecordAnchor struct {
	AnchorID    string `json:"anchorId"`
	EntityType  string `json:"entityType"`
	EntityID    string `json:"entityId"`
	SHA256Hash  string `json:"sha256Hash"`
	Action      string `json:"action"`
	ActorRole   string `json:"actorRole"`
	AnchoredAt  string `json:"anchoredAt"`
}

func (c *MedVaultContract) AnchorHash(ctx contractapi.ContractTransactionContextInterface, anchorID, entityType, entityID, sha256Hash, action, actorRole string) error {
	exists, err := ctx.GetStub().GetState(anchorID)
	if err != nil {
		return fmt.Errorf("failed to read world state: %w", err)
	}
	if exists != nil {
		return fmt.Errorf("anchor %s already exists", anchorID)
	}

	record := RecordAnchor{
		AnchorID:   anchorID,
		EntityType: entityType,
		EntityID:   entityID,
		SHA256Hash: sha256Hash,
		Action:     action,
		ActorRole:  actorRole,
		AnchoredAt: time.Now().UTC().Format(time.RFC3339),
	}

	bytes, err := json.Marshal(record)
	if err != nil {
		return err
	}
	return ctx.GetStub().PutState(anchorID, bytes)
}

func (c *MedVaultContract) ReadAnchor(ctx contractapi.ContractTransactionContextInterface, anchorID string) (*RecordAnchor, error) {
	bytes, err := ctx.GetStub().GetState(anchorID)
	if err != nil {
		return nil, fmt.Errorf("failed to read anchor %s: %w", anchorID, err)
	}
	if bytes == nil {
		return nil, fmt.Errorf("anchor %s not found", anchorID)
	}
	var record RecordAnchor
	if err := json.Unmarshal(bytes, &record); err != nil {
		return nil, err
	}
	return &record, nil
}

func main() {
	chaincode, err := contractapi.NewChaincode(&MedVaultContract{})
	if err != nil {
		panic(fmt.Sprintf("Error creating MedVault chaincode: %v", err))
	}
	if err := chaincode.Start(); err != nil {
		panic(fmt.Sprintf("Error starting MedVault chaincode: %v", err))
	}
}
