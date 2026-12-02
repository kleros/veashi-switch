// The events the payment page reads for its transaction links. The SDK's index exports no ABI, so the operator's
// events are restated from kleros-x402 sdk/src/contractTypes.ts (KlerosGatewayCaptureAuthorizer), and the gateways'
// from the app's src/data/abi.ts (read on the same testnet gateways by the Track page). abi.test.ts pins the topics:
// the operator's against the ones the live operator on Arc emitted, the gateways' against src/data/abi.ts.
import { parseAbi, toEventSelector, type Hex } from "viem";

/** The operator's events about one payment: each has the payment hash as its first topic. */
export const operatorEventsAbi = parseAbi([
  "event PaymentAuthorized(bytes32 indexed _paymentHash, address indexed _payer, address indexed _receiver, uint120 _amount, uint48 _disputeWindowEnd)",
  "event CapturedUnchallenged(bytes32 indexed _paymentHash, uint120 _amount)",
  "event PayerAccepted(bytes32 indexed _paymentHash, uint120 _amount)",
  "event DisputeOpened(bytes32 indexed _paymentHash, uint256 indexed _disputeID, uint120 _disputedAmount)",
  "event DisputeCreationFailed(bytes32 indexed _paymentHash, uint256 indexed _disputeID, uint48 _newDisputeWindowEnd)",
  "event FeeRefundClaimed(bytes32 indexed _paymentHash, uint256 indexed _disputeID, address _payer)",
  "event SettlementDeferred(bytes32 indexed _paymentHash, uint256 _ruling)",
  "event RulingExecuted(bytes32 indexed _paymentHash, uint256 _ruling)",
  "event MerchantRefunded(bytes32 indexed _paymentHash, uint120 _newTotal)",
]);

/** ForeignGateway reads: the dispute's message (in the dispute transaction), its fee, its oracles and their adapters. */
export const foreignGatewayReadAbi = parseAbi([
  "event DisputeRelayed(bytes32 indexed _disputeHash, uint256 indexed _messageId)",
  "function disputeHashtoDisputeData(bytes32) view returns (uint248 id, bool ruled, address arbitrable, bool relayed, address feeToken, uint256 feesForJurors, uint256 feesForBridging)",
  "function getDisputeOracles(bytes32) view returns ((uint256[] oracleIDs, uint256 threshold))",
  "function oracles(uint256) view returns (address outboundReporter, address outboundAdapter, address inboundAdapter, bool enabled)",
  "function oracleCount() view returns (uint256)",
  "function getDefaultOracles() view returns ((uint256[] oracleIDs, uint256 threshold))",
]);

const HASH_STORED = "event HashStored(uint256 indexed id, bytes32 indexed hash)";

/** On Arc: a ruling or a creation failure coming back (ForeignGateway), and the adapters' reports of its message. */
export const arcGatewayEventsAbi = parseAbi([
  "event RulingReceived(uint256 indexed _disputeID, bytes32 indexed _disputeHash, uint256 _ruling)",
  "event CreationFailureReceived(uint256 indexed _disputeID, bytes32 indexed _disputeHash)",
  HASH_STORED,
]);

const DISPUTE_MESSAGE =
  "(address foreignArbitrable, uint256 foreignDisputeID, uint256 choices, bytes extraData, uint256 externalDisputeID, uint256 templateId, string templateUri, uint256[] oracleIDs, uint256 threshold)";

/** On Arbitrum Sepolia: the HomeGateway's events for one dispute, and the adapters' reports of the case's message. */
export const homeEventsAbi = parseAbi([
  `event DisputeReceived(bytes32 indexed _disputeHash, ${DISPUTE_MESSAGE} _message)`,
  "event DisputeCreationFailed(bytes32 indexed _disputeHash, uint256 _messageId)",
  "event RulingDispatched(uint256 indexed _disputeID, bytes32 indexed _disputeHash, uint256 _ruling, uint256 _messageId)",
  HASH_STORED,
]);

/**
 * HomeGateway's CrossChainDisputeIncoming, in the shape the Arc route's HomeGateway emits (kleros-v2 `dev`, as the
 * SDK reads it). Kept apart: the older shape shares its name, see src/data/abi.ts.
 */
export const caseIncomingAbi = parseAbi([
  "event CrossChainDisputeIncoming(address _arbitrator, uint256 _arbitrableChainId, address indexed _arbitrable, uint256 indexed _arbitrableDisputeID, uint256 indexed _arbitratorDisputeID, uint256 _templateId)",
]);

/** The first topics of an ABI's events, to ask an RPC for any of them. */
export const topicsOf = (abi: readonly { type: string }[]): Hex[] =>
  abi.filter((item) => item.type === "event").map((item) => toEventSelector(item as Parameters<typeof toEventSelector>[0]));

/**
 * KlerosCore on Arbitrum Sepolia, read for an open case's period (the SDK reads only whether it ruled). Checked against
 * the live court on 1 Dec 2026: case 221 in court 8, periods of 900, 2700, 1800 and 2700 s.
 */
export const klerosCoreReadAbi = parseAbi([
  "function disputes(uint256) view returns (uint96 courtID, address arbitrated, uint8 period, bool ruled, uint256 lastPeriodChange)",
  "function appealPeriod(uint256 _disputeID) view returns (uint256 start, uint256 end)",
  "function currentRuling(uint256 _disputeID) view returns (uint256 ruling, bool tied, bool overridden)",
  "function getTimesPerPeriod(uint96 _courtID) view returns (uint256[4] timesPerPeriod)",
]);

/** The HomeGateway's court: the KlerosCore its cases open on. */
export const homeGatewayArbitratorAbi = parseAbi(["function arbitrator() view returns (address)"]);
