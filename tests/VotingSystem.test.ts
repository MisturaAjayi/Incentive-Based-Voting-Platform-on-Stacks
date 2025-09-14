import { describe, it, expect, beforeEach } from "vitest";
import { stringUtf8CV, uintCV } from "@stacks/transactions";

const ERR_NOT_AUTHORIZED = 100;
const ERR_NOT_VERIFIED = 101;
const ERR_ALREADY_VOTED = 102;
const ERR_VOTING_NOT_STARTED = 103;
const ERR_VOTING_ENDED = 104;
const ERR_PROPOSAL_NOT_FOUND = 105;
const ERR_INSUFFICIENT_QUORUM = 107;
const ERR_INVALID_VOTE_WEIGHT = 108;
const ERR_INVALID_DELEGATE = 110;
const ERR_MAX_DELEGATIONS = 111;
const ERR_INVALID_PROPOSAL_TYPE = 112;
const ERR_INVALID_DESCRIPTION = 113;
const ERR_INVALID_DURATION = 114;
const ERR_EXECUTION_FAILED = 115;
const ERR_PROPOSAL_ALREADY_EXECUTED = 116;
const ERR_INSUFFICIENT_BALANCE = 117;
const ERR_AUTHORITY_NOT_VERIFIED = 118;
const ERR_MAX_GROUPS_EXCEEDED = 119;

interface Proposal {
  description: string;
  startBlock: number;
  endBlock: number;
  yesVotes: number;
  noVotes: number;
  status: string;
  proposalType: string;
  executed: boolean;
  creator: string;
}

interface Vote {
  vote: boolean;
  weight: number;
  timestamp: number;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

class VoterRegistryMock {
  verifiedVoters: Set<string> = new Set();

  isVerified(voter: string): boolean {
    return this.verifiedVoters.has(voter);
  }
}

class VotingSystemMock {
  state: {
    proposalCounter: number;
    maxProposals: number;
    delegationMax: number;
    quorumThreshold: number;
    authorityContract: string | null;
    proposals: Map<number, Proposal>;
    votes: Map<string, Vote>;
    delegations: Map<string, number>;
    voterBalances: Map<string, number>;
  } = {
    proposalCounter: 0,
    maxProposals: 1000,
    delegationMax: 3,
    quorumThreshold: 50,
    authorityContract: null,
    proposals: new Map(),
    votes: new Map(),
    delegations: new Map(),
    voterBalances: new Map(),
  };
  blockHeight: number = 0;
  caller: string = "ST1TEST";
  voterRegistry: VoterRegistryMock = new VoterRegistryMock();
  totalVoters: number = 1000;

  constructor() {
    this.reset();
    this.voterRegistry.verifiedVoters.add("ST1TEST");
  }

  reset() {
    this.state = {
      proposalCounter: 0,
      maxProposals: 1000,
      delegationMax: 3,
      quorumThreshold: 50,
      authorityContract: null,
      proposals: new Map(),
      votes: new Map(),
      delegations: new Map(),
      voterBalances: new Map(),
    };
    this.blockHeight = 0;
    this.caller = "ST1TEST";
    this.voterRegistry.verifiedVoters.clear();
    this.voterRegistry.verifiedVoters.add("ST1TEST");
    this.totalVoters = 1000;
  }

  setAuthorityContract(contractPrincipal: string): Result<boolean> {
    if (contractPrincipal === "SP000000000000000000002Q6VF78") {
      return { ok: false, value: false };
    }
    if (this.state.authorityContract !== null) {
      return { ok: false, value: false };
    }
    this.state.authorityContract = contractPrincipal;
    return { ok: true, value: true };
  }

  setQuorumThreshold(newThreshold: number): Result<boolean> {
    if (!this.state.authorityContract) return { ok: false, value: false };
    if (newThreshold <= 0 || newThreshold > 100) return { ok: false, value: false };
    this.state.quorumThreshold = newThreshold;
    return { ok: true, value: true };
  }

  createProposal(
    description: string,
    duration: number,
    proposalType: string
  ): Result<number> {
    if (this.state.proposalCounter >= this.state.maxProposals) return { ok: false, value: ERR_MAX_GROUPS_EXCEEDED };
    if (description.length === 0 || description.length > 256) return { ok: false, value: ERR_INVALID_DESCRIPTION };
    if (duration <= 0 || duration > 10000) return { ok: false, value: ERR_INVALID_DURATION };
    if (!["governance", "funding", "policy"].includes(proposalType)) return { ok: false, value: ERR_INVALID_PROPOSAL_TYPE };
    if (!this.state.authorityContract) return { ok: false, value: ERR_AUTHORITY_NOT_VERIFIED };

    const id = this.state.proposalCounter;
    const proposal: Proposal = {
      description,
      startBlock: this.blockHeight,
      endBlock: this.blockHeight + duration,
      yesVotes: 0,
      noVotes: 0,
      status: "active",
      proposalType,
      executed: false,
      creator: this.caller,
    };
    this.state.proposals.set(id, proposal);
    this.state.proposalCounter++;
    return { ok: true, value: id };
  }

  getProposal(id: number): Proposal | null {
    return this.state.proposals.get(id) || null;
  }

  vote(proposalId: number, voteYes: boolean, weight: number): Result<boolean> {
    const proposal = this.state.proposals.get(proposalId);
    if (!proposal) return { ok: false, value: false };
    if (!this.voterRegistry.isVerified(this.caller)) return { ok: false, value: false };
    if (this.blockHeight < proposal.startBlock || this.blockHeight >= proposal.endBlock) {
      return { ok: false, value: this.blockHeight < proposal.startBlock ? false : false };
    }
    const voteKey = `${proposalId}-${this.caller}`;
    if (this.state.votes.has(voteKey)) return { ok: false, value: false };
    if (weight <= 0) return { ok: false, value: false };
    const voterBalance = this.state.voterBalances.get(this.caller) || 0;
    if (weight > voterBalance) return { ok: false, value: false };

    const newYes = voteYes ? proposal.yesVotes + weight : proposal.yesVotes;
    const newNo = !voteYes ? proposal.noVotes + weight : proposal.noVotes;
    const totalVotes = newYes + newNo;
    const quorumNeeded = Math.floor((this.totalVoters * this.state.quorumThreshold) / 100);
    const newStatus = totalVotes >= quorumNeeded ? "active" : "quorum-failed";

    this.state.votes.set(voteKey, { vote: voteYes, weight, timestamp: this.blockHeight });
    this.state.proposals.set(proposalId, {
      ...proposal,
      yesVotes: newYes,
      noVotes: newNo,
      status: newStatus,
    });
    return { ok: true, value: true };
  }

  delegateVote(delegate: string): Result<boolean> {
    if (!this.voterRegistry.isVerified(this.caller)) return { ok: false, value: false };
    if (!this.voterRegistry.isVerified(delegate)) return { ok: false, value: false };
    const currentDelegations = Array.from(this.state.delegations.keys()).filter(k => k.startsWith(`${this.caller}-`)).length;
    if (currentDelegations >= this.state.delegationMax) return { ok: false, value: false };
    const delKey = `${this.caller}-${delegate}`;
    this.state.delegations.set(delKey, this.blockHeight);
    return { ok: true, value: true };
  }

  endProposal(proposalId: number): Result<string> {
    const proposal = this.state.proposals.get(proposalId);
    if (!proposal) return { ok: false, value: "" };
    if (this.blockHeight < proposal.endBlock) return { ok: false, value: "" };
    const totalVotes = proposal.yesVotes + proposal.noVotes;
    const quorumNeeded = Math.floor((this.totalVoters * this.state.quorumThreshold) / 100);
    if (totalVotes < quorumNeeded) return { ok: false, value: "" };
    const newStatus = proposal.yesVotes > proposal.noVotes ? "passed" : "failed";
    this.state.proposals.set(proposalId, { ...proposal, status: newStatus });
    return { ok: true, value: newStatus };
  }

  executeProposal(proposalId: number): Result<boolean> {
    const proposal = this.state.proposals.get(proposalId);
    if (!proposal) return { ok: false, value: false };
    if (proposal.status !== "passed") return { ok: false, value: false };
    if (proposal.executed) return { ok: false, value: false };
    let executed = false;
    if (proposal.proposalType === "governance") {
      this.state.quorumThreshold = 60;
      executed = true;
    } else if (proposal.proposalType === "funding") {
      executed = true;
    } else {
      return { ok: false, value: false };
    }
    this.state.proposals.set(proposalId, { ...proposal, executed: true });
    return { ok: true, value: executed };
  }

  setVoterBalance(voter: string, balance: number): Result<boolean> {
    if (!this.state.authorityContract) return { ok: false, value: false };
    this.state.voterBalances.set(voter, balance);
    return { ok: true, value: true };
  }

  getProposalCount(): Result<number> {
    return { ok: true, value: this.state.proposalCounter };
  }

  calculateQuorum(totalVoters: number): number {
    return Math.floor((totalVoters * this.state.quorumThreshold) / 100);
  }
}

describe("VotingSystem", () => {
  let contract: VotingSystemMock;

  beforeEach(() => {
    contract = new VotingSystemMock();
    contract.reset();
    contract.setAuthorityContract("ST2TEST");
    contract.setVoterBalance("ST1TEST", 1000);
  });

  it("creates a proposal successfully", () => {
    const result = contract.createProposal("Test Proposal", 100, "governance");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);
    const proposal = contract.getProposal(0);
    expect(proposal?.description).toBe("Test Proposal");
    expect(proposal?.startBlock).toBe(0);
    expect(proposal?.endBlock).toBe(100);
    expect(proposal?.status).toBe("active");
    expect(proposal?.proposalType).toBe("governance");
    expect(proposal?.executed).toBe(false);
    expect(proposal?.creator).toBe("ST1TEST");
  });

  it("rejects proposal creation without authority contract", () => {
    contract.reset();
    const result = contract.createProposal("Test", 100, "governance");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_AUTHORITY_NOT_VERIFIED);
  });

  it("rejects invalid description length", () => {
    const longDesc = "a".repeat(257);
    const result = contract.createProposal(longDesc, 100, "governance");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_DESCRIPTION);
  });

  it("rejects invalid duration", () => {
    const result = contract.createProposal("Test", 0, "governance");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_DURATION);
  });

  it("rejects invalid proposal type", () => {
    const result = contract.createProposal("Test", 100, "invalid");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_PROPOSAL_TYPE);
  });

  it("casts a vote successfully", () => {
    contract.createProposal("Test", 100, "governance");
    contract.blockHeight = 50;
    const result = contract.vote(0, true, 100);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const proposal = contract.getProposal(0);
    expect(proposal?.yesVotes).toBe(100);
    expect(proposal?.noVotes).toBe(0);
    const voteKey = "0-ST1TEST";
    const vote = contract.state.votes.get(voteKey);
    expect(vote?.vote).toBe(true);
    expect(vote?.weight).toBe(100);
    expect(vote?.timestamp).toBe(50);
  });

  it("rejects vote from unverified voter", () => {
    contract.createProposal("Test", 100, "governance");
    contract.blockHeight = 50;
    contract.caller = "ST2UNVERIFIED";
    contract.voterRegistry.verifiedVoters.delete("ST2UNVERIFIED");
    const result = contract.vote(0, true, 100);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("rejects vote before start", () => {
    contract.createProposal("Test", 100, "governance");
    contract.blockHeight = -1;
    const result = contract.vote(0, true, 100);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("rejects vote after end", () => {
    contract.createProposal("Test", 100, "governance");
    contract.blockHeight = 101;
    const result = contract.vote(0, true, 100);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("rejects double vote", () => {
    contract.createProposal("Test", 100, "governance");
    contract.blockHeight = 50;
    contract.vote(0, true, 100);
    const result = contract.vote(0, false, 50);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("rejects insufficient balance for weight", () => {
    contract.setVoterBalance("ST1TEST", 50);
    contract.createProposal("Test", 100, "governance");
    contract.blockHeight = 50;
    const result = contract.vote(0, true, 100);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("delegates vote successfully", () => {
    contract.voterRegistry.verifiedVoters.add("ST2TEST");
    const result = contract.delegateVote("ST2TEST");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const delKey = "ST1TEST-ST2TEST";
    expect(contract.state.delegations.get(delKey)).toBe(0);
  });

  it("rejects invalid delegate", () => {
    contract.voterRegistry.verifiedVoters.delete("ST2TEST");
    const result = contract.delegateVote("ST2TEST");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("rejects max delegations", () => {
    contract.voterRegistry.verifiedVoters.add("ST2TEST");
    contract.voterRegistry.verifiedVoters.add("ST3TEST");
    contract.voterRegistry.verifiedVoters.add("ST4TEST");
    for (let i = 0; i < 3; i++) {
      contract.delegateVote(`ST${i+2}TEST`);
    }
    contract.voterRegistry.verifiedVoters.add("ST5TEST");
    const result = contract.delegateVote("ST5TEST");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("ends proposal successfully", () => {
    contract.createProposal("Test", 100, "governance");
    contract.blockHeight = 50;
    contract.vote(0, true, 600);
    contract.blockHeight = 101;
    const result = contract.endProposal(0);
    expect(result.ok).toBe(true);
    expect(result.value).toBe("passed");
    const proposal = contract.getProposal(0);
    expect(proposal?.status).toBe("passed");
  });

  it("rejects end proposal with insufficient quorum", () => {
    contract.state.quorumThreshold = 100;
    contract.createProposal("Test", 100, "governance");
    contract.blockHeight = 101;
    const result = contract.endProposal(0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe("");
  });

  it("executes governance proposal successfully", () => {
    contract.createProposal("Test", 100, "governance");
    contract.blockHeight = 50;
    contract.vote(0, true, 600);
    contract.blockHeight = 101;
    contract.endProposal(0);
    const result = contract.executeProposal(0);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.quorumThreshold).toBe(60);
    const proposal = contract.getProposal(0);
    expect(proposal?.executed).toBe(true);
  });

  it("executes funding proposal successfully", () => {
    contract.createProposal("Test", 100, "funding");
    contract.blockHeight = 50;
    contract.vote(0, true, 600);
    contract.blockHeight = 101;
    contract.endProposal(0);
    const result = contract.executeProposal(0);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const proposal = contract.getProposal(0);
    expect(proposal?.executed).toBe(true);
  });

  it("rejects execution of policy proposal", () => {
    contract.createProposal("Test", 100, "policy");
    contract.blockHeight = 50;
    contract.vote(0, true, 600);
    contract.blockHeight = 101;
    contract.endProposal(0);
    const result = contract.executeProposal(0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("rejects execution of failed proposal", () => {
    contract.createProposal("Test", 100, "governance");
    contract.blockHeight = 101;
    contract.endProposal(0);
    const result = contract.executeProposal(0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("rejects re-execution", () => {
    contract.createProposal("Test", 100, "governance");
    contract.blockHeight = 50;
    contract.vote(0, true, 600);
    contract.blockHeight = 101;
    contract.endProposal(0);
    contract.executeProposal(0);
    const result = contract.executeProposal(0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("sets voter balance successfully", () => {
    const result = contract.setVoterBalance("ST2TEST", 500);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.voterBalances.get("ST2TEST")).toBe(500);
  });

  it("rejects set voter balance without authority", () => {
    contract.reset();
    const result = contract.setVoterBalance("ST2TEST", 500);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("returns correct proposal count", () => {
    contract.createProposal("One", 100, "governance");
    contract.createProposal("Two", 200, "funding");
    const result = contract.getProposalCount();
    expect(result.ok).toBe(true);
    expect(result.value).toBe(2);
  });

  it("calculates quorum correctly", () => {
    const quorum = contract.calculateQuorum(200);
    expect(quorum).toBe(100);
  });

  it("parses proposal parameters with Clarity types", () => {
    const desc = stringUtf8CV("Test Proposal");
    const duration = uintCV(100);
    const ptype = stringUtf8CV("governance");
    expect(desc.value).toBe("Test Proposal");
    expect(duration.value).toEqual(BigInt(100));
    expect(ptype.value).toBe("governance");
  });

  it("rejects proposal creation with max exceeded", () => {
    contract.state.maxProposals = 1;
    contract.createProposal("One", 100, "governance");
    const result = contract.createProposal("Two", 200, "funding");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_MAX_GROUPS_EXCEEDED);
  });
});