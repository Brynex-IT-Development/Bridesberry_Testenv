// backend/controllers/EcommerceStockController.js
// Sets how many units the e-commerce site can sell for standalone items and
// group variants. The site sells from one warehouse (WEB_SETTINGS.warehouse in
// PublicOrderController), so this only ever touches that warehouse's stock row.
// Updates are targeted: other warehouses and other variants are left alone.
import mongoose from "mongoose";
import ShoeItem from "../model/ShoeItem.js";
import ItemGroup from "../model/ItemGroup.js";
import ItemHistory from "../model/ItemHistory.js";
import { config, availableIn, findWarehouseStock } from "./PublicOrderController.js";

const MAX_ITEMS_PER_REQUEST = 500;

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Same match the storefront uses: whole name, ignoring case and outer spaces.
const warehouseRegex = (warehouse) =>
  new RegExp(`^\\s*${escapeRegex(warehouse.trim())}\\s*$`, "i");

// The fields the item stock page sets when a quantity is entered.
const quantityFields = (prefix, qty) => ({
  [`${prefix}openingStock`]: qty,
  [`${prefix}stockOnHand`]: qty,
  [`${prefix}availableForSale`]: qty,
  [`${prefix}physicalOpeningStock`]: qty,
  [`${prefix}physicalStockOnHand`]: qty,
  [`${prefix}physicalAvailableForSale`]: qty,
});

const newStockRow = (warehouse, qty) => ({
  warehouse,
  openingStock: qty,
  openingStockValue: 0,
  stockOnHand: qty,
  committedStock: 0,
  availableForSale: qty,
  physicalOpeningStock: qty,
  physicalStockOnHand: qty,
  physicalCommittedStock: 0,
  physicalAvailableForSale: qty,
});

const isUnchanged = (row, qty) =>
  Boolean(row) && Number(row.stockOnHand) === qty && Number(row.availableForSale) === qty;

// Standalone item: update its web row, or add one if it has none.
const setStandaloneQuantity = async (itemId, qty, warehouse) => {
  const rx = warehouseRegex(warehouse);
  const item = await ShoeItem.findById(itemId, { itemName: 1, warehouseStocks: 1 }).lean();
  if (!item) return { error: "item not found" };

  const row = findWarehouseStock(item.warehouseStocks, warehouse);
  const previous = row ? availableIn(item.warehouseStocks, warehouse) : null;
  if (isUnchanged(row, qty)) return { name: item.itemName, previous, changed: false };

  const setRow = () => ShoeItem.updateOne(
    { _id: itemId, "warehouseStocks.warehouse": rx },
    { $set: quantityFields("warehouseStocks.$.", qty) }
  );

  if (row) {
    await setRow();
  } else {
    // Only add the row if it is still missing, so two saves cannot add it twice.
    const pushed = await ShoeItem.updateOne(
      { _id: itemId, "warehouseStocks.warehouse": { $not: rx } },
      { $push: { warehouseStocks: newStockRow(warehouse, qty) } }
    );
    if (pushed.matchedCount === 0) await setRow();
  }
  return { name: item.itemName, previous, changed: true };
};

// Group variant: same as above, inside the group's items array.
const setVariantQuantity = async (itemGroupId, itemId, qty, warehouse) => {
  const rx = warehouseRegex(warehouse);
  const variantId = new mongoose.Types.ObjectId(itemId);
  const group = await ItemGroup.findOne(
    { _id: itemGroupId, "items._id": variantId },
    { name: 1, "items.$": 1 }
  ).lean();
  const variant = group?.items?.[0];
  if (!variant) return { error: "item not found in group" };

  const name = variant.name ? `${group.name} - ${variant.name}` : group.name;
  const row = findWarehouseStock(variant.warehouseStocks, warehouse);
  const previous = row ? availableIn(variant.warehouseStocks, warehouse) : null;
  if (isUnchanged(row, qty)) return { name, previous, changed: false };

  const setRow = () => ItemGroup.updateOne(
    { _id: itemGroupId },
    { $set: quantityFields("items.$[v].warehouseStocks.$[w].", qty) },
    { arrayFilters: [{ "v._id": variantId }, { "w.warehouse": rx }] }
  );

  if (row) {
    await setRow();
  } else {
    const pushed = await ItemGroup.updateOne(
      {
        _id: itemGroupId,
        items: { $elemMatch: { _id: variantId, "warehouseStocks.warehouse": { $not: rx } } },
      },
      { $push: { "items.$[v].warehouseStocks": newStockRow(warehouse, qty) } },
      { arrayFilters: [{ "v._id": variantId }] }
    );
    if (pushed.matchedCount === 0) await setRow();
  }
  return { name, previous, changed: true };
};

// PUT /api/shoe-sales/ecommerce-stock
// Body: { items: [{ itemGroupId?, itemId, quantity }], changedBy? }
// Omit itemGroupId for standalone items. quantity is a whole number, 0 or more.
export const setEcommerceStock = async (req, res) => {
  const { items, changedBy } = req.body || {};

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ message: "items must be a non-empty array" });
  }
  if (items.length > MAX_ITEMS_PER_REQUEST) {
    return res.status(400).json({ message: `At most ${MAX_ITEMS_PER_REQUEST} items per request` });
  }

  // Check every entry before changing anything.
  const updates = [];
  for (const it of items) {
    const itemId = (it?.itemId ?? "").toString().trim();
    const itemGroupId = it?.itemGroupId ? it.itemGroupId.toString().trim() : null;
    const quantity = Number(it?.quantity);
    if (!mongoose.isValidObjectId(itemId) || (itemGroupId && !mongoose.isValidObjectId(itemGroupId))) {
      return res.status(400).json({ message: "Each item needs a valid itemId (and itemGroupId for group items)" });
    }
    if (it?.quantity === "" || it?.quantity === null || !Number.isInteger(quantity) || quantity < 0) {
      return res.status(400).json({ message: "quantity must be a whole number, 0 or more" });
    }
    updates.push({ itemId, itemGroupId, quantity });
  }

  const warehouse = config().warehouse;
  const who = typeof changedBy === "string" && changedBy.trim() ? changedBy.trim() : "System";
  const updated = [];
  const failed = [];

  for (const { itemId, itemGroupId, quantity } of updates) {
    try {
      const result = itemGroupId
        ? await setVariantQuantity(itemGroupId, itemId, quantity, warehouse)
        : await setStandaloneQuantity(itemId, quantity, warehouse);

      if (result.error) {
        failed.push({ itemId, itemGroupId, reason: result.error });
        continue;
      }
      updated.push({ itemId, itemGroupId, name: result.name, previous: result.previous, quantity, changed: result.changed });

      if (result.changed) {
        const from = result.previous === null ? "not on website" : result.previous;
        try {
          await ItemHistory.create({
            itemGroupId: itemGroupId || null,
            itemId,
            changedBy: who,
            changeType: "STOCK_UPDATE",
            details: `E-commerce stock (${warehouse}) changed from ${from} to ${quantity}`,
          });
        } catch (historyError) {
          console.error("E-commerce stock history failed:", historyError);
        }
      }
    } catch (err) {
      console.error(`E-commerce stock update failed for ${itemId}:`, err);
      failed.push({ itemId, itemGroupId, reason: "update failed" });
    }
  }

  return res.json({ warehouse, updated, failed });
};
