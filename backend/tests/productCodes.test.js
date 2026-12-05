import test from "node:test";
import assert from "node:assert/strict";
import Counter from "../model/Counter.js";
import ShoeItem from "../model/ShoeItem.js";
import ItemGroup from "../model/ItemGroup.js";
import Bill from "../model/Bill.js";
import {
  reserveProductCodes,
  resetProductCodeCounterCache,
  PRODUCT_CODE_COUNTER_ID,
  PRODUCT_CODE_FLOOR,
} from "../utils/productCodes.js";

// In-memory stand-in for the Counter collection, following MongoDB's $max / $inc / upsert rules
const useFakeDatabase = ({ standaloneSku = null, groupSku = null, billSku = null } = {}) => {
  const counters = new Map();
  const originals = {
    findById: Counter.findById,
    updateOne: Counter.updateOne,
    findOneAndUpdate: Counter.findOneAndUpdate,
    shoeFindOne: ShoeItem.findOne,
    groupAggregate: ItemGroup.aggregate,
    billAggregate: Bill.aggregate,
  };

  Counter.findById = (id) => ({ lean: async () => (counters.has(id) ? { _id: id, seq: counters.get(id) } : null) });
  Counter.updateOne = async ({ _id }, update, options = {}) => {
    if (!counters.has(_id) && !options.upsert) return { matchedCount: 0 };
    const current = counters.get(_id);
    if (update.$max) counters.set(_id, current === undefined ? update.$max.seq : Math.max(current, update.$max.seq));
    return { matchedCount: 1 };
  };
  Counter.findOneAndUpdate = async ({ _id }, update) => {
    if (!counters.has(_id)) return null;
    counters.set(_id, counters.get(_id) + update.$inc.seq);
    return { _id, seq: counters.get(_id) };
  };
  ShoeItem.findOne = () => ({
    sort: () => ({ select: () => ({ lean: async () => (standaloneSku ? { sku: standaloneSku } : null) }) }),
  });
  ItemGroup.aggregate = async () => (groupSku ? [{ sku: groupSku }] : []);
  Bill.aggregate = async () => (billSku ? [{ sku: billSku }] : []);
  resetProductCodeCounterCache();

  return {
    counters,
    restore() {
      Counter.findById = originals.findById;
      Counter.updateOne = originals.updateOne;
      Counter.findOneAndUpdate = originals.findOneAndUpdate;
      ShoeItem.findOne = originals.shoeFindOne;
      ItemGroup.aggregate = originals.groupAggregate;
      Bill.aggregate = originals.billAggregate;
      resetProductCodeCounterCache();
    },
  };
};

test("first codes start right after the highest code already saved", async () => {
  const db = useFakeDatabase({ standaloneSku: "1000016100", groupSku: "1000016250", billSku: "1000016200" });
  try {
    const block = await reserveProductCodes(3);
    assert.deepEqual(block, { first: "1000016251", last: "1000016253", count: 3 });
  } finally {
    db.restore();
  }
});

test("an empty database starts just after the app's original starting code", async () => {
  const db = useFakeDatabase();
  try {
    const block = await reserveProductCodes(1);
    assert.equal(block.first, String(PRODUCT_CODE_FLOOR + 1));
  } finally {
    db.restore();
  }
});

test("two computers asking one after another never get the same codes", async () => {
  const db = useFakeDatabase({ standaloneSku: "1000020000" });
  try {
    const computerA = await reserveProductCodes(200);
    const computerB = await reserveProductCodes(200);
    assert.equal(computerA.first, "1000020001");
    assert.equal(computerA.last, "1000020200");
    assert.equal(computerB.first, "1000020201");
    assert.equal(computerB.last, "1000020400");
  } finally {
    db.restore();
  }
});

test("a browser's old local counter is respected so its earlier codes are not reissued", async () => {
  const db = useFakeDatabase({ standaloneSku: "1000020000" });
  try {
    const block = await reserveProductCodes(5, { floor: "1000030000" });
    assert.equal(block.first, "1000030001");
    // A lower or invalid old counter does not move the shared counter backwards or out of range
    const next = await reserveProductCodes(1, { floor: "1000010000" });
    assert.equal(next.first, "1000030006");
    const ignored = await reserveProductCodes(1, { floor: "9999999999" });
    assert.equal(ignored.first, "1000030007");
  } finally {
    db.restore();
  }
});

test("codes that are not the app's 10-digit format are ignored when seeding", async () => {
  const db = useFakeDatabase({ standaloneSku: "ABC-1", groupSku: "8901234567", billSku: "1000016005" });
  try {
    const block = await reserveProductCodes(1);
    assert.equal(block.first, "1000016006");
  } finally {
    db.restore();
  }
});

test("bad counts are rejected", async () => {
  const db = useFakeDatabase();
  try {
    for (const bad of [0, -1, 1.5, "abc", undefined, 1001]) {
      await assert.rejects(() => reserveProductCodes(bad), RangeError);
    }
    assert.equal(db.counters.has(PRODUCT_CODE_COUNTER_ID), false);
  } finally {
    db.restore();
  }
});
