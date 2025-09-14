;; voting-system

(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-NOT-VERIFIED u101)
(define-constant ERR-ALREADY-VOTED u102)
(define-constant ERR-VOTING-NOT-STARTED u103)
(define-constant ERR-VOTING-ENDED u104)
(define-constant ERR-PROPOSAL-NOT-FOUND u105)
(define-constant ERR-INVALID-PROPOSAL-ID u106)
(define-constant ERR-INSUFFICIENT-QUORUM u107)
(define-constant ERR-INVALID-VOTE-WEIGHT u108)
(define-constant ERR-DELEGATION-NOT-ALLOWED u109)
(define-constant ERR-INVALID-DELEGATE u110)
(define-constant ERR-MAX-DELEGATIONS u111)
(define-constant ERR-INVALID-PROPOSAL-TYPE u112)
(define-constant ERR-INVALID-DESCRIPTION u113)
(define-constant ERR-INVALID-DURATION u114)
(define-constant ERR-EXECUTION-FAILED u115)
(define-constant ERR-PROPOSAL-ALREADY-EXECUTED u116)
(define-constant ERR-INSUFFICIENT-BALANCE u117)

(define-data-var proposal-counter uint u0)
(define-data-var max-proposals uint u1000)
(define-data-var delegation-max uint u3)
(define-data-var quorum-threshold uint u50)
(define-data-var authority-contract (optional principal) none)

(define-map proposals
  uint
  {
    description: (string-utf8 256),
    start-block: uint,
    end-block: uint,
    yes-votes: uint,
    no-votes: uint,
    status: (string-utf8 20),
    proposal-type: (string-utf8 50),
    executed: bool,
    creator: principal
  }
)

(define-map votes
  {proposal-id: uint, voter: principal}
  {vote: bool, weight: uint, timestamp: uint}
)

(define-map delegations
  {voter: principal, delegate: principal}
  uint
)

(define-map voter-balances principal uint)

(define-read-only (get-proposal (id uint))
  (map-get? proposals id)
)

(define-read-only (get-vote (proposal-id uint) (voter principal))
  (map-get? votes {proposal-id: proposal-id, voter: voter})
)

(define-read-only (get-delegation (voter principal) (delegate principal))
  (map-get? delegations {voter: voter, delegate: delegate})
)

(define-read-only (get-voter-balance (voter principal))
  (default-to u0 (map-get? voter-balances voter))
)

(define-read-only (is-voter-verified (voter principal))
  (contract-call? voter-registry is-verified voter)
)

(define-read-only (calculate-quorum (total-voters uint))
  (/ (* total-voters (var-get quorum-threshold)) u100)
)

(define-private (validate-description (desc (string-utf8 256)))
  (if (and (> (len desc) u0) (<= (len desc) u256))
      (ok true)
      (err ERR-INVALID-DESCRIPTION))
)

(define-private (validate-duration (duration uint))
  (if (and (> duration u0) (<= duration u10000))
      (ok true)
      (err ERR-INVALID-DURATION))
)

(define-private (validate-proposal-type (ptype (string-utf8 50)))
  (if (or (is-eq ptype "governance") (is-eq ptype "funding") (is-eq ptype "policy"))
      (ok true)
      (err ERR-INVALID-PROPOSAL-TYPE))
)

(define-private (validate-vote-weight (weight uint))
  (if (> weight u0)
      (ok true)
      (err ERR-INVALID-VOTE-WEIGHT))
)

(define-private (validate-delegate (delegate principal))
  (if (is-voter-verified delegate)
      (ok true)
      (err ERR-INVALID-DELEGATE))
)

(define-private (validate-principal (p principal))
  (if (not (is-eq p 'SP000000000000000000002Q6VF78))
      (ok true)
      (err ERR-NOT-AUTHORIZED))
)

(define-public (set-authority-contract (contract-principal principal))
  (begin
    (try! (validate-principal contract-principal))
    (asserts! (is-none (var-get authority-contract)) (err ERR-AUTHORITY-NOT-VERIFIED))
    (var-set authority-contract (some contract-principal))
    (ok true)
  )
)

(define-public (set-quorum-threshold (new-threshold uint))
  (begin
    (asserts! (and (> new-threshold u0) (<= new-threshold u100)) (err ERR-INVALID-VOTING-THRESHOLD))
    (asserts! (is-some (var-get authority-contract)) (err ERR-AUTHORITY-NOT-VERIFIED))
    (var-set quorum-threshold new-threshold)
    (ok true)
  )
)

(define-public (create-proposal
  (description (string-utf8 256))
  (duration uint)
  (proposal-type (string-utf8 50))
)
  (let (
        (next-id (var-get proposal-counter))
        (current-max (var-get max-proposals))
        (authority (var-get authority-contract))
      )
    (asserts! (< next-id current-max) (err ERR-MAX-GROUPS-EXCEEDED))
    (try! (validate-description description))
    (try! (validate-duration duration))
    (try! (validate-proposal-type proposal-type))
    (asserts! (is-some authority) (err ERR-AUTHORITY-NOT-VERIFIED))
    (map-set proposals next-id
      {
        description: description,
        start-block: block-height,
        end-block: (+ block-height duration),
        yes-votes: u0,
        no-votes: u0,
        status: "active",
        proposal-type: proposal-type,
        executed: false,
        creator: tx-sender
      }
    )
    (var-set proposal-counter (+ next-id u1))
    (print { event: "proposal-created", id: next-id })
    (ok next-id)
  )
)

(define-public (vote
  (proposal-id uint)
  (vote-yes bool)
  (weight uint)
)
  (let (
        (proposal (map-get? proposals proposal-id))
        (voter-balance (get-voter-balance tx-sender))
      )
    (match proposal
      p
        (begin
          (asserts! (is-voter-verified tx-sender) (err ERR-NOT-VERIFIED))
          (asserts! (and (>= block-height (get start-block p)) (< block-height (get end-block p))) (err ERR-VOTING-NOT-STARTED))
          (asserts! (is-none (map-get? votes {proposal-id: proposal-id, voter: tx-sender})) (err ERR-ALREADY-VOTED))
          (try! (validate-vote-weight weight))
          (asserts! (<= weight voter-balance) (err ERR-INSUFFICIENT-BALANCE))
          (let (
                (new-yes (if vote-yes (+ (get yes-votes p) weight) (get yes-votes p)))
                (new-no (if (not vote-yes) (+ (get no-votes p) weight) (get no-votes p)))
                (total-votes (+ new-yes new-no))
                (quorum-needed (calculate-quorum u1000))
              )
            (map-set votes {proposal-id: proposal-id, voter: tx-sender}
              {vote: vote-yes, weight: weight, timestamp: block-height}
            )
            (map-set proposals proposal-id
              {
                description: (get description p),
                start-block: (get start-block p),
                end-block: (get end-block p),
                yes-votes: new-yes,
                no-votes: new-no,
                status: (if (> total-votes quorum-needed) "active" "quorum-failed"),
                proposal-type: (get proposal-type p),
                executed: (get executed p),
                creator: (get creator p)
              }
            )
            (print { event: "vote-cast", id: proposal-id, voter: tx-sender })
            (ok true)
          )
        )
      (err ERR-PROPOSAL-NOT-FOUND)
    )
  )
)

(define-public (delegate-vote (delegate principal))
  (begin
    (asserts! (is-voter-verified tx-sender) (err ERR-NOT-VERIFIED))
    (try! (validate-delegate delegate))
    (let (
          (current-delegations (fold get-delegation-count (list delegate) u0))
        )
      (asserts! (< current-delegations (var-get delegation-max)) (err ERR-MAX-DELEGATIONS))
      (map-set delegations {voter: tx-sender, delegate: delegate} block-height)
      (print { event: "vote-delegated", from: tx-sender, to: delegate })
      (ok true)
    )
  )
)

(define-public (end-proposal (proposal-id uint))
  (let (
        (proposal (map-get? proposals proposal-id))
      )
    (match proposal
      p
        (if (>= block-height (get end-block p))
          (let (
                (new-status (if (> (get yes-votes p) (get no-votes p)) "passed" "failed"))
                (quorum-met (if (>= (+ (get yes-votes p) (get no-votes p)) (calculate-quorum u1000)) true false))
              )
            (if (not quorum-met)
              (err ERR-INSUFFICIENT-QUORUM)
              (begin
                (map-set proposals proposal-id
                  (merge P {status: new-status})
                )
                (print { event: "proposal-ended", id: proposal-id, status: new-status })
                (ok new-status)
              )
            )
          )
          (err ERR-VOTING-NOT-ENDED)
        )
      (err ERR-PROPOSAL-NOT-FOUND)
    )
  )
)

(define-public (execute-proposal (proposal-id uint))
  (let (
        (proposal (map-get? proposals proposal-id))
      )
    (match proposal
      p
        (begin
          (asserts! (is-eq (get status p) "passed") (err ERR-NOT-AUTHORIZED))
          (asserts! (not (get executed p)) (err ERR-PROPOSAL-ALREADY-EXECUTED))
          (if (is-eq (get proposal-type p) "governance")
            (begin
              (var-set quorum-threshold u60)
              (map-set proposals proposal-id (merge p {executed: true}))
              (ok true)
            )
            (if (is-eq (get proposal-type p) "funding")
              (begin
                (as-max-len? (list tx-sender) u10)
                (map-set proposals proposal-id (merge p {executed: true}))
                (ok true)
              )
              (err ERR-EXECUTION-FAILED)
            )
          )
        )
      (err ERR-PROPOSAL-NOT-FOUND)
    )
  )
)

(define-public (set-voter-balance (voter principal) (balance uint))
  (begin
    (asserts! (is-some (var-get authority-contract)) (err ERR-AUTHORITY-NOT-VERIFIED))
    (map-set voter-balances voter balance)
    (ok true)
  )
)

(define-public (get-proposal-count)
  (ok (var-get proposal-counter))
)