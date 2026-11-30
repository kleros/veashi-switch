// The few contract entries the x402 home reads, copied from the SDK's contractTypes.ts (its package exports no ABIs).
import { parseAbi } from "viem";

/** KlerosGatewayCaptureAuthorizer: the events about one payment (each has the payment hash as first topic). */
export const operatorPaymentEventsAbi = parseAbi([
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

/** KlerosGatewayCaptureAuthorizer: what "how it works" reads (the dispute window and the court settings). */
export const operatorParamsAbi = parseAbi([
  "function disputeWindow() view returns (uint256)",
  "function arbitratorExtraData() view returns (bytes)",
]);

/** The ForeignGateway on Arc: what a dispute costs, paid in native USDC (18 decimals). */
export const foreignGatewayCostAbi = parseAbi(["function arbitrationCost(bytes _extraData) view returns (uint256 cost)"]);
