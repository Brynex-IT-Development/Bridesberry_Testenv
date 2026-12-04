import { useState, useEffect, useMemo, useRef } from "react";
import { useEnterToSave } from "../hooks/useEnterToSave";
import { useParams, useNavigate, useSearchParams, Link } from "react-router-dom";
import { X, Trash2, Plus, Copy, Package, Store, Check, ArrowLeft, Layers, Globe } from "lucide-react";
import baseUrl from "../api/api";
import useSidebar from "../hooks/useSidebar";
import {
  ECOMMERCE_WAREHOUSE,
  findEcommerceRow,
  ecommerceQuantity,
  ecommerceOnHand,
  ecommerceStatus,
  isValidEcommerceQuantity,
} from "../utils/ecommerce";
import { EcommerceStatusBadge } from "../components/EcommerceStock";

// Warehouse names for the dropdown - restricted to Warehouse and Brides Berry
const WAREHOUSES = [
  "Warehouse",
  "Brides Berry"
];

const ItemStockManagement = () => {
  const isSidebarOpen = useSidebar();
  const { id, itemId } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const stockType = (searchParams.get("type") || "accounting").toLowerCase();
  const [itemGroup, setItemGroup] = useState(null);
  const [item, setItem] = useState(null);
  const [loading, setLoading] = useState(false);
  const [copiedField, setCopiedField] = useState(null);
  const [stockRows, setStockRows] = useState([
    { warehouse: "", openingStock: "0", openingStockValue: "0", physicalOpeningStock: "0" }
  ]);
  const [warehouses, setWarehouses] = useState([]);
  // Website quantity ("" = not on the website)
  const [ecomQty, setEcomQty] = useState("");
  const ecomInputRef = useRef(null);
  const ecomFocusedRef = useRef(false);
  const focusEcommerce = searchParams.get("focus") === "ecommerce";

  const loadEcommerceQty = (stocks) => {
    const row = findEcommerceRow(stocks);
    setEcomQty(row ? String(ecommerceOnHand(row)) : "");
  };
  
  // Set warehouses to the specified list
  useEffect(() => {
    // Sort warehouses: "Warehouse" first, then alphabetically
    const sortedWarehouses = [...WAREHOUSES].sort((a, b) => {
      if (a === "Warehouse") return -1;
      if (b === "Warehouse") return 1;
      return a.localeCompare(b);
    });
    setWarehouses(sortedWarehouses);
  }, []);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const API_URL = baseUrl?.baseUrl?.replace(/\/$/, "") || "http://localhost:7000";
        const timestamp = new Date().getTime();
        const response = await fetch(`${API_URL}/api/shoe-sales/item-groups/${id}?_=${timestamp}`);
        
        if (!response.ok) {
          throw new Error("Failed to fetch item group");
        }
        
        const data = await response.json();
        setItemGroup(data);
        
        // Find the specific item
        if (data.items && Array.isArray(data.items)) {
          const foundItem = data.items.find(i => (i._id || i.id) === itemId);
          if (foundItem) {
            setItem(foundItem);
            loadEcommerceQty(foundItem.warehouseStocks);
            // Load existing warehouse stocks if available
            if (foundItem.warehouseStocks && Array.isArray(foundItem.warehouseStocks) && foundItem.warehouseStocks.length > 0) {
              const existingRows = foundItem.warehouseStocks
                .filter(stock => stock.warehouse && WAREHOUSES.includes(stock.warehouse))
                .map(stock => {
                  const stockOnHandValue = parseFloat(stock.stockOnHand) || 0;
                  const physicalStockOnHandValue = parseFloat(stock.physicalStockOnHand) || 0;
                  
                  return {
                    warehouse: stock.warehouse || "",
                    openingStock: stockOnHandValue.toString(),
                    openingStockValue: stock.openingStockValue?.toString() || "0",
                    physicalOpeningStock: physicalStockOnHandValue.toString()
                  };
                });
              
              if (existingRows.length > 0) {
                setStockRows(existingRows);
              }
            }
          }
        }
      } catch (error) {
        console.error("Error fetching item:", error);
        setItemGroup(null);
        setItem(null);
      }
    };

    if (id && itemId) {
      fetchData();
    }
  }, [id, itemId]);

  // Listen for stock update events
  useEffect(() => {
    const handleStockUpdate = (event) => {
      const itemIds = event.detail?.itemIds || [];
      const itemNames = event.detail?.items || [];
      
      const currentItemId = (item?._id || item?.id)?.toString();
      const currentItemName = item?.name;
      
      const isAffected = itemIds.some(id => id?.toString() === currentItemId) ||
                        itemNames.some(name => name === currentItemName);
      
      if (isAffected) {
        const API_URL = baseUrl?.baseUrl?.replace(/\/$/, "") || "http://localhost:7000";
        fetch(`${API_URL}/api/shoe-sales/item-groups/${id}`)
          .then(res => res.json())
          .then(data => {
            setItemGroup(data);
            if (data.items && Array.isArray(data.items)) {
              const foundItem = data.items.find(i => (i._id || i.id) === itemId);
              if (foundItem) {
                setItem(foundItem);
                loadEcommerceQty(foundItem.warehouseStocks);
                if (foundItem.warehouseStocks && Array.isArray(foundItem.warehouseStocks) && foundItem.warehouseStocks.length > 0) {
                  const existingRows = foundItem.warehouseStocks
                    .filter(stock => stock.warehouse && WAREHOUSES.includes(stock.warehouse))
                    .map(stock => {
                      const stockOnHandValue = parseFloat(stock.stockOnHand) || 0;
                      const physicalStockOnHandValue = parseFloat(stock.physicalStockOnHand) || 0;
                      
                      return {
                        warehouse: stock.warehouse || "",
                        openingStock: stockOnHandValue.toString(),
                        openingStockValue: stock.openingStockValue?.toString() || "0",
                        physicalOpeningStock: physicalStockOnHandValue.toString()
                      };
                    });
                  
                  if (existingRows.length > 0) {
                    setStockRows(existingRows);
                  }
                }
              }
            }
          })
          .catch(err => console.error("Error refreshing item after stock update:", err));
      }
    };

    window.addEventListener("stockUpdated", handleStockUpdate);
    return () => {
      window.removeEventListener("stockUpdated", handleStockUpdate);
    };
  }, [id, itemId, item]);

  // Opened from "Add to E-commerce": scroll to the e-commerce section once
  useEffect(() => {
    if (!focusEcommerce || !item || ecomFocusedRef.current) return;
    ecomFocusedRef.current = true;
    document.getElementById("ecommerce-stock")?.scrollIntoView({ behavior: "smooth", block: "center" });
    ecomInputRef.current?.focus({ preventScroll: true });
  }, [focusEcommerce, item]);

  const handleAddRow = () => {
    setStockRows([...stockRows, { warehouse: "", openingStock: "0", openingStockValue: "0", physicalOpeningStock: "0" }]);
  };

  const handleDeleteRow = (index) => {
    if (stockRows.length > 1) {
      const newRows = stockRows.filter((_, i) => i !== index);
      setStockRows(newRows);
    }
  };

  const handleInputChange = (index, field, value) => {
    const newRows = [...stockRows];
    newRows[index][field] = value;
    setStockRows(newRows);
  };

  const handleCopyToAll = (field) => {
    if (stockRows.length > 0) {
      const value = stockRows[0][field];
      const newRows = stockRows.map(row => ({ ...row, [field]: value }));
      setStockRows(newRows);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 1500);
    }
  };

  // Quick calculations for stats bar
  const totalStock = useMemo(() => {
    const storeTotal = stockRows.reduce((sum, r) => sum + (parseFloat(r.openingStock) || 0), 0);
    return storeTotal + (parseFloat(ecomQty) || 0);
  }, [stockRows, ecomQty]);

  const configuredBranchesCount = useMemo(() => {
    const storeCount = stockRows.filter(r => r.warehouse && r.warehouse.trim() !== "").length;
    return storeCount + (ecomQty.toString().trim() !== "" ? 1 : 0);
  }, [stockRows, ecomQty]);

  const handleSave = async () => {
    const ecomInput = ecomQty.toString().trim();
    if (ecomInput !== "" && !isValidEcommerceQuantity(ecomInput)) {
      alert("E-commerce quantity must be a whole number, 0 or more.");
      return;
    }
    try {
      setLoading(true);
      const API_URL = baseUrl?.baseUrl?.replace(/\/$/, "") || "http://localhost:7000";
      
      // Start from the existing entries so stock in other stores (not shown in this form) is preserved
      const byWarehouse = new Map();
      (item?.warehouseStocks || []).forEach(ws => {
        if (ws && ws.warehouse) byWarehouse.set(ws.warehouse, { ...ws });
      });

      const setStock = (warehouse, qty) => {
        const current = byWarehouse.get(warehouse) || { warehouse };
        current.openingStock = qty;
        current.openingStockValue = 0;
        current.stockOnHand = qty;
        current.availableForSale = qty;
        current.physicalOpeningStock = qty;
        current.physicalStockOnHand = qty;
        current.physicalAvailableForSale = qty;
        byWarehouse.set(warehouse, current);
      };

      // Editable warehouses removed from the form are set to 0
      const formWarehouses = new Set(stockRows.map(r => r.warehouse).filter(Boolean));
      WAREHOUSES.forEach(wh => {
        if (byWarehouse.has(wh) && !formWarehouses.has(wh)) setStock(wh, 0);
      });

      stockRows
        .filter(row => row.warehouse && row.warehouse.trim() !== "")
        .forEach(row => setStock(row.warehouse, parseFloat(row.openingStock) || 0));

      // E-commerce stock. Blank keeps an item that is not on the website off it;
      // blank on an item already on the website sets it to 0.
      const savedEcomRow = findEcommerceRow(item?.warehouseStocks);
      if (ecomInput !== "" || savedEcomRow) {
        setStock(savedEcomRow?.warehouse || ECOMMERCE_WAREHOUSE, ecomInput === "" ? 0 : parseInt(ecomInput, 10));
      }

      // Keep zero-stock entries: an empty list makes the backend restore the old stock
      const stockData = Array.from(byWarehouse.values());

      const updatedItems = itemGroup.items.map(i => {
        const currentItemId = (i._id || i.id || "").toString();
        const targetItemId = itemId.toString();
        if (currentItemId === targetItemId) {
          return {
            ...i,
            _id: i._id || i.id,
            id: i.id || i._id,
            warehouseStocks: stockData,
            isActive: i.isActive !== undefined ? i.isActive : true
          };
        }
        return i;
      });

      const currentUser = JSON.parse(localStorage.getItem("rootfinuser")) || {};
      const changedBy = currentUser.username || currentUser.locName || "System";

      const updatePayload = {
        name: itemGroup.name,
        sku: itemGroup.sku || "",
        itemType: itemGroup.itemType || "goods",
        unit: itemGroup.unit || "",
        manufacturer: itemGroup.manufacturer || "",
        brand: itemGroup.brand || "",
        taxPreference: itemGroup.taxPreference || "taxable",
        intraStateTaxRate: itemGroup.intraStateTaxRate || "",
        interStateTaxRate: itemGroup.interStateTaxRate || "",
        inventoryValuationMethod: itemGroup.inventoryValuationMethod || "",
        createAttributes: itemGroup.createAttributes !== undefined ? itemGroup.createAttributes : true,
        attributeRows: itemGroup.attributeRows || [],
        sellable: itemGroup.sellable !== undefined ? itemGroup.sellable : true,
        purchasable: itemGroup.purchasable !== undefined ? itemGroup.purchasable : true,
        trackInventory: itemGroup.trackInventory !== undefined ? itemGroup.trackInventory : false,
        items: updatedItems,
        stock: itemGroup.stock || 0,
        reorder: itemGroup.reorder || "",
        isActive: itemGroup.isActive !== undefined ? itemGroup.isActive : true,
        itemId: itemId,
        changedBy: changedBy,
      };

      const response = await fetch(`${API_URL}/api/shoe-sales/item-groups/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updatePayload),
      });

      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.message || payload?.errors?.join(", ") || "Failed to save stock data");
      }
      
      const successMsg = "Stock data saved successfully!";
      navigate(`/shoe-sales/item-groups/${id}/items/${itemId}?stocksUpdated=true&skipWarehouseFilter=true&message=${encodeURIComponent(successMsg)}`, { replace: true });
    } catch (error) {
      console.error("Error saving stock:", error);
      alert(error.message || "Failed to save stock data. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  useEnterToSave(() => handleSave(), loading);

  if (!itemGroup || !item) {
    return (
      <div className={`transition-all duration-300 p-8 bg-[#f8fafc] min-h-screen ${isSidebarOpen ? 'ml-64' : 'ml-0'}`}>
        <div className="rounded-2xl border border-slate-200/80 bg-white shadow-sm p-12 text-center max-w-lg mx-auto">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center mx-auto mb-4 text-slate-400">
            <Package size={24} />
          </div>
          <p className="text-base font-semibold text-slate-800">Item not found</p>
          <p className="text-sm text-slate-500 mt-1">Unable to load item stock details.</p>
          <button
            onClick={() => navigate(-1)}
            className="mt-6 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 transition-all"
          >
            <ArrowLeft size={16} />
            <span>Go Back</span>
          </button>
        </div>
      </div>
    );
  }

  const savedEcomRow = findEcommerceRow(item.warehouseStocks);
  const isItemActive = itemGroup.isActive !== false && item.isActive !== false;

  return (
    <div className={`transition-all duration-300 p-6 md:p-8 bg-[#f8fafc] min-h-screen ${isSidebarOpen ? 'ml-64' : 'ml-0'}`}>
      <div className="max-w-4xl mx-auto space-y-6">
        
        {/* Main Card */}
        <div className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_10px_35px_-15px_rgba(0,0,0,0.06)] overflow-hidden">
          
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 px-6 sm:px-8 py-5 bg-gradient-to-r from-white via-white to-slate-50/50">
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-slate-900 text-white flex items-center justify-center shadow-xs">
                <Store size={20} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-xl font-bold text-slate-900 tracking-tight">
                    {item.name || item.itemName || "Item Stock Management"}
                  </h1>
                  {item.sku && (
                    <span className="text-[11px] font-semibold uppercase tracking-wider bg-slate-100 text-slate-600 px-2 py-0.5 rounded-md border border-slate-200/60">
                      SKU: {item.sku}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-2">
                  <span>Group: <strong className="text-slate-700 font-medium">{itemGroup.name}</strong></span>
                  {item.size && (
                    <>
                      <span>•</span>
                      <span>Size: <strong className="text-slate-700 font-medium">{item.size}</strong></span>
                    </>
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => navigate(`/shoe-sales/item-groups/${id}/items/${itemId}`)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 shadow-2xs hover:bg-slate-100 hover:text-slate-800 transition-all"
                title="Close"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          {/* Stats Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 px-6 sm:px-8 py-4 bg-slate-50/60 border-b border-slate-100">
            <div className="bg-white rounded-xl p-3.5 border border-slate-200/70 shadow-2xs flex items-center justify-between">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">Configured Locations</p>
                <p className="text-lg font-bold text-slate-900 mt-0.5">{configuredBranchesCount} / {WAREHOUSES.length + 1}</p>
              </div>
              <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
                <Store size={16} />
              </div>
            </div>

            <div className="bg-white rounded-xl p-3.5 border border-slate-200/70 shadow-2xs flex items-center justify-between">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">Total Stock</p>
                <p className="text-lg font-bold text-slate-900 mt-0.5">{totalStock} <span className="text-xs font-normal text-slate-400">units</span></p>
              </div>
              <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                <Package size={16} />
              </div>
            </div>
          </div>

          {/* Table Content */}
          <div className="p-6 sm:p-8">
            <div className="overflow-hidden rounded-xl border border-slate-200/90 shadow-2xs">
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200">
                  <thead className="bg-slate-50/90">
                    <tr>
                      <th scope="col" className="px-5 py-3.5 text-left text-[11px] font-bold uppercase tracking-wider text-slate-600 w-1/2">
                        Store / Warehouse
                      </th>
                      <th scope="col" className="px-5 py-3.5 text-left text-[11px] font-bold uppercase tracking-wider text-slate-600">
                        <div className="flex items-center justify-between gap-2">
                          <span>Opening Stock</span>
                          <button
                            type="button"
                            onClick={() => handleCopyToAll("openingStock")}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-semibold rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-300 shadow-2xs transition-all active:scale-95"
                          >
                            {copiedField === "openingStock" ? (
                              <>
                                <Check size={12} className="text-emerald-600" />
                                <span className="text-emerald-600">Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy size={11} className="text-slate-400" />
                                <span>Copy All</span>
                              </>
                            )}
                          </button>
                        </div>
                      </th>
                      <th scope="col" className="px-4 py-3.5 text-center text-[11px] font-bold uppercase tracking-wider text-slate-600 w-16">
                        Action
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {stockRows.map((row, index) => (
                      <tr key={index} className="hover:bg-slate-50/70 transition-colors">
                        <td className="px-5 py-3.5">
                          <select
                            value={row.warehouse}
                            onChange={(e) => handleInputChange(index, "warehouse", e.target.value)}
                            className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 focus:border-slate-400 focus:outline-none focus:ring-3 focus:ring-slate-100 transition-all shadow-2xs"
                          >
                            <option value="">Select Store</option>
                            {warehouses.map((wh, idx) => (
                              <option key={idx} value={wh}>{wh}</option>
                            ))}
                          </select>
                        </td>
                        <td className="px-5 py-3.5">
                          <input
                            type="number"
                            value={row.openingStock}
                            onChange={(e) => handleInputChange(index, "openingStock", e.target.value)}
                            className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 focus:border-slate-400 focus:outline-none focus:ring-3 focus:ring-slate-100 transition-all shadow-2xs"
                            placeholder="0"
                            step="1"
                          />
                        </td>
                        <td className="px-4 py-3.5 text-center">
                          {stockRows.length > 1 ? (
                            <button
                              type="button"
                              onClick={() => handleDeleteRow(index)}
                              className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors mx-auto"
                              title="Delete Row"
                            >
                              <Trash2 size={16} />
                            </button>
                          ) : (
                            <span className="text-slate-300 text-xs">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Add New Row Button */}
            <div className="mt-4 flex items-center justify-between">
              <button
                type="button"
                onClick={handleAddRow}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-2xs transition-all hover:bg-slate-50 hover:border-slate-300 active:scale-[0.99]"
              >
                <Plus size={16} className="text-slate-500" />
                <span>Add Store Row</span>
              </button>
            </div>

            {/* E-commerce Stock */}
            <div id="ecommerce-stock" className="mt-8 rounded-xl border border-violet-200 bg-violet-50/40 p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 shrink-0 rounded-xl bg-violet-600 text-white flex items-center justify-center shadow-xs">
                    <Globe size={18} />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">E-commerce Stock</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Units the website can sell. Kept separate from the store stock above; website orders take from here.
                    </p>
                  </div>
                </div>
                <EcommerceStatusBadge status={ecommerceStatus(item.warehouseStocks, isItemActive)} className="rounded-md" />
              </div>
              <div className="mt-5 flex flex-wrap items-end gap-x-6 gap-y-3">
                <label className="block w-full sm:w-56">
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1.5">Quantity for website</span>
                  <input
                    ref={ecomInputRef}
                    type="number"
                    min="0"
                    step="1"
                    inputMode="numeric"
                    value={ecomQty}
                    onChange={(e) => setEcomQty(e.target.value)}
                    placeholder={savedEcomRow ? "0" : "Not on website"}
                    className="w-full rounded-xl border border-violet-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 focus:border-violet-400 focus:outline-none focus:ring-3 focus:ring-violet-100 transition-all shadow-2xs"
                  />
                </label>
                <p className="text-xs text-slate-500 pb-3">
                  {savedEcomRow ? (
                    <>On website now: <strong className="text-slate-800">{ecommerceQuantity(savedEcomRow)}</strong> units</>
                  ) : (
                    "Not on the website yet. Enter a quantity to list it, or leave blank to keep it off."
                  )}
                </p>
              </div>
            </div>

            {/* Footer Actions */}
            <div className="mt-8 flex items-center justify-start gap-3 border-t border-slate-100 pt-6">
              <button
                type="button"
                onClick={handleSave}
                disabled={loading}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-6 py-2.5 text-sm font-semibold text-white shadow-xs transition-all hover:bg-slate-800 hover:shadow disabled:opacity-50 active:scale-[0.99]"
              >
                {loading ? (
                  <>
                    <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <span>Save Changes</span>
                )}
              </button>
              <button
                type="button"
                onClick={() => navigate(`/shoe-sales/item-groups/${id}/items/${itemId}`)}
                disabled={loading}
                className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white px-6 py-2.5 text-sm font-semibold text-slate-700 shadow-2xs transition-all hover:bg-slate-50 hover:border-slate-300 disabled:opacity-50"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ItemStockManagement;

