import { Globe, Plus } from "lucide-react";
import {
  ECOMMERCE_STATUS,
  ecommerceQuantity,
  ecommerceStatus,
  findEcommerceRow,
} from "../utils/ecommerce";

export const EcommerceStatusBadge = ({ status, className = "" }) => {
  const s = ECOMMERCE_STATUS[status] || ECOMMERCE_STATUS.not_listed;
  return (
    <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 border text-[11px] font-semibold whitespace-nowrap ${s.badge} ${className}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} />
      {s.label}
    </span>
  );
};

// Stock display card: what the website can sell for one item.
export const EcommerceStockCard = ({ warehouseStocks, isActive = true, canManage = false, onManage, className = "rounded-lg" }) => {
  const row = findEcommerceRow(warehouseStocks);
  const status = ecommerceStatus(warehouseStocks, isActive);

  return (
    <div className={`border border-violet-200 bg-violet-50/50 p-5 flex flex-wrap items-center justify-between gap-4 ${className}`}>
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-10 h-10 shrink-0 rounded-lg bg-violet-600 text-white flex items-center justify-center">
          <Globe size={18} />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold text-gray-900">E-commerce</h3>
            <EcommerceStatusBadge status={status} className="rounded" />
          </div>
          <p className="text-xs text-gray-600 mt-0.5">
            Website stock, kept separate from Warehouse and Brides Berry. Website orders take from here.
          </p>
        </div>
      </div>

      <div className="flex items-center gap-5">
        <div className="text-right">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">Available online</p>
          <p className="text-2xl font-bold font-mono text-gray-900 leading-tight">
            {row ? ecommerceQuantity(row) : "—"}
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={onManage}
            className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-violet-700 cursor-pointer"
          >
            <Plus size={16} />
            <span>{row ? "Update E-commerce Stock" : "Add to E-commerce"}</span>
          </button>
        )}
      </div>
    </div>
  );
};
