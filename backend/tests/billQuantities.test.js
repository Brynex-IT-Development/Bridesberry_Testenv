import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { totalBillQuantitiesByProduct } from "../controllers/BillController.js";

const ringA = "64b000000000000000000001";
const ringB = "64b000000000000000000002";

// Stock change per product when a bill is edited, worked out the same way updateBill does
const stockChanges = (oldItems, newItems) => {
  const oldTotals = totalBillQuantitiesByProduct(oldItems);
  const newTotals = totalBillQuantitiesByProduct(newItems);
  const changes = {};
  for (const [key, entry] of newTotals) {
    const diff = entry.quantity - (oldTotals.get(key)?.quantity || 0);
    if (diff !== 0) changes[key] = diff;
  }
  for (const [key, entry] of oldTotals) {
    if (!newTotals.has(key) && entry.quantity > 0) changes[key] = -entry.quantity;
  }
  return changes;
};

test("one product on two lines is counted with its full quantity", () => {
  const totals = totalBillQuantitiesByProduct([
    { itemId: ringA, itemName: "Ring A", quantity: 3 },
    { itemId: ringA, itemName: "Ring A", quantity: 2 },
    { itemId: ringB, itemName: "Ring B", quantity: 1 },
  ]);
  assert.equal(totals.get(ringA).quantity, 5);
  assert.equal(totals.get(ringB).quantity, 1);
});

test("editing one of two lines for the same product changes stock by the difference", () => {
  const before = [
    { itemId: ringA, quantity: 3 },
    { itemId: ringA, quantity: 2 },
  ];
  const after = [
    { itemId: ringA, quantity: 4 },
    { itemId: ringA, quantity: 2 },
  ];
  assert.deepEqual(stockChanges(before, after), { [ringA]: 1 });
});

test("deleting one of two lines for the same product removes that line's stock", () => {
  const before = [
    { itemId: ringA, quantity: 3 },
    { itemId: ringA, quantity: 2 },
  ];
  assert.deepEqual(stockChanges(before, [{ itemId: ringA, quantity: 2 }]), { [ringA]: -3 });
});

test("removing a product completely takes away all of its lines' stock", () => {
  const before = [
    { itemId: ringA, quantity: 3 },
    { itemId: ringA, quantity: 2 },
    { itemId: ringB, quantity: 1 },
  ];
  assert.deepEqual(stockChanges(before, [{ itemId: ringB, quantity: 1 }]), { [ringA]: -5 });
});

test("an edit with no quantity changes moves no stock", () => {
  const lines = [
    { itemId: ringA, quantity: 3 },
    { itemId: ringA, quantity: 2 },
  ];
  assert.deepEqual(stockChanges(lines, lines), {});
});

test("saved lines (ObjectId) and edited lines (string id) are treated as the same product", () => {
  const before = [{ itemId: new mongoose.Types.ObjectId(ringA), quantity: 5 }];
  const after = [{ itemId: ringA, quantity: 5 }];
  assert.deepEqual(stockChanges(before, after), {});
});

test("lines without an item id are matched by group, name and SKU", () => {
  const totals = totalBillQuantitiesByProduct([
    { itemGroupId: "g1", itemName: "Chain", itemSku: "1000016001", quantity: 2 },
    { itemGroupId: "g1", itemName: "Chain", itemSku: "1000016001", quantity: 1 },
    { itemGroupId: "g1", itemName: "Chain", itemSku: "1000016002", quantity: 1 },
  ]);
  assert.equal(totals.get("g1_Chain_1000016001").quantity, 3);
  assert.equal(totals.get("g1_Chain_1000016002").quantity, 1);
});
