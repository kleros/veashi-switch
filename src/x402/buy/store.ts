// What this browser keeps per payment, for a dispute later: the agreement bytes (whose keccak256 is the payment's
// salt), the receipt, and the file the merchant sent. Only this flow's dispute step reads it; the other pages read the
// chain. IndexedDB in a browser; the memory store when IndexedDB is unavailable (the files then last for this page).
import type { Hex } from "viem";
import type { KlerosX402PaymentStore, KlerosX402Receipt } from "kleros-x402-sdk";

export interface DeliveredFile {
  /** Local name, from the response's type ("picture.png"); only its extension reaches the jurors' folder. */
  name: string;
  /** The response's Content-Type. */
  type: string;
  file: Uint8Array;
  sha256: string;
}

export interface PaymentRecord {
  paymentHash: Hex;
  agreement?: Uint8Array;
  receipt?: KlerosX402Receipt;
  delivered?: DeliveredFile;
  /** The offer's SHA-256 read before buying, a fallback for an agreement that names none. */
  offerSha256?: string;
  /** Last write, ms since 1970. */
  savedAt: number;
}

export interface BuyStore extends KlerosX402PaymentStore {
  /** False when the records live only as long as this page (no IndexedDB). */
  readonly persistent: boolean;
  saveDelivered(paymentHash: Hex, delivered: DeliveredFile): Promise<void>;
  saveOffer(paymentHash: Hex, offerSha256: string): Promise<void>;
  get(paymentHash: Hex): Promise<PaymentRecord | undefined>;
  /** Newest first. */
  list(): Promise<PaymentRecord[]>;
}

const key = (paymentHash: Hex) => paymentHash.toLowerCase() as Hex;

type Patch = Partial<Omit<PaymentRecord, "paymentHash" | "savedAt">>;

function merged(prev: PaymentRecord | undefined, paymentHash: Hex, patch: Patch): PaymentRecord {
  return { ...(prev ?? { paymentHash: key(paymentHash) }), ...patch, paymentHash: key(paymentHash), savedAt: Date.now() };
}

/** Builds the store's methods over one primitive: merge a patch into a record. */
function storeOver(
  persistent: boolean,
  update: (paymentHash: Hex, patch: Patch) => Promise<void>,
  get: (paymentHash: Hex) => Promise<PaymentRecord | undefined>,
  all: () => Promise<PaymentRecord[]>,
): BuyStore {
  return {
    persistent,
    // A copy: the SDK's buffer is not ours to keep a view of.
    saveAgreement: (paymentHash, agreement) => update(paymentHash, { agreement: new Uint8Array(agreement) }),
    saveReceipt: (paymentHash, receipt) => update(paymentHash, { receipt: structuredClone(receipt) }),
    saveDelivered: (paymentHash, delivered) => update(paymentHash, { delivered }),
    saveOffer: (paymentHash, offerSha256) => update(paymentHash, { offerSha256 }),
    get: (paymentHash) => get(key(paymentHash)),
    list: async () => (await all()).sort((a, b) => b.savedAt - a.savedAt),
  };
}

export function memoryStore(): BuyStore {
  const records = new Map<Hex, PaymentRecord>();
  return storeOver(
    false,
    async (paymentHash, patch) => {
      records.set(key(paymentHash), merged(records.get(key(paymentHash)), paymentHash, patch));
    },
    async (k) => records.get(k),
    async () => [...records.values()],
  );
}

const DB_NAME = "x402-buy";
const STORE = "payments";

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function openDb(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: "paymentHash" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("IndexedDB is blocked by another tab"));
  });
}

/** The browser store. Each write merges into the record inside one transaction, so two writes never lose a field. */
export function indexedDbStore(name = DB_NAME): BuyStore {
  let db: Promise<IDBDatabase> | undefined;
  const open = () => (db ??= openDb(name));
  return storeOver(
    true,
    async (paymentHash, patch) => {
      const tx = (await open()).transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const done = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error ?? new Error("IndexedDB write aborted"));
      });
      const getReq = store.get(key(paymentHash));
      getReq.onsuccess = () => store.put(merged(getReq.result as PaymentRecord | undefined, paymentHash, patch));
      await done;
    },
    async (k) => (await request((await open()).transaction(STORE).objectStore(STORE).get(k))) as PaymentRecord | undefined,
    async () => (await request((await open()).transaction(STORE).objectStore(STORE).getAll())) as PaymentRecord[],
  );
}

/** IndexedDB when this browser has it and lets the page open it, else the memory store. */
export async function browserStore(): Promise<BuyStore> {
  try {
    if (typeof indexedDB === "undefined") return memoryStore();
    const store = indexedDbStore();
    await store.list(); // opens it: a private window may refuse here
    return store;
  } catch {
    return memoryStore();
  }
}
