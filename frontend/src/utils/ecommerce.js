import baseUrl from "../api/api";

// The e-commerce site has its own stock location, separate from the stores.
// Website orders take stock from here. Keep in sync with WEB_SETTINGS.warehouse
// in backend/controllers/PublicOrderController.js.
export const ECOMMERCE_WAREHOUSE = "E-commerce";

const sameName = (a, b) =>
  (a || "").toString().trim().toLowerCase() === (b || "").toString().trim().toLowerCase();

export const isEcommerceWarehouse = (name) => sameName(name, ECOMMERCE_WAREHOUSE);

// The stock row the website reads. Matches names the same way the backend does.
export const findEcommerceRow = (warehouseStocks) =>
  (Array.isArray(warehouseStocks) ? warehouseStocks : []).find((ws) => isEcommerceWarehouse(ws?.warehouse)) || null;

// Units the website can sell: availableForSale, else stockOnHand, never below 0.
export const ecommerceQuantity = (row) => {
  if (!row) return 0;
  const raw = row.availableForSale !== undefined && row.availableForSale !== null && row.availableForSale !== ""
    ? Number(row.availableForSale)
    : Number(row.stockOnHand);
  return Number.isFinite(raw) ? Math.max(0, raw) : 0;
};

// Units counted in the row (what the stock pages edit).
export const ecommerceOnHand = (row) => {
  const n = Number(row?.stockOnHand);
  return Number.isFinite(n) ? n : 0;
};

// "not_listed" | "inactive" | "out_of_stock" | "live"
export const ecommerceStatus = (warehouseStocks, isActive = true) => {
  const row = findEcommerceRow(warehouseStocks);
  if (!row) return "not_listed";
  if (!isActive) return "inactive";
  return ecommerceQuantity(row) > 0 ? "live" : "out_of_stock";
};

export const ECOMMERCE_STATUS = {
  live: { label: "Live on website", badge: "bg-emerald-50 text-emerald-700 border-emerald-200", dot: "bg-emerald-500" },
  out_of_stock: { label: "Out of stock online", badge: "bg-amber-50 text-amber-700 border-amber-200", dot: "bg-amber-500" },
  inactive: { label: "Hidden (item inactive)", badge: "bg-gray-100 text-gray-600 border-gray-200", dot: "bg-gray-400" },
  not_listed: { label: "Not on website", badge: "bg-gray-100 text-gray-600 border-gray-200", dot: "bg-gray-300" },
};

// A whole number, 0 or more. Empty input is not valid.
export const isValidEcommerceQuantity = (value) => {
  const text = (value ?? "").toString().trim();
  return /^\d+$/.test(text);
};

// Set website stock for several items at once.
// updates: [{ itemGroupId?, itemId, quantity }]
export const saveEcommerceStock = async (updates) => {
  const API_URL = baseUrl?.baseUrl?.replace(/\/$/, "") || "http://localhost:7000";
  const currentUser = JSON.parse(localStorage.getItem("rootfinuser") || "null") || {};
  const response = await fetch(`${API_URL}/api/shoe-sales/ecommerce-stock`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      items: updates,
      changedBy: currentUser.username || currentUser.locName || "System",
    }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(payload?.message || "Failed to save e-commerce stock");
  }
  return payload;
};
