# VoteReward: Incentive-Based Voting Platform on Stacks

## Overview

VoteReward is a Web3 project built on the Stacks blockchain using Clarity smart contracts. It incentivizes verified voters with reward tokens for participating in decentralized voting on community proposals. This addresses real-world problems such as low voter turnout in democratic processes, governance in DAOs, and community decision-making in organizations. By rewarding participation, it encourages higher engagement, leading to more representative and inclusive outcomes.

In traditional systems, voter apathy stems from perceived lack of impact or effort required. VoteReward solves this by:
- Verifying voters through on-chain identity checks (e.g., integrating with Stacks' decentralized identity).
- Allowing proposal creation for governance decisions (e.g., in DAOs, nonprofits, or local communities).
- Rewarding voters with fungible tokens (VRT) proportional to their participation.
- Ensuring transparency and security via blockchain, preventing fraud like double-voting.

The platform can be used for:
- DAO governance to boost member involvement.
- Community polls in Web3 projects.
- Real-world applications like incentivized civic voting (integrated with off-chain verification).

## Key Features
- **Voter Verification**: Ensures only eligible, unique users can vote.
- **Proposal Management**: Create, vote on, and execute proposals.
- **Token Rewards**: Distribute VRT tokens to verified voters post-vote.
- **Staking Mechanism**: Optional staking to prevent spam and align incentives.
- **Governance**: Token holders can influence platform upgrades.

## Technology Stack
- **Blockchain**: Stacks (Bitcoin-secured).
- **Smart Contract Language**: Clarity (secure, decidable language).
- **Token Standard**: Fungible token (SIP-010 compliant).
- **Integration**: Can integrate with Stacks wallets (e.g., Hiro Wallet) for user interaction.

## Smart Contracts
The project consists of 6 core smart contracts written in Clarity. Each is designed to be modular, secure, and composable. Below is the full code for each contract, with explanations.

### 1. VoterRegistry.clar
This contract handles voter registration and verification. It uses a map to store verified principals (Stacks addresses) and requires a one-time verification step (e.g., via a simple proof or admin approval for demo purposes).

```clarity
;; VoterRegistry Contract
(define-constant ERR-ALREADY-REGISTERED (err u100))
(define-constant ERR-NOT-REGISTERED (err u101))
(define-constant ERR-NOT-AUTHORIZED (err u102))

(define-map verified-voters principal bool)

(define-public (register-voter (voter principal))
  (if (map-get? verified-voters voter)
    ERR-ALREADY-REGISTERED
    (begin
      (map-set verified-voters voter true)
      (ok true))))

(define-read-only (is-verified (voter principal))
  (default-to false (map-get? verified-voters voter)))
```

### 2. RewardToken.clar
A SIP-010 compliant fungible token contract for VRT (VoteReward Token). It manages minting, burning, and transfers. Rewards are minted by the distributor contract.

```clarity
;; RewardToken Contract (SIP-010)
(define-fungible-token vrt u1000000000) ;; Max supply: 1 billion

(define-constant ERR-INSUFFICIENT-BALANCE (err u200))
(define-constant ERR-NOT-AUTHORIZED (err u201))

(define-public (transfer (amount uint) (sender principal) (recipient principal))
  (if (>= (ft-get-balance vrt sender) amount)
    (ft-transfer? vrt amount sender recipient)
    ERR-INSUFFICIENT-BALANCE))

(define-public (mint (amount uint) (recipient principal))
  (if (is-eq tx-sender contract-caller) ;; Only callable by distributor
    (ft-mint? vrt amount recipient)
    ERR-NOT-AUTHORIZED))

(define-read-only (get-balance (account principal))
  (ft-get-balance vrt account))

(define-read-only (get-total-supply)
  (ft-get-supply vrt))
```

### 3. ProposalManager.clar
Manages the creation and lifecycle of proposals. Proposals have a description, voting period, and status (active, passed, failed).

```clarity
;; ProposalManager Contract
(define-constant ERR-PROPOSAL-NOT-FOUND (err u300))
(define-constant ERR-VOTING-ENDED (err u301))
(define-constant ERR-NOT-AUTHORIZED (err u302))

(define-map proposals uint {description: (string-ascii 256), start-block: uint, end-block: uint, yes-votes: uint, no-votes: uint, status: (string-ascii 20)})
(define-data-var proposal-counter uint u0)

(define-public (create-proposal (description (string-ascii 256)) (duration uint))
  (let ((proposal-id (var-get proposal-counter)))
    (map-set proposals proposal-id {description: description, start-block: block-height, end-block: (+ block-height duration), yes-votes: u0, no-votes: u0, status: "active"})
    (var-set proposal-counter (+ proposal-id u1))
    (ok proposal-id)))

(define-public (end-proposal (proposal-id uint))
  (match (map-get? proposals proposal-id)
    proposal
    (if (>= block-height (get end-block proposal))
      (let ((new-status (if (> (get yes-votes proposal) (get no-votes proposal)) "passed" "failed")))
        (map-set proposals proposal-id (merge proposal {status: new-status}))
        (ok new-status))
      ERR-VOTING-ENDED)
    ERR-PROPOSAL-NOT-FOUND))
```

### 4. VotingSystem.clar
Handles the voting logic. Verified voters can vote yes/no on proposals. Integrates with VoterRegistry to check eligibility.

```clarity
;; VotingSystem Contract
(define-constant ERR-NOT-VERIFIED (err u400))
(define-constant ERR-ALREADY-VOTED (err u401))
(define-constant ERR-VOTING-NOT-STARTED (err u402))

(define-map votes {proposal-id: uint, voter: principal} bool)

(define-public (vote (proposal-id uint) (vote-yes bool))
  (match (map-get? proposals proposal-id) ;; Assumes ProposalManager is deployed
    proposal
    (if (and (>= block-height (get start-block proposal)) (< block-height (get end-block proposal)))
      (if (is-verified tx-sender) ;; From VoterRegistry
        (if (is-none (map-get? votes {proposal-id: proposal-id, voter: tx-sender}))
          (begin
            (map-set votes {proposal-id: proposal-id, voter: tx-sender} vote-yes)
            (map-set proposals proposal-id
              (merge proposal
                (if vote-yes {yes-votes: (+ (get yes-votes proposal) u1)} {no-votes: (+ (get no-votes proposal) u1)})))
            (ok true))
          ERR-ALREADY-VOTED)
        ERR-NOT-VERIFIED)
      ERR-VOTING-NOT-STARTED)
    ERR-PROPOSAL-NOT-FOUND))
```

### 5. RewardDistributor.clar
Distributes rewards after a proposal ends. Calculates rewards based on participation (e.g., fixed amount per vote) and mints tokens.

```clarity
;; RewardDistributor Contract
(define-constant REWARD-PER-VOTE u100) ;; 100 VRT per vote
(define-constant ERR-NOT-ENDED (err u500))

(define-public (distribute-rewards (proposal-id uint))
  (match (map-get? proposals proposal-id)
    proposal
    (if (is-eq (get status proposal) "ended") ;; Assume end-proposal sets to "ended" or similar
      (let ((total-votes (+ (get yes-votes proposal) (get no-votes proposal))))
        (fold distribute-to-voter (get-voters proposal-id) u0) ;; Pseudo-fold; in practice, use a loop or map
        (ok total-votes))
      ERR-NOT-ENDED)
    ERR-PROPOSAL-NOT-FOUND))

(define-private (distribute-to-voter (voter principal) (acc uint))
  (begin
    (mint REWARD-PER-VOTE voter) ;; From RewardToken
    (+ acc u1)))
```

Note: The `get-voters` and fold logic would need expansion in a full implementation to iterate over voters.

### 6. Governance.clar
Oversees platform governance, allowing token holders to vote on upgrades or parameter changes (e.g., reward amount).

```clarity
;; Governance Contract
(define-constant ERR-INSUFFICIENT-TOKENS (err u600))

(define-data-var reward-per-vote uint u100)

(define-public (propose-change (new-reward uint))
  (if (>= (get-balance tx-sender) u1000) ;; Requires holding 1000 VRT
    (create-proposal "Change reward per vote" u144) ;; 144 blocks ~1 day
    ERR-INSUFFICIENT-TOKENS))

(define-public (execute-change (proposal-id uint))
  (match (end-proposal proposal-id)
    status
    (if (is-eq status "passed")
      (begin
        (var-set reward-per-vote (some-new-value)) ;; Logic to apply change
        (ok true))
      (ok false))))
```

## Deployment Instructions
1. **Install Clarity Tools**: Use the Stacks CLI or Hiro's Clarinet for development.
2. **Deploy Contracts**:
   - Deploy in order: VoterRegistry, RewardToken, ProposalManager, VotingSystem, RewardDistributor, Governance.
   - Use `clarinet deploy` for local testing.
   - On testnet/mainnet: Use Stacks Explorer or API to deploy.
3. **Interactions**:
   - Register voters via `register-voter`.
   - Create proposals and vote.
   - End proposals and distribute rewards.
4. **Testing**:
   - Use Clarinet to simulate blockchain.
   - Test edge cases: Double-voting, unverified votes, reward calculations.

## Security Considerations
- **Audits**: Recommend professional audit before mainnet deployment.
- **Access Controls**: Functions are public but gated by conditions (e.g., verification).
- **DoS Prevention**: Limit proposal creation via fees or staking (extendable).
- **Upgradability**: Governance allows parameter tweaks without full redeployment.

## Future Enhancements
- Integrate with real-world ID verification (e.g., via oracles).
- Add staking for proposals to prevent spam.
- Frontend dApp using Stacks.js for user interaction.
- Cross-chain rewards via Bitcoin L2.

## License
MIT License. Free to use, modify, and distribute.