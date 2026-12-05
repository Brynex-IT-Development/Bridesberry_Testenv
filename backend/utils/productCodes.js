// backend/utils/productCodes.js
// One shared counter for the 10-digit product codes (SKUs) printed on barcode tags.
// Every browser leases blocks of codes from here, so two computers can never be given the same code.
import Counter from "../model/Counter.js";
import ShoeItem from "../model/ShoeItem.js";
import ItemGroup from "../model/ItemGroup.js";
import Bill from "../model/Bill.js";

export const PRODUCT_CODE_COUNTER_ID = "PRODUCT_CODE";
// Last code before the first one the app ever generated (codes start at 1000015983)
export const PRODUCT_CODE_FLOOR = 1000015982;
export const MAX_PRODUCT_CODES_PER_REQUEST = 1000;
// Generated codes are 10 digits starting with "10". Equal length means string order == number order.
const GENERATED_CODE_PATTERN = /^10\d{8}$/;

const isGeneratedCode = (value) => GENERATED_CODE_PATTERN.test(String(value ?? "").trim());

const highestOf = (...values) =>
  values.reduce((max, value) => {
    if (!isGeneratedCode(value)) return max;
    return Math.max(max, parseInt(String(value).trim(), 10));
  }, 0);

// Highest generated code already saved on a standalone item, a group item, or a bill line
export const findHighestStoredProductCode = async () => {
  const highestInArray = (Model) =>
    Model.aggregate([
      { $match: { "items.sku": GENERATED_CODE_PATTERN } },
      { $unwind: "$items" },
      { $match: { "items.sku": GENERATED_CODE_PATTERN } },
      { $group: { _id: null, sku: { $max: "$items.sku" } } },
    ]);

  const [standalone, groupItems, billLines] = await Promise.all([
    ShoeItem.findOne({ sku: GENERATED_CODE_PATTERN }).sort({ sku: -1 }).select("sku").lean(),
    highestInArray(ItemGroup),
    highestInArray(Bill),
  ]);

  return highestOf(standalone?.sku, groupItems?.[0]?.sku, billLines?.[0]?.sku);
};

let counterReady = false;

// First use only: start the counter above every code already in the database
const ensureCounterSeeded = async () => {
  if (counterReady) return;
  const existing = await Counter.findById(PRODUCT_CODE_COUNTER_ID).lean();
  if (!existing) {
    const seed = Math.max(PRODUCT_CODE_FLOOR, await findHighestStoredProductCode());
    try {
      await Counter.updateOne({ _id: PRODUCT_CODE_COUNTER_ID }, { $max: { seq: seed } }, { upsert: true });
    } catch (err) {
      // Another request created the counter at the same moment: just apply the seed to it
      if (err?.code !== 11000) throw err;
      await Counter.updateOne({ _id: PRODUCT_CODE_COUNTER_ID }, { $max: { seq: seed } });
    }
  }
  counterReady = true;
};

// Reserve `count` consecutive codes. `floor` is a browser's old local counter (sent once, when it
// switches to server codes) so codes it already handed out are never issued again.
export const reserveProductCodes = async (count, { floor } = {}) => {
  const n = Number(count);
  if (!Number.isInteger(n) || n < 1 || n > MAX_PRODUCT_CODES_PER_REQUEST) {
    throw new RangeError(`count must be a whole number from 1 to ${MAX_PRODUCT_CODES_PER_REQUEST}`);
  }

  await ensureCounterSeeded();

  if (isGeneratedCode(floor)) {
    await Counter.updateOne(
      { _id: PRODUCT_CODE_COUNTER_ID },
      { $max: { seq: parseInt(String(floor).trim(), 10) } }
    );
  }

  let doc = await Counter.findOneAndUpdate(
    { _id: PRODUCT_CODE_COUNTER_ID },
    { $inc: { seq: n } },
    { new: true }
  );
  if (!doc) {
    // Counter document was removed while the server was running: seed it again and retry once
    counterReady = false;
    await ensureCounterSeeded();
    doc = await Counter.findOneAndUpdate(
      { _id: PRODUCT_CODE_COUNTER_ID },
      { $inc: { seq: n } },
      { new: true }
    );
    if (!doc) throw new Error("Product code counter is not available");
  }

  const last = doc.seq;
  const first = last - n + 1;
  return { first: String(first), last: String(last), count: n };
};

// Test hook: forget that the counter was checked
export const resetProductCodeCounterCache = () => {
  counterReady = false;
};
