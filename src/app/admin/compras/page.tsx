"use client";
import PurchaseQuantityInput from '@/components/admin/PurchaseQuantityInput';
import {suggestedPurchaseUnit,purchaseUnitNote} from '@/lib/purchaseUnits';
import { productUseLabel, type InsumoUse } from '@/lib/productUses';
import PurchaseSourceReview from '@/components/admin/PurchaseSourceReview';
import SupplierOrderItemPicker from '@/components/admin/SupplierOrderItemPicker';
import { plasticPriceName, plasticPriceSupplier, type PlasticPurchasePrices } from '@/lib/plasticPurchasePrices';
import { moneyRound } from '@/lib/purchaseReconciliation';
import ErpDateInput from '@/components/ui/ErpDateInput';


import React, { useState, useEffect, useRef, useMemo } from "react";
import { supabase } from "@/lib/supabase";
import { createAuthenticatedRequester } from "@/lib/authenticatedRequest";
import { resolveDailyCostProduct } from '@/lib/costs/model';
import { treasuryToday } from "@/lib/treasuryTransactionTime";
import { 
  Truck, 
  Plus, 
  Trash2, 
  Save, 
  X, 
  FileText, 
  ListPlus, 
  Settings, 
  Loader2, 
  CheckCircle2, 
  HelpCircle,
  Link2,
  ChevronLeft,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  Layers,
  ArrowRightLeft,
  GitPullRequest,
  Columns,
  Info,
  Search,
  AlertTriangle,
  History,
  ShoppingBag,
  DollarSign,
  ClipboardList,
  Calendar,
  Check,
  Eye,
  Percent,
  Users,
  Scale,
  TrendingUp,
  XCircle,
  Edit,
  RefreshCw,
  RotateCcw,
  Sparkles
} from "lucide-react";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import PlanningDateInput from '@/components/finanzas/planning/PlanningDateInput';
import SupplierReceiptItems from '@/components/admin/SupplierReceiptItems';
import SupplierReceiptFiles from "@/components/admin/SupplierReceiptFiles";
import PurchaseReconciliation from '@/components/admin/PurchaseReconciliation';
import SupplierPurchaseOrderImageModal from "@/components/admin/SupplierPurchaseOrderImageModal";
import { formatPrice, formatDateDDMMYYYY } from "@/lib/utils";
import {
  buildReplenishmentAnalysis,
  summarizeReplenishmentWindows,
  computeItemMetricsForMode,
  DEFAULT_RADAR_CONFIG,
  REPLENISHMENT_RADAR_SETTING_ID,
  ReplenishmentItemResult,
  ReplenishmentWindowSummary,
  ReplenishmentRadarConfig,
  HistoryWindowMode,
  RawSaleRecord,
} from "@/lib/erp/replenishmentEngine";

interface Supplier {
  id: string;
  name: string;
  legal_name?: string;
  cuit?: string;
  base_discount_percentage: number;
  delivery_time_days: number;
  safety_stock_days?: number;
  bank_details?: {
    bank_name?: string;
    account_number?: string;
    cbu?: string;
    alias?: string;
  };
  created_at: string;
  business_unit?: string;
  contacts?: string;
  phone?: string;
  address?: string;
  locality?: string;
  gps_location?: string;
  notes?: string;
  delivery_time_text?: string;
  main_products?: string;
  discount_1?: number;
  discount_2?: number;
  surcharges?: number;
  discount_cash?: number;
  bonus_coef?: number;
}

interface PriceList {
  id: string;
  supplier_id: string;
  list_number: string;
  list_date: string;
  is_active: boolean;
  created_at: string;
}

interface Product {
  id: string;
  name: string;
  sku?: string;
  price: number;
  fixed_price: boolean;
  markup_percentage: number;
  markup_wholesale_percentage: number;
  category?: string;
  brand?: string;
  parent_id?: string | null;
  variant_type?: string;
  stock_physical?: number;
  production_type?: 'comprado' | 'fabricado' | 'ensamblado';
  is_insumo?: boolean;
  insumo_use?: InsumoUse;
  labor_cost?: number;
  overhead_cost?: number;
  cost_price?: number;
  unified_cost?: number | null;
  is_generic?: boolean;
  mapped_real_product_id?: string | null;
}

interface ProductCostAlert {
  id: string;
  product_id: string;
  purchase_id: string;
  catalog_cost: number | null;
  purchase_cost: number;
  status: 'Pendiente' | 'Ignorada' | 'Actualizada';
  created_at: string;
  product?: {
    id: string;
    name: string;
    sku?: string;
    price?: number;
  };
  purchase?: {
    id: string;
    invoice_number: string;
    supplier?: {
      id: string;
      name: string;
    };
  };
}

interface SupplierPurchase {
  id: string;
  supplier_id: string;
  invoice_number: string;
  purchase_date: string;
  due_date?: string;
  total_amount: number;
  paid_amount: number;
  currency: 'ARS' | 'USD';
  status: 'Pendiente' | 'Parcial' | 'Pagado' | 'Anulado';
  notes?: string;
  created_at: string;
  cost_center_id?: string;
  cost_centers?: {
    id: string;
    name: string;
    code: string;
  };
  supplier?: {
    name: string;
  };
  document_type?: 'Factura' | 'Nota de Crédito' | 'Remito';
  purchase_order_id?: string;
  purchase_reception_id?: string;
  purchase_orders?: {
    oc_code: string;
  };
}

interface PaymentMethod {
  id: string;
  name: string;
  surcharge_percentage: number;
  is_active: boolean;
}

function receptionOrderCodes(reception: any): string {
  const codes = new Set<string>();
  if (reception.purchase_orders?.oc_code) codes.add(reception.purchase_orders.oc_code);
  for (const link of reception.purchase_reception_orders || []) {
    if (link.purchase_orders?.oc_code) codes.add(link.purchase_orders.oc_code);
  }
  for (const item of reception.purchase_reception_items || []) {
    const code = item.purchase_order_items?.purchase_orders?.oc_code;
    if (code) codes.add(code);
  }
  return codes.size ? [...codes].join(', ') : 'Sin OC de origen';
}

const DatePickerDDMMYYYY = ({
  value,
  onChange,
  required = false,
  className = "text-xs"
}: {
  value: string;
  onChange: (val: string) => void;
  required?: boolean;
  className?: string;
}) => {
  const formatDisplayDate = (val: string) => {
    if (!val) return "";
    const parts = val.split("-");
    if (parts.length === 3) {
      return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
    return val;
  };

  const hiddenInputRef = React.useRef<HTMLInputElement>(null);

  const handleOpenPicker = () => {
    if (hiddenInputRef.current) {
      try {
        hiddenInputRef.current.showPicker();
      } catch (err) {
        hiddenInputRef.current.focus();
      }
    }
  };

  return (
    <div className="relative w-full cursor-pointer" onClick={handleOpenPicker}>
      <input
        type="text"
        readOnly
        required={required}
        value={value ? formatDisplayDate(value) : ""}
        placeholder="dd/mm/aaaa"
        className={`w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 font-bold cursor-pointer text-slate-800 pr-10 focus:ring-2 focus:ring-brand-500/10 outline-none transition-all ${className}`}
      />
      <input
        ref={hiddenInputRef}
        type="date"
        required={required}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="absolute opacity-0 pointer-events-none w-0 h-0"
      />
      {value && !required && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onChange("");
          }}
          className="absolute right-9 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 z-10 p-1 rounded-full hover:bg-slate-200/50"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
      <Calendar className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
    </div>
  );
};

export default function ComprasAdminPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const [activeSubTab, setActiveSubTab] = useState<'suppliers' | 'pricelists' | 'relations' | 'purchases_history' | 'alerts' | 'hold_orders' | 'claims_exchanges' | 'boms' | 'production' | 'insumos' | 'make_vs_buy' | 'bom_explorer' | 'purchase_orders' | 'receptions' | 'purchase_calculator'>('purchase_orders');
  const [loading, setLoading] = useState(true);
  const [purchaseAccessLoaded, setPurchaseAccessLoaded] = useState(false);
  const [isPurchaseAdmin, setIsPurchaseAdmin] = useState(false);
  const [isPurchaseOperator, setIsPurchaseOperator] = useState(false);
  const [isPurchaseOrderViewer, setIsPurchaseOrderViewer] = useState(false);

  // Costos & BOM (Recetas) States
  const [selectedBomProductId, setSelectedBomProductId] = useState("");
  const [bomComponents, setBomComponents] = useState<any[]>([]);
  const [loadingBom, setLoadingBom] = useState(false);
  const [bomComponentSearch, setBomComponentSearch] = useState("");
  const [selectedComponentId, setSelectedComponentId] = useState("");
  const [bomComponentQuantity, setBomComponentQuantity] = useState("1");
  const [bomComponentWaste, setBomComponentWaste] = useState("0");
  const [bomLaborCost, setBomLaborCost] = useState("");
  const [bomOverheadCost, setBomOverheadCost] = useState("");
  const [savingBomCosts, setSavingBomCosts] = useState(false);
  const [bomFilterType, setBomFilterType] = useState<'production' | 'comprado' | 'all'>('production');

  // Make vs Buy & Supplier Comparison States
  const [compareProductId, setCompareProductId] = useState("");
  const [supplierComparisonItems, setSupplierComparisonItems] = useState<any[]>([]);
  const [loadingComparison, setLoadingComparison] = useState(false);
  const [makeVsBuySubTab, setMakeVsBuySubTab] = useState<'make_vs_buy_kpis' | 'supplier_comparison'>('make_vs_buy_kpis');
  const [allBoms, setAllBoms] = useState<any[]>([]);
  
  // Órdenes de Producción States
  const [prodProductId, setProdProductId] = useState("");
  const [prodQuantity, setProdQuantity] = useState("1");
  const [prodNotes, setProdNotes] = useState("");
  const [prodComponents, setProdComponents] = useState<any[]>([]);
  const [isRegisteringProduction, setIsRegisteringProduction] = useState(false);
  
  // Insumos States
  const [insumosSearchQuery, setInsumosSearchQuery] = useState("");
  const [selectedInsumoToAdjust, setSelectedInsumoToAdjust] = useState<any | null>(null);
  const [insumoAdjustQty, setInsumoAdjustQty] = useState("1");
  const [insumoAdjustType, setInsumoAdjustType] = useState<'ingreso' | 'egreso'>('ingreso');
  const [isAdjustingInsumo, setIsAdjustingInsumo] = useState(false);
  const [selectedGenericToMap, setSelectedGenericToMap] = useState<any | null>(null);
  const [newMappedRealProductId, setNewMappedRealProductId] = useState("");
  const [isUpdatingMapping, setIsUpdatingMapping] = useState(false);

  // BOM Explorer States
  const [bomExplorerTab, setBomExplorerTab] = useState<'tree' | 'compare' | 'where_used'>('tree');
  const [explorerProductId, setExplorerProductId] = useState("");
  const [explorerExpandedCategories, setExplorerExpandedCategories] = useState<Record<string, boolean>>({
    'Resinas': true,
    'Accesorios y Conexiones': true,
    'Etiquetas y Embalaje': true,
    'Costos de Fabricación': true,
    'Otros': true
  });
  const [compareProductAId, setCompareProductAId] = useState("");
  const [compareProductBId, setCompareProductBId] = useState("");
  const [reverseInsumoId, setReverseInsumoId] = useState("");

  // USD exchange rate & multi-currency states
  const [usdExchangeRate, setUsdExchangeRate] = useState<number>(1465);
  const [newPlCurrency, setNewPlCurrency] = useState<'ARS' | 'USD'>('ARS');
  const [isUpdatingUsdRate, setIsUpdatingUsdRate] = useState(false);
  const [tempUsdRate, setTempUsdRate] = useState("1465");

  // Lists
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [pricelists, setPricelists] = useState<PriceList[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [relations, setRelations] = useState<any[]>([]);
  const [costAlertsError, setCostAlertsError] = useState('');
  const [alerts, setAlerts] = useState<ProductCostAlert[]>([]);
  const [holdOrders, setHoldOrders] = useState<any[]>([]);
  const [purchases, setPurchases] = useState<SupplierPurchase[]>([]);
  const [claims, setClaims] = useState<any[]>([]);
  const [searchClaimTerm, setSearchClaimTerm] = useState("");
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [openRegister, setOpenRegister] = useState<any>(null);

  // --- Purchase Orders & Receptions States ---
  const [purchaseOrders, setPurchaseOrders] = useState<any[]>([]);
  const [loadingPOs, setLoadingPOs] = useState(false);
  const [selectedPO, setSelectedPO] = useState<any | null>(null);
  const [poItemsDetail, setPoItemsDetail] = useState<any[]>([]);
  const [loadingPoDetail, setLoadingPoDetail] = useState(false);
  const [showSupplierPOImage, setShowSupplierPOImage] = useState(false);
  const [showNewPOModal, setShowNewPOModal] = useState(false);
  const [selectedPoIdsForMerge, setSelectedPoIdsForMerge] = useState<string[]>([]);
  const [showMergePOModal, setShowMergePOModal] = useState(false);
  const [mergePreview, setMergePreview] = useState<{
    targetPo: any;
    absorbedPos: any[];
    combinedItems: any[];
    totalAmount: number;
  } | null>(null);
  const [isMerging, setIsMerging] = useState(false);

  const [filterPoStatus, setFilterPoStatus] = useState<string>("activas");
  const [filterPoSupplierIds, setFilterPoSupplierIds] = useState<string[]>([]);
  const [supplierSearchQuery, setSupplierSearchQuery] = useState("");
  const [showSupplierDropdown, setShowSupplierDropdown] = useState(false);
  const [expandedPoIds, setExpandedPoIds] = useState<Record<string, boolean>>({});
  const [poItemsMap, setPoItemsMap] = useState<Record<string, any[]>>({});
  const [loadingPoItemsMap, setLoadingPoItemsMap] = useState<Record<string, boolean>>({});

  const togglePoExpand = async (poId: string) => {
    const isExpanded = !expandedPoIds[poId];
    setExpandedPoIds(prev => ({ ...prev, [poId]: isExpanded }));

    if (isExpanded && !poItemsMap[poId]) {
      setLoadingPoItemsMap(prev => ({ ...prev, [poId]: true }));
      try {
        const { data, error } = await supabase
          .from('purchase_order_items')
          .select('*, product:products(id, name, sku)')
          .eq('purchase_order_id', poId);
        if (error) throw error;
        setPoItemsMap(prev => ({ ...prev, [poId]: data || [] }));
      } catch (err: any) {
        console.error("Error fetching PO items:", err);
      } finally {
        setLoadingPoItemsMap(prev => ({ ...prev, [poId]: false }));
      }
    }
  };

  // New PO Form states
  const [poSupplierId, setPoSupplierId] = useState("");
  const [poSupplierSearchText, setPoSupplierSearchText] = useState("");
  const [isPoSupplierDropdownOpen, setIsPoSupplierDropdownOpen] = useState(false);
  const [poCode, setPoCode] = useState("");
  const formatPoAmount=(amount:number,currency?:string|null)=>`${currency||'ARS'} ${Number(amount||0).toLocaleString('es-AR',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
  const [poCurrency,setPoCurrency]=useState("ARS");
  const [poExchangeRate, setPoExchangeRate] = useState('');
  const [poPlasticPrices, setPoPlasticPrices] = useState<{ supplierId: string; data: PlasticPurchasePrices | null } | null>(null);
  const [poPaymentCondition, setPoPaymentCondition] = useState("Efectivo");
  const [poPaymentTermDays, setPoPaymentTermDays] = useState("0");
  const [poEstimatedDeliveryDate, setPoEstimatedDeliveryDate] = useState("");
  const [poNotes, setPoNotes] = useState("");
  const [poItems, setPoItems] = useState<any[]>([]); // { productId, rawProductName, quantityOrdered, unitCost }

  // Edit PO States
  const [showEditPOModal, setShowEditPOModal] = useState(false);
  const [editingPO, setEditingPO] = useState<any | null>(null);
  const [editPoSupplierId, setEditPoSupplierId] = useState("");
  const [editPoSupplierSearchText, setEditPoSupplierSearchText] = useState("");
  const [isEditPoSupplierDropdownOpen, setIsEditPoSupplierDropdownOpen] = useState(false);
  const [editPoCode, setEditPoCode] = useState("");
  const [editPoCurrency,setEditPoCurrency]=useState("ARS");
  const [editPoPaymentCondition, setEditPoPaymentCondition] = useState("Efectivo");
  const [editPoPaymentTermDays, setEditPoPaymentTermDays] = useState("0");
  const [editPoEstimatedDeliveryDate, setEditPoEstimatedDeliveryDate] = useState("");
  const [editPoNotes, setEditPoNotes] = useState("");
  const [editPoItems, setEditPoItems] = useState<any[]>([]); // { id, productId, rawProductName, sku, quantityOrdered, quantityReceived, unitCost, status, isNew }
  const [editDeletedItemIds, setEditDeletedItemIds] = useState<string[]>([]);
  const [editPoProductSearchText, setEditPoProductSearchText] = useState("");
  const [isEditPoProductDropdownOpen, setIsEditPoProductDropdownOpen] = useState(false);
  const [isSavingEditPO, setIsSavingEditPO] = useState(false);

  // Receptions States
  const [receptions, setReceptions] = useState<any[]>([]);
  const [reconciliationTarget, setReconciliationTarget] = useState<{supplierId?:string;receiptId?:string}|null>(null);
  const [loadingReceptions, setLoadingReceptions] = useState(false);
  const [selectedReception, setSelectedReception] = useState<any | null>(null);
  const [receptionItemsDetail, setReceptionItemsDetail] = useState<any[]>([]);
  const [loadingRecDetail, setLoadingRecDetail] = useState(false);
  const [showNewReceptionModal, setShowNewReceptionModal] = useState(false);

  // Edit Reception States
  const [editingReception, setEditingReception] = useState<any | null>(null);
  const [showEditReceptionModal, setShowEditReceptionModal] = useState(false);
  const [loadingEditReception, setLoadingEditReception] = useState(false);
  const [savingEditReception, setSavingEditReception] = useState(false);
  const [editRecSlip, setEditRecSlip] = useState("");
  const [editRecDate, setEditRecDate] = useState(treasuryToday());
  const [editRecCurrency, setEditRecCurrency] = useState<'ARS' | 'USD'>('ARS');
  const [editRecNotes, setEditRecNotes] = useState("");
  const [editRecReason, setEditRecReason] = useState("");
  const [editRecUpdateStock, setEditRecUpdateStock] = useState(false);
  const [editRecAlignPO, setEditRecAlignPO] = useState(false);
  const [editRecScrapExchange, setEditRecScrapExchange] = useState(false);
  const [editRecItems, setEditRecItems] = useState<any[]>([]);
  const [editRecError, setEditRecError] = useState("");

  const poReceptionsMap = React.useMemo(() => {
    const map = new Map<string, any[]>();
    const add = (poId: string | null | undefined, rec: any) => {
      if (!poId) return;
      const list = map.get(poId) || [];
      if (!list.some((r) => r.id === rec.id)) {
        list.push(rec);
        map.set(poId, list);
      }
    };
    for (const rec of receptions) {
      add(rec.purchase_order_id, rec);
      for (const link of rec.purchase_reception_orders || []) {
        add(link.purchase_order_id, rec);
      }
    }
    return map;
  }, [receptions]);

  const receiptApi = useRef(createAuthenticatedRequester(supabase));
  const poSupplierName = suppliers.find(s => s.id === poSupplierId)?.name || '';
  const poPlasticSupplier = plasticPriceSupplier(poSupplierName);
  const poPricesReady = poPlasticPrices?.supplierId === poSupplierId;
  const poSupplierPrices = poPricesReady ? poPlasticPrices?.data : null;
  const poPriceListItems = useMemo(
    () => (poSupplierPrices?.articles || []).map(article => ({ name: article.name, priceUsd: article.price })),
    [poSupplierPrices],
  );
  const poOrderCurrency = poPlasticSupplier ? 'ARS' : poCurrency;
  const poRate = Number(poExchangeRate);
  const hasPoRate = Number.isFinite(poRate) && poRate > 0;
  const poUnitCost = (item: { priceUsd?: string; unitCost: number }) =>
    item.priceUsd === undefined ? item.unitCost : moneyRound(Number(item.priceUsd) * poRate);

  useEffect(() => {
    if (!showNewPOModal || !poPlasticSupplier) return;
    let active = true;
    const request = receiptApi.current;
    void request(`/api/admin/plastic-purchase-prices?supplier=${encodeURIComponent(poPlasticSupplier)}`)
      .then((data: PlasticPurchasePrices) => { if (active) setPoPlasticPrices({ supplierId: poSupplierId, data }); })
      .catch(() => { if (active) setPoPlasticPrices({ supplierId: poSupplierId, data: null }); });
    return () => { active = false; };
  }, [showNewPOModal, poPlasticSupplier, poSupplierId]);
  const receiptRequestId = useRef<string | null>(null);
  const receiptSaving = useRef(false);
  const [savingReception, setSavingReception] = useState(false);
  const [receptionFiles, setReceptionFiles] = useState<File[]>([]);
  const [receptionRecorded, setReceptionRecorded] = useState(false);
  const [receptionDate, setReceptionDate] = useState(treasuryToday());
  const [receptionCurrency, setReceptionCurrency] = useState<'ARS' | 'USD'>('ARS');

  // New Reception Form states
  const [receptionSupplierId, setReceptionSupplierId] = useState("");
  const [receptionSlipNumber, setReceptionSlipNumber] = useState("");
  const [selectedReceiptPOIds, setSelectedReceiptPOIds] = useState<string[]>([]);
  const [receptionPOIds, setReceptionPOIds] = useState<string[]>([]);
  const [receptionOrdersLoading, setReceptionOrdersLoading] = useState(false);
  const receptionOrderLoading = useRef(false);
  const [receptionNotes, setReceptionNotes] = useState("");
  const [receptionItems, setReceptionItems] = useState<any[]>([]); // { poItemId, productId, productName, quantityOrdered, quantityReceivedPrior, quantityReceivedNew, unitCost }
  const [receptionUpdateStock, setReceptionUpdateStock] = useState(false);
  const [receptionAlignPO, setReceptionAlignPO] = useState(false);
  const [receptionScrapExchange, setReceptionScrapExchange] = useState(false);

  // Importer States
  // --- Purchase Calculator States ---
  const [calcSupplierId, setCalcSupplierId] = useState("");
  const [calcSupplierSearchText, setCalcSupplierSearchText] = useState("");
  const [isCalcSupplierDropdownOpen, setIsCalcSupplierDropdownOpen] = useState(false);
  const [calcDaysToCover, setCalcDaysToCover] = useState("30");
  const [calcHistoryPeriod, setCalcHistoryPeriod] = useState("15");
  const [calcHistoryType, setCalcHistoryType] = useState<HistoryWindowMode>('auto');
  const [calcStartDate, setCalcStartDate] = useState("");
  const [calcEndDate, setCalcEndDate] = useState("");
  const [calcSeasonality, setCalcSeasonality] = useState("1.0");
  const [calcBudget, setCalcBudget] = useState("");
  const [calcMaxUnits, setCalcMaxUnits] = useState("");
  const [calcDeliveryGraceDays, setCalcDeliveryGraceDays] = useState("2");
  const [calcSmoothOutliers, setCalcSmoothOutliers] = useState(true);
  const [calcLoading, setCalcLoading] = useState(false);
  const [syncingCosts, setSyncingCosts] = useState(false);
  const [calcResults, setCalcResults] = useState<ReplenishmentItemResult[]>([]);
  const [calcWindowSummary, setCalcWindowSummary] = useState<ReplenishmentWindowSummary | null>(null);
  const [calcAverageCoverage, setCalcAverageCoverage] = useState(0);
  const [calcTotalCost, setCalcTotalCost] = useState(0);
  const [calcTargetDeliveryDate, setCalcTargetDeliveryDate] = useState("");
  const [showStaggeredModal, setShowStaggeredModal] = useState(false);
  const [staggeredInterval, setStaggeredInterval] = useState("15");
  const [staggeredDeliveriesCount, setStaggeredDeliveriesCount] = useState("4");
  const [unimportedStats, setUnimportedStats] = useState<{
    ordersCount: number;
    reservedUnits: number;
    salesUnits: number;
  } | null>(null);

  // --- Global Replenishment Radar States ---
  const [radarConfig, setRadarConfig] = useState<ReplenishmentRadarConfig>(DEFAULT_RADAR_CONFIG);
  const [radarConfigLoaded, setRadarConfigLoaded] = useState(false);
  const [radarTargetDaysInput, setRadarTargetDaysInput] = useState<string>(String(DEFAULT_RADAR_CONFIG.targetDays));
  const [showRadarSupplierModal, setShowRadarSupplierModal] = useState(false);
  const [radarSupplierSearch, setRadarSupplierSearch] = useState("");
  const [savingRadarConfig, setSavingRadarConfig] = useState(false);
  const [radarLoading, setRadarLoading] = useState(false);
  const [radarItems, setRadarItems] = useState<ReplenishmentItemResult[]>([]);
  const [radarWindowSummary, setRadarWindowSummary] = useState<ReplenishmentWindowSummary | null>(null);
  const [radarUrgencyFilter, setRadarUrgencyFilter] = useState<'all_actionable' | 'critical_shortage' | 'below_rop' | 'scheduled_replenishment'>('all_actionable');
  const [radarSelectedSupplierId, setRadarSelectedSupplierId] = useState<string>("ALL");
  const [radarGroupBySupplier, setRadarGroupBySupplier] = useState(true);
  const [radarSearchTerm, setRadarSearchTerm] = useState("");
  const [isRadarCollapsed, setIsRadarCollapsed] = useState(false);
  const [radarGeneratingPO, setRadarGeneratingPO] = useState(false);
  const [assistantViewMode, setAssistantViewMode] = useState<'global_radar' | 'supplier_simulator'>('global_radar');

  // Selection states
  const [selectedSupplierId, setSelectedSupplierId] = useState("");

  // Purchases History Filters & Pagination
  const [searchInvoiceNumber, setSearchInvoiceNumber] = useState("");
  const [searchOC, setSearchOC] = useState("");
  const [filterSupplierId, setFilterSupplierId] = useState("");
  const [filterDocumentType, setFilterDocumentType] = useState("");
  const [historyPage, setHistoryPage] = useState(1);
  const [supplierSearchText, setSupplierSearchText] = useState("");
  const [isSupplierDropdownOpen, setIsSupplierDropdownOpen] = useState(false);

  // Edit Purchase State
  const [editingPurchase, setEditingPurchase] = useState<any | null>(null);
  const [showEditPurchaseModal, setShowEditPurchaseModal] = useState(false);
  const [editInvoiceNumber, setEditInvoiceNumber] = useState("");
  const [editPurchaseDate, setEditPurchaseDate] = useState("");
  const [editTotalAmount, setEditTotalAmount] = useState(0);
  const [editDocumentType, setEditDocumentType] = useState("Factura");
  const [editStatus, setEditStatus] = useState("Pendiente");
  const [editNotes, setEditNotes] = useState("");
  const [editPOId, setEditPOId] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  // Searchable PO products states

  // Searchable Goods Reception states
  const [modalSupplierSearchText, setModalSupplierSearchText] = useState("");
  const [isModalSupplierDropdownOpen, setIsModalSupplierDropdownOpen] = useState(false);
  const [modalOCSearchText, setModalOCSearchText] = useState("");
  const [isModalOCDropdownOpen, setIsModalOCDropdownOpen] = useState(false);

  // Cost Alerts Filters & Sorting states
  const [alertFilterSupplierId, setAlertFilterSupplierId] = useState("");
  const [alertSupplierSearchText, setAlertSupplierSearchText] = useState("");
  const [isAlertSupplierDropdownOpen, setIsAlertSupplierDropdownOpen] = useState(false);
  const [alertSearchQuery, setAlertSearchQuery] = useState("");
  const [alertVariationFilter, setAlertVariationFilter] = useState("all"); // "all", "increase", "decrease"
  const [alertSortBy, setAlertSortBy] = useState("margin_loss"); // "margin_loss", "variation_pct", "variation_amount", "date"

  // Modals / Form toggles
  const [isSupplierFormOpen, setIsSupplierFormOpen] = useState(false);
  const [isPricelistFormOpen, setIsPricelistFormOpen] = useState(false);
  const [selectedPurchase, setSelectedPurchase] = useState<SupplierPurchase | null>(null);
  const [purchaseItemsDetail, setPurchaseItemsDetail] = useState<any[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const uniqueAlerts = React.useMemo(() => {
    // 1. Group by product_id first to get only the most recent alert for each product
    const groupedMap = new Map<string, ProductCostAlert>();
    
    // Since alerts from DB are sorted by created_at DESC, the first one we see is the latest
    for (const alt of alerts) {
      if (!alt.product_id) continue;
      if (!groupedMap.has(alt.product_id)) {
        groupedMap.set(alt.product_id, alt);
      }
    }
    
    let list = Array.from(groupedMap.values());

    // 2. Apply Filters
    if (alertFilterSupplierId) {
      list = list.filter(alt => alt.purchase?.supplier?.id === alertFilterSupplierId);
    }
    
    if (alertSearchQuery) {
      const q = alertSearchQuery.toLowerCase();
      list = list.filter(alt => 
        alt.product?.name?.toLowerCase().includes(q) || 
        alt.product?.sku?.toLowerCase().includes(q)
      );
    }

    if (alertVariationFilter !== "all") {
      list = list.filter(alt => {
        if (alt.catalog_cost == null) return false;
        const diff = alt.purchase_cost - alt.catalog_cost;
        if (alertVariationFilter === "increase") return diff > 0;
        if (alertVariationFilter === "decrease") return diff < 0;
        return true;
      });
    }

    // 3. Apply Sorting
    list.sort((a, b) => {
      if (alertSortBy === "margin_loss") {
        const priceA = a.product?.price || 0;
        const priceB = b.product?.price || 0;
        const costA = a.catalog_cost;
        const costB = b.catalog_cost;

        if (costA == null && costB == null) return 0;
        if (costA == null) return 1;
        if (costB == null) return -1;
        if (priceA <= 0 && priceB <= 0) return 0;
        if (priceA <= 0) return 1;
        if (priceB <= 0) return -1;

        const marginPctA = ((priceA - costA) / priceA) * 100;
        const marginPctB = ((priceB - costB) / priceB) * 100;

        return marginPctA - marginPctB; // Lowest/most negative margin first (worst losses first)
      }

      if (a.catalog_cost == null && b.catalog_cost == null) return 0;
      if (a.catalog_cost == null) return 1;
      if (b.catalog_cost == null) return -1;
      const diffPctA = a.catalog_cost > 0 ? ((a.purchase_cost - a.catalog_cost) / a.catalog_cost) * 100 : 100;
      const diffPctB = b.catalog_cost > 0 ? ((b.purchase_cost - b.catalog_cost) / b.catalog_cost) * 100 : 100;

      if (alertSortBy === "variation_pct") {
        return Math.abs(diffPctB) - Math.abs(diffPctA); // Highest variation percentage first
      } else if (alertSortBy === "variation_amount") {
        const diffAmtA = Math.abs(a.purchase_cost - a.catalog_cost);
        const diffAmtB = Math.abs(b.purchase_cost - b.catalog_cost);
        return diffAmtB - diffAmtA; // Highest variation amount first
      } else {
        // Date sorting
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      }
    });

    return list;
  }, [alerts, alertFilterSupplierId, alertSearchQuery, alertVariationFilter, alertSortBy]);

  // New Supplier form state
  const [newSupplierName, setNewSupplierName] = useState("");
  const [newSupplierLegal, setNewSupplierLegal] = useState("");
  const [newSupplierCuit, setNewSupplierCuit] = useState("");
  const [newSupplierDiscount, setNewSupplierDiscount] = useState(0);
  const [newSupplierDelivery, setNewSupplierDelivery] = useState(0);
  const [newSupplierBankName, setNewSupplierBankName] = useState("");
  const [newSupplierAccount, setNewSupplierAccount] = useState("");
  const [newSupplierCbu, setNewSupplierCbu] = useState("");
  const [newSupplierAlias, setNewSupplierAlias] = useState("");
  const [newSupplierBusinessUnit, setNewSupplierBusinessUnit] = useState("Zono");
  const [newSupplierContacts, setNewSupplierContacts] = useState("");
  const [newSupplierPhone, setNewSupplierPhone] = useState("");
  const [newSupplierAddress, setNewSupplierAddress] = useState("");
  const [newSupplierLocality, setNewSupplierLocality] = useState("");
  const [newSupplierGpsLocation, setNewSupplierGpsLocation] = useState("");
  const [newSupplierNotes, setNewSupplierNotes] = useState("");
  const [newSupplierDeliveryText, setNewSupplierDeliveryText] = useState("");
  const [newSupplierMainProducts, setNewSupplierMainProducts] = useState("");
  const [newSupplierDiscount1, setNewSupplierDiscount1] = useState("0");
  const [newSupplierDiscount2, setNewSupplierDiscount2] = useState("0");
  const [newSupplierSurcharges, setNewSupplierSurcharges] = useState("0");
  const [newSupplierDiscountCash, setNewSupplierDiscountCash] = useState("0");
  const [newSupplierBonusCoef, setNewSupplierBonusCoef] = useState("1.0");
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [syncingSuppliers, setSyncingSuppliers] = useState(false);

  // New PriceList form state
  const [newPlNumber, setNewPlNumber] = useState("");
  const [newPlDate, setNewPlDate] = useState(new Date().toISOString().split('T')[0]);
  const [newPlActive, setNewPlActive] = useState(true);
  const [plRawText, setPlRawText] = useState(""); // Pasted SKU data
  const [submittingPl, setSubmittingPl] = useState(false);

  // Search states for relations
  const [searchRelationTerm, setSearchRelationTerm] = useState("");

  // --- NEW PURCHASE FORM STATE ---
  
  // Selected product to add to current purchase

  // States for searchable product combobox

  useEffect(() => {
    if (!filterSupplierId) {
      setSupplierSearchText("");
    }
  }, [filterSupplierId]);

  useEffect(() => {
    if (showNewReceptionModal) {
      receiptRequestId.current = crypto.randomUUID();
      setReceptionFiles([]);
      setReceptionRecorded(false);
      setReceptionDate(treasuryToday());
      setReceptionCurrency("ARS");
    }
    if (!showNewReceptionModal) {
      setModalSupplierSearchText("");
      setModalOCSearchText("");
    }
  }, [showNewReceptionModal]);

  // States for searchable recipe components combobox
  const [componentSearchQuery, setComponentSearchQuery] = useState("");
  const [showComponentSearchDropdown, setShowComponentSearchDropdown] = useState(false);

  useEffect(() => {
    if (!selectedComponentId) {
      setComponentSearchQuery("");
    } else {
      const prod = products.find(p => p.id === selectedComponentId);
      if (prod) {
        setComponentSearchQuery((prod.sku ? `[${prod.sku}] ` : '') + prod.name);
      }
    }
  }, [selectedComponentId, products]);

  // Price list inspection states
  const [inspectingPriceList, setInspectingPriceList] = useState<PriceList | null>(null);
  const [inspectingItems, setInspectingItems] = useState<any[]>([]);
  const [loadingInspectingItems, setLoadingInspectingItems] = useState(false);
  const [plModalSearchQuery, setPlModalSearchQuery] = useState("");

  // Immediate payment states

  // Nuevos estados para centros de costos y conciliación
  const [detailTab, setDetailTab] = useState<'items' | 'payments'>('items');
  const [associatedPayments, setAssociatedPayments] = useState<any[]>([]);
  const [loadingPayments, setLoadingPayments] = useState(false);
  const [purchasePaymentsError,setPurchasePaymentsError]=useState('');

  // Claims & Exchanges evaluation states
  const [selectedClaim, setSelectedClaim] = useState<any | null>(null);
  const [claimReturnItems, setClaimReturnItems] = useState<any[]>([]);
  const [claimExchangeItems, setClaimExchangeItems] = useState<any[]>([]);
  const [loadingClaimDetail, setLoadingClaimDetail] = useState(false);
  const [evaluatingClaimId, setEvaluatingClaimId] = useState<string | null>(null);
  const [evalSettlementMethod, setEvalSettlementMethod] = useState<'caja' | 'cuenta_corriente'>('caja');
  const [evalPaymentMethodId, setEvalPaymentMethodId] = useState("");
  const [exchangeSearchQuery, setExchangeSearchQuery] = useState("");
  const [showProductDropdown, setShowProductDropdown] = useState(false);
  const [resolutionMessage, setResolutionMessage] = useState("");

  const handleAddClaimExchangeItem = (prod: any) => {
    if (claimExchangeItems.some(item => item.product_id === prod.id)) return;
    
    const initialPrice = prod.price || 0;
    const newItem = {
      id: Math.random().toString(), 
      product_id: prod.id,
      quantity: 1,
      unit_price: initialPrice,
      products: {
        name: prod.name,
        sku: prod.sku
      }
    };
    setClaimExchangeItems([...claimExchangeItems, newItem]);
  };

  const handleUpdateClaimExchangeQty = (id: string, qty: number) => {
    setClaimExchangeItems(claimExchangeItems.map(item => item.id === id ? { ...item, quantity: Math.max(1, qty) } : item));
  };

  const handleUpdateClaimExchangePrice = (id: string, price: number) => {
    setClaimExchangeItems(claimExchangeItems.map(item => item.id === id ? { ...item, unit_price: Math.max(0, price) } : item));
  };

  const handleRemoveClaimExchangeItem = (id: string) => {
    setClaimExchangeItems(claimExchangeItems.filter(item => item.id !== id));
  };

  const calculatedExchangeAmount = claimExchangeItems.reduce((sum, item) => sum + (item.unit_price * item.quantity), 0);
  const calculatedDifferenceAmount = selectedClaim ? (calculatedExchangeAmount - selectedClaim.refund_amount) : 0;

  useEffect(() => {
    let mounted = true;
    const loadAccess = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user || !mounted) return;
        const email = (user.email || '').toLowerCase();
        const metadataRoles = Array.isArray(user.app_metadata?.roles) ? user.app_metadata.roles : [];
        const byId = await supabase.from('sellers').select('role,roles,is_active').eq('id', user.id).maybeSingle();
        if (byId.error) throw byId.error;
        const profile = byId.data || !email ? byId : await supabase.from('sellers').select('role,roles,is_active').ilike('email', email.replace(/[%_]/g, '\\$&')).maybeSingle();
        if (profile.error) throw profile.error;
        const seller = profile.data;
        const roles = Array.from(new Set([
          user.app_metadata?.role,
          ...metadataRoles,
          seller?.role,
          ...(Array.isArray(seller?.roles) ? seller.roles : [])
        ].map(role => String(role || '').trim().toLowerCase()).filter(Boolean)));
        const active = seller?.is_active !== false;
        const admin = active && (roles.includes('admin') || email === 'diego.boveda@gmail.com' || email === 'caroibarra.93@gmail.com');
        const operator = active && (admin || roles.includes('compras'));
        setIsPurchaseAdmin(admin);
        setIsPurchaseOperator(operator);
        setIsPurchaseOrderViewer(active && (operator || roles.includes('administracion')));
      } catch (error) {
        console.error('No se pudieron verificar los permisos de Compras:', error);
      } finally {
        if (mounted) setPurchaseAccessLoaded(true);
      }
    };
    void loadAccess();
    return () => { mounted = false; };
  }, []);

  const loadedSecondaryRef = useRef<{
    boms: boolean;
    holdOrders: boolean;
    claims: boolean;
    purchases: boolean;
  }>({ boms: false, holdOrders: false, claims: false, purchases: false });

  useEffect(() => {
    if (!purchaseAccessLoaded) return;
    if (isPurchaseOperator) void loadAllData();
    else if (isPurchaseOrderViewer) void loadPurchaseOrdersViewOnly();
    else setLoading(false);
  }, [purchaseAccessLoaded, isPurchaseOperator, isPurchaseOrderViewer]);

  useEffect(() => {
    if (!purchaseAccessLoaded) return;
    const tab = searchParams.get('tab');
    const validTabs = ['suppliers', 'pricelists', 'relations', 'purchases_history', 'alerts', 'hold_orders', 'claims_exchanges', 'boms', 'production', 'insumos', 'make_vs_buy', 'bom_explorer', 'purchase_orders', 'receptions', 'purchase_calculator'];
    const operatorTabs = ['suppliers', 'pricelists', 'purchase_orders', 'receptions', 'purchase_calculator', 'alerts', 'insumos'];
    if (tab && validTabs.includes(tab) && (isPurchaseAdmin || (isPurchaseOperator && operatorTabs.includes(tab)))) {
      setActiveSubTab(tab as any);
    } else {
      setActiveSubTab('purchase_orders');
    }
  }, [purchaseAccessLoaded, isPurchaseAdmin, isPurchaseOperator, searchParams]);

  const fetchAllRows = async <T = any>(
    buildQuery: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>,
    pageSize = 1000,
  ): Promise<{ data: T[]; error: any }> => {
    const collected: T[] = [];
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await buildQuery(offset, offset + pageSize - 1);
      if (error) return { data: collected, error };
      const batch = data || [];
      collected.push(...batch);
      if (batch.length < pageSize) return { data: collected, error: null };
    }
  };

  const fetchBomsDataset = async () => {
    const { data: bomsData, error } = await fetchAllRows((from, to) =>
      supabase.from("product_boms").select("*").order("id").range(from, to),
    );
    if (!error) {
      setAllBoms(bomsData);
      loadedSecondaryRef.current.boms = true;
    }
  };

  const fetchHoldOrdersDataset = async () => {
    const { data: holds } = await supabase
      .from("orders")
      .select(`
        *,
        hold_product:products!hold_product_id(id, name, sku)
      `)
      .eq("status", "En Espera")
      .order("created_at", { ascending: false, nullsFirst: false });
    if (holds) {
      setHoldOrders(holds);
      loadedSecondaryRef.current.holdOrders = true;
    }
  };

  const fetchClaimsDataset = async () => {
    const { data: rets } = await supabase
      .from("returns_exchanges")
      .select(`
        *,
        orders(
          id, customer_name, client_id, locality, address, google_maps_link, 
          shipping_address_id, shipping_address_snapshot, legacy_code, 
          initial_delivery_date, max_delivery_date, seller_id,
          clients(phone_primary, phone_secondary, tax_id, billing_address),
          sellers(full_name)
        )
      `)
      .order("created_at", { ascending: false, nullsFirst: false });
    if (rets) {
      setClaims(rets);
      loadedSecondaryRef.current.claims = true;
    }
  };

  const fetchPurchasesHistoryDataset = async () => {
    const { data: purc } = await supabase
      .from("supplier_purchases")
      .select(`
        *,
        supplier:suppliers(name),
        cost_centers:cost_centers(id, name, code),
        purchase_orders:purchase_orders(oc_code)
      `)
      .order("created_at", { ascending: false, nullsFirst: false });
    if (purc) {
      setPurchases(purc as any);
      loadedSecondaryRef.current.purchases = true;
    }
  };

  useEffect(() => {
    if (!purchaseAccessLoaded || !isPurchaseAdmin) return;
    if ((activeSubTab === 'boms' || activeSubTab === 'production' || activeSubTab === 'make_vs_buy' || activeSubTab === 'bom_explorer') && !loadedSecondaryRef.current.boms) {
      void fetchBomsDataset();
    } else if (activeSubTab === 'hold_orders' && !loadedSecondaryRef.current.holdOrders) {
      void fetchHoldOrdersDataset();
    } else if (activeSubTab === 'claims_exchanges' && !loadedSecondaryRef.current.claims) {
      void fetchClaimsDataset();
    } else if (activeSubTab === 'purchases_history' && !loadedSecondaryRef.current.purchases) {
      void fetchPurchasesHistoryDataset();
    }
  }, [activeSubTab, purchaseAccessLoaded, isPurchaseAdmin]);

  function navigateSubTab(tab: typeof activeSubTab) {
    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', tab);
    router.push(`/admin/compras?${params.toString()}`, { scroll: false });
  }

  async function loadPurchaseOrdersViewOnly(silent = false) {
    try {
      if (!silent) setLoading(true);
      const [{ data: sups }, { data: pos }] = await Promise.all([
        supabase.from("suppliers").select("*").order("name"),
        supabase
          .from("purchase_orders")
          .select("*, supplier:suppliers(name)")
          .order("order_date", { ascending: false, nullsFirst: false })
          .order("oc_code", { ascending: false, nullsFirst: false }),
      ]);
      if (sups) setSuppliers(sups);
      if (pos) setPurchaseOrders(pos);
    } catch (e) {
      console.error("Error loading purchase orders in view-only mode:", e);
    } finally {
      setLoading(false);
    }
  }

  async function loadAllData(silent = false) {
    try {
      if (!silent) setLoading(true);

      const currentTab = searchParams.get('tab') || activeSubTab;
      const needBoms = isPurchaseAdmin && (loadedSecondaryRef.current.boms || ['boms', 'production', 'make_vs_buy', 'bom_explorer'].includes(currentTab));
      const needHoldOrders = isPurchaseAdmin && (loadedSecondaryRef.current.holdOrders || currentTab === 'hold_orders');
      const needClaims = isPurchaseAdmin && (loadedSecondaryRef.current.claims || currentTab === 'claims_exchanges');
      const needPurchases = isPurchaseAdmin && (loadedSecondaryRef.current.purchases || currentTab === 'purchases_history');

      const [
        supsRes,
        settingsRes,
        listsRes,
        prodsRes,
        relsRes,
        altsRes,
        costsResult,
        posRes,
        recsRes,
        registersRes,
        payMethodsRes,
        bomsRes,
        holdsRes,
        retsRes,
        purcRes,
      ] = await Promise.all([
        supabase.from("suppliers").select("*").order("name"),
        supabase
          .from("site_settings")
          .select("id, value")
          .in("id", ["usd_exchange_rate", REPLENISHMENT_RADAR_SETTING_ID]),
        supabase.from("price_lists").select("*").order("created_at", { ascending: false }),
        fetchAllRows<Product>((from, to) =>
          supabase
            .from("products")
            .select("id, name, sku, price, fixed_price, markup_percentage, markup_wholesale_percentage, production_type, is_insumo, insumo_use, labor_cost, overhead_cost, cost_price, unified_cost, is_generic, mapped_real_product_id, category")
            .order("name")
            .order("id")
            .range(from, to),
        ),
        fetchAllRows((from, to) =>
          supabase.from("product_supplier_relations").select("*").order("id").range(from, to),
        ),
        supabase
          .from("product_cost_alerts")
          .select(`
            *,
            product:products(id, name, sku, price),
            purchase:supplier_purchases(
              id,
              invoice_number,
              supplier:suppliers(id, name)
            )
          `)
          .eq("status", "Pendiente")
          .order("created_at", { ascending: false, nullsFirst: false }),
        receiptApi.current('/api/admin/purchase-calculated-costs')
          .then((data) => ({ data, error: null as Error | null }))
          .catch((error) => ({ data: null, error: error instanceof Error ? error : new Error('No se pudieron cargar los costos calculados.') })),
        supabase
          .from("purchase_orders")
          .select("*, supplier:suppliers(name)")
          .order("order_date", { ascending: false, nullsFirst: false })
          .order("oc_code", { ascending: false, nullsFirst: false }),
        supabase
          .from("purchase_receptions")
          .select("id, reception_date, supplier_id, delivery_slip_number, purchase_order_id, notes, created_at, created_by, impacts_stock, is_scrap_exchange, currency, supplier:suppliers(name), purchase_orders!purchase_receptions_purchase_order_id_fkey(oc_code), purchase_reception_items(purchase_order_items(purchase_orders(oc_code))), purchase_reception_orders(purchase_order_id, purchase_orders(oc_code))")
          .order("reception_date", { ascending: false, nullsFirst: false }),
        supabase
          .from("cash_registers")
          .select("*")
          .eq("status", "Abierta")
          .order("opened_at", { ascending: false }),
        supabase
          .from("payment_methods")
          .select("*")
          .eq("is_active", true),
        needBoms
          ? fetchAllRows((from, to) =>
              supabase.from("product_boms").select("*").order("id").range(from, to),
            )
          : Promise.resolve({ data: null }),
        needHoldOrders
          ? supabase
              .from("orders")
              .select(`
                *,
                hold_product:products!hold_product_id(id, name, sku)
              `)
              .eq("status", "En Espera")
              .order("created_at", { ascending: false, nullsFirst: false })
          : Promise.resolve({ data: null }),
        needClaims
          ? supabase
              .from("returns_exchanges")
              .select(`
                *,
                orders(
                  id, customer_name, client_id, locality, address, google_maps_link, 
                  shipping_address_id, shipping_address_snapshot, legacy_code, 
                  initial_delivery_date, max_delivery_date, seller_id,
                  clients(phone_primary, phone_secondary, tax_id, billing_address),
                  sellers(full_name)
                )
              `)
              .order("created_at", { ascending: false, nullsFirst: false })
          : Promise.resolve({ data: null }),
        needPurchases
          ? supabase
              .from("supplier_purchases")
              .select(`
                *,
                supplier:suppliers(name),
                cost_centers:cost_centers(id, name, code),
                purchase_orders:purchase_orders(oc_code)
              `)
              .order("created_at", { ascending: false, nullsFirst: false })
          : Promise.resolve({ data: null }),
      ]);

      if (supsRes.data) setSuppliers(supsRes.data);

      const settingsRows = settingsRes.data || [];
      const usdSetting = settingsRows.find((row: any) => row.id === "usd_exchange_rate");
      if (usdSetting) {
        const rateVal = Number(usdSetting.value) || 1465;
        setUsdExchangeRate(rateVal);
        setTempUsdRate(rateVal.toString());
      }

      try {
        const radarSetting = settingsRows.find((row: any) => row.id === REPLENISHMENT_RADAR_SETTING_ID);
        let parsedRadar: Partial<ReplenishmentRadarConfig> | null = null;
        if (radarSetting?.value) {
          parsedRadar = typeof radarSetting.value === "string"
            ? JSON.parse(radarSetting.value)
            : radarSetting.value;
        } else if (typeof window !== "undefined") {
          const localRaw = window.localStorage.getItem(REPLENISHMENT_RADAR_SETTING_ID);
          if (localRaw) parsedRadar = JSON.parse(localRaw);
        }
        if (parsedRadar) {
          const mergedRadar = {
            ...DEFAULT_RADAR_CONFIG,
            ...parsedRadar,
            excludedSupplierIds: Array.isArray(parsedRadar.excludedSupplierIds) ? parsedRadar.excludedSupplierIds : [],
          };
          setRadarConfig(mergedRadar);
          setRadarTargetDaysInput(String(mergedRadar.targetDays || 30));
        }
      } catch (radarErr) {
        console.warn("No se pudo cargar configuración del radar de compras:", radarErr);
      } finally {
        setRadarConfigLoaded(true);
      }

      if (listsRes.data) setPricelists(listsRes.data);
      if (prodsRes.data) setProducts(prodsRes.data);
      if (relsRes.data) setRelations(relsRes.data);

      if (altsRes.data) {
        if (costsResult.data && !costsResult.error) {
          setCostAlertsError('');
          setAlerts(
            altsRes.data.map(alt => ({
              ...alt,
              catalog_cost:
                resolveDailyCostProduct<{ id: string | null; equivalentIds?: string[]; name: string; material: number | null }>(
                  costsResult.data.current,
                  alt.product_id,
                  alt.product?.name || ''
                )?.material ?? null,
            })) as ProductCostAlert[]
          );
        } else {
          // Clear the obsolete catalog snapshot even if calculated-cost loading fails.
          setAlerts(altsRes.data.map(alt => ({ ...alt, catalog_cost: null })) as ProductCostAlert[]);
          setCostAlertsError(costsResult.error?.message || 'No se pudieron cargar los costos calculados.');
        }
      }

      if (posRes.data) setPurchaseOrders(posRes.data);
      if (recsRes.data) setReceptions(recsRes.data);

      if (registersRes.data && registersRes.data.length > 0) {
        setOpenRegister(registersRes.data[0]);
      } else {
        setOpenRegister(null);
      }

      if (payMethodsRes.data) {
        setPaymentMethods(payMethodsRes.data);
      }

      if (bomsRes.data) {
        setAllBoms(bomsRes.data);
        loadedSecondaryRef.current.boms = true;
      }
      if (holdsRes.data) {
        setHoldOrders(holdsRes.data);
        loadedSecondaryRef.current.holdOrders = true;
      }
      if (retsRes.data) {
        setClaims(retsRes.data);
        loadedSecondaryRef.current.claims = true;
      }
      if (purcRes.data) {
        setPurchases(purcRes.data as any);
        loadedSecondaryRef.current.purchases = true;
      }
    } catch (e) {
      console.error("Error loading data in compras panel:", e);
    } finally {
      setLoading(false);
    }
  }

  // --- PLANILLA OC / RECEPCIONES BIDIRECTIONAL SYNC ---
  const [sheetSyncModalOpen, setSheetSyncModalOpen] = useState(false);
  const [sheetSyncLoading, setSheetSyncLoading] = useState(false);
  const [sheetSyncExecuting, setSheetSyncExecuting] = useState(false);
  const [sheetSyncSinceDate, setSheetSyncSinceDate] = useState("2026-09-01");
  const [sheetSyncSummary, setSheetSyncSummary] = useState<any | null>(null);

  const handleOpenSheetContrast = async (customSince?: string) => {
    const since = customSince || sheetSyncSinceDate || "2026-09-01";
    setSheetSyncModalOpen(true);
    setSheetSyncLoading(true);
    try {
      const data = await receiptApi.current(`/api/admin/purchase-sheet-sync?since=${encodeURIComponent(since)}`);
      setSheetSyncSummary(data);
    } catch (err: any) {
      alert("Error al contrastar planilla: " + err.message);
    } finally {
      setSheetSyncLoading(false);
    }
  };

  const handleExecuteSheetSync = async () => {
    setSheetSyncExecuting(true);
    try {
      const data = await receiptApi.current("/api/admin/purchase-sheet-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sinceDate: sheetSyncSinceDate || "2026-09-01" }),
      });

      setSheetSyncSummary(data);
      if (data.stockSync?.success) {
        setRadarItems([]);
        setCalcResults([]);
      }
      await loadAllData(true);
    } catch (err: any) {
      alert("Error al sincronizar planilla: " + err.message);
    } finally {
      setSheetSyncExecuting(false);
    }
  };

  const autoPushPOsToSheet = async (poIds: string[]): Promise<boolean> => {
    const validIds = Array.from(new Set((poIds || []).map(id => String(id || "").trim()).filter(Boolean)));
    if (!validIds.length) return false;
    try {
      await receiptApi.current("/api/admin/purchase-sheet-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "push_orders", poIds: validIds }),
      });

      return true;
    } catch (err) {
      console.warn("Error de red al reflejar OC en planilla de Google Sheets:", err);
      return false;
    }
  };

  // --- PURCHASE ORDERS & RECEPTIONS HELPERS ---
  const fetchPoDetails = async (poId: string) => {
    setLoadingPoDetail(true);
    try {
      const { data, error } = await supabase
        .from('purchase_order_items')
        .select(`
          *,
          product:products(id, name, sku)
        `)
        .eq('purchase_order_id', poId);
      
      if (error) throw error;
      setPoItemsDetail(data || []);
    } catch (err: any) {
      console.error("Error fetching PO details:", err);
      alert("Error al cargar detalle de OC: " + err.message);
    } finally {
      setLoadingPoDetail(false);
    }
  };

  const handleCancelPOLine = async (itemId: string, poId: string, quantityReceived = 0) => {
    if (Number(quantityReceived) > 0) {
      alert(`No podés cancelar esta línea porque ya tiene ${quantityReceived} unidades recibidas.\n\nSi necesitás corregir las cantidades, editá primero la recepción asociada o alineá la cantidad pedida.`);
      return;
    }
    const confirm = window.confirm("¿Estás seguro de que deseas cancelar esta línea de pedido?");
    if (!confirm) return;
    
    const note = window.prompt("Aclaración/Motivo de la cancelación (opcional):") || "";
    
    try {
      const { error } = await supabase
        .from('purchase_order_items')
        .update({ status: 'Cancelado', notes: note.trim() || null })
        .eq('id', itemId);

      if (error) throw error;

      const { data: allItems, error: allItemsErr } = await supabase
        .from('purchase_order_items')
        .select('*')
        .eq('purchase_order_id', poId);
      if (allItemsErr) throw allItemsErr;

      const nonCancelled = (allItems || []).filter(i => i.status !== 'Cancelado');
      const physicalNonCancelled = nonCancelled.filter(i => !(i.product_id === null && Number(i.unit_cost) < 0));
      const allFulfilled = physicalNonCancelled.length > 0 && physicalNonCancelled.every(i => Number(i.quantity_received) >= Number(i.quantity_ordered) && Number(i.quantity_ordered) > 0);
      const anyReceived = physicalNonCancelled.some(i => Number(i.quantity_received) > 0);
      const newPoStatus = nonCancelled.length === 0 ? 'Cancelado' : (allFulfilled ? 'Cumplido' : (anyReceived ? 'Parcial' : 'Pendiente'));
      const newTotalAmount = nonCancelled.reduce((acc, i) => acc + (Number(i.quantity_ordered) * Number(i.unit_cost)), 0);

      const { error: poUpdErr } = await supabase
        .from('purchase_orders')
        .update({ total_amount: newTotalAmount, status: newPoStatus })
        .eq('id', poId);
      if (poUpdErr) throw poUpdErr;

      // Actualizar localmente el mapa de ítems
      setPoItemsMap(prev => {
        const updated = { ...prev };
        if (updated[poId]) {
          updated[poId] = updated[poId].map(item => 
            item.id === itemId ? { ...item, status: 'Cancelado', notes: note.trim() || null } : item
          );
        }
        return updated;
      });

      const sheetOk=await autoPushPOsToSheet([poId]);
      alert("Línea cancelada exitosamente."+(sheetOk?" Reflejada en la planilla.":" La copia en planilla necesita reintento."));
      loadAllData(true);
    } catch (err: any) {
      console.error("Error al cancelar línea:", err);
      alert("Error al cancelar línea: " + err.message);
    }
  };

  const handleReactivatePOLine = async (item: any, poId: string) => {
    const confirm = window.confirm(`¿Reactivar la línea "${item.raw_product_name}"?\n\nVolverá a sumarse al total de la Orden de Compra y a quedar disponible según lo ya recibido.`);
    if (!confirm) return;

    try {
      const qtyOrdered = Number(item.quantity_ordered) || 0;
      const qtyReceived = Number(item.quantity_received) || 0;
      const reactivatedStatus = qtyReceived >= qtyOrdered && qtyOrdered > 0
        ? 'Cumplido'
        : qtyReceived > 0
          ? 'Parcial'
          : 'Pendiente';

      const { error } = await supabase
        .from('purchase_order_items')
        .update({ status: reactivatedStatus })
        .eq('id', item.id);

      if (error) throw error;

      const { data: allItems, error: allItemsErr } = await supabase
        .from('purchase_order_items')
        .select('*')
        .eq('purchase_order_id', poId);
      if (allItemsErr) throw allItemsErr;

      const nonCancelled = (allItems || []).filter(i => i.status !== 'Cancelado');
      const physicalNonCancelled = nonCancelled.filter(i => !(i.product_id === null && Number(i.unit_cost) < 0));
      const allFulfilled = physicalNonCancelled.length > 0 && physicalNonCancelled.every(i => Number(i.quantity_received) >= Number(i.quantity_ordered) && Number(i.quantity_ordered) > 0);
      const anyReceived = physicalNonCancelled.some(i => Number(i.quantity_received) > 0);
      const newPoStatus = nonCancelled.length === 0 ? 'Cancelado' : (allFulfilled ? 'Cumplido' : (anyReceived ? 'Parcial' : 'Pendiente'));
      const newTotalAmount = nonCancelled.reduce((acc, i) => acc + (Number(i.quantity_ordered) * Number(i.unit_cost)), 0);

      const { error: poUpdErr } = await supabase
        .from('purchase_orders')
        .update({ total_amount: newTotalAmount, status: newPoStatus })
        .eq('id', poId);
      if (poUpdErr) throw poUpdErr;

      setPoItemsMap(prev => {
        const updated = { ...prev };
        if (updated[poId]) {
          updated[poId] = updated[poId].map(it =>
            it.id === item.id ? { ...it, status: reactivatedStatus } : it
          );
        }
        return updated;
      });
      if (selectedPO?.id === poId) {
        setSelectedPO((prev: any) => prev ? { ...prev, status: newPoStatus, total_amount: newTotalAmount } : prev);
        setPoItemsDetail(prev => prev.map(it => it.id === item.id ? { ...it, status: reactivatedStatus } : it));
      }

      const sheetOk = await autoPushPOsToSheet([poId]);
      alert("Línea reactivada exitosamente." + (sheetOk ? " Reflejada en la planilla." : " La copia en planilla necesita reintento."));
      loadAllData(true);
    } catch (err: any) {
      console.error("Error al reactivar línea:", err);
      alert("Error al reactivar línea: " + err.message);
    }
  };

  const handleCancelWholePO = async (poId: string) => {
    const confirm = window.confirm("¿Estás seguro de que deseas cancelar esta Orden de Compra por completo? Se cancelarán todos sus ítems no entregados.");
    if (!confirm) return;

    const note = window.prompt("Aclaración/Motivo de la cancelación de la orden (opcional):") || "";

    try {
      // 1. Cancelar ítems no cumplidos
      const { error: itemsError } = await supabase
        .from('purchase_order_items')
        .update({ status: 'Cancelado' })
        .eq('purchase_order_id', poId)
        .neq('status', 'Cumplido');

      if (itemsError) throw itemsError;

      // 2. Cancelar cabecera
      const { error: poError } = await supabase
        .from('purchase_orders')
        .update({
          status: 'Cancelado',
          notes: note.trim() ? note.trim() : null
        })
        .eq('id', poId);

      if (poError) throw poError;

      const sheetOk=await autoPushPOsToSheet([poId]);
      alert("Orden de Compra cancelada exitosamente."+(sheetOk?" Reflejada en la planilla.":" La copia en planilla necesita reintento."));
      loadAllData(true);
    } catch (err: any) {
      console.error("Error al cancelar la orden completa:", err);
      alert("Error al cancelar la orden: " + err.message);
    }
  };

  const handleOpenMergeModal = async () => {
    if (selectedPoIdsForMerge.length < 2) {
      alert("Seleccioná al menos 2 Órdenes de Compra para unificar.");
      return;
    }

    const selectedPOs = purchaseOrders.filter(p => selectedPoIdsForMerge.includes(p.id));
    
    // Validate same supplier
    const firstSupplierId = selectedPOs[0]?.supplier_id;
    const differentSupplier = selectedPOs.some((p: any) => p.supplier_id !== firstSupplierId);
    if (differentSupplier) {
      alert("Todas las Órdenes de Compra a unificar deben ser del MISMO proveedor.");
      return;
    }
    if(new Set(selectedPOs.map((p:any)=>p.currency||'ARS')).size>1){alert('Las OCs deben tener la misma moneda para unificarlas.');return;}

    // Validate non-completed
    const hasCompleted = selectedPOs.some((p: any) => p.status === 'Cumplido' || p.status === 'Cancelado');
    if (hasCompleted) {
      alert("No podés unificar órdenes que ya estén cumplidas o canceladas.");
      return;
    }

    // Sort by oc_code or order_date to pick target
    selectedPOs.sort((a: any, b: any) => (a.oc_code || '').localeCompare(b.oc_code || ''));
    const targetPo = selectedPOs[0];
    const absorbedPos = selectedPOs.slice(1);

    // Fetch items for all selected POs
    const { data: allItems, error } = await supabase
      .from('purchase_order_items')
      .select('*')
      .in('purchase_order_id', selectedPoIdsForMerge);

    if (error) {
      alert("Error al cargar artículos de las órdenes: " + error.message);
      return;
    }

    // Combine items by product_id (or raw_product_name)
    const combinedMap: Record<string, {
      productId: string | null;
      rawProductName: string;
      quantityOrdered: number;
      unitCost: number;
      subtotal: number;
    }> = {};

    (allItems || []).forEach((item: any) => {
      const key = item.product_id || item.raw_product_name;
      const qty = Number(item.quantity_ordered) || 0;
      const cost = Number(item.unit_cost) || 0;
      if (!combinedMap[key]) {
        combinedMap[key] = {
          productId: item.product_id,
          rawProductName: item.raw_product_name,
          quantityOrdered: 0,
          unitCost: cost,
          subtotal: 0
        };
      }
      combinedMap[key].quantityOrdered += qty;
      combinedMap[key].subtotal += (qty * cost);
    });

    const combinedItems = Object.values(combinedMap);
    const totalAmount = combinedItems.reduce((acc, it) => acc + it.subtotal, 0);

    setMergePreview({
      targetPo,
      absorbedPos,
      combinedItems,
      totalAmount
    });
    setShowMergePOModal(true);
  };

  const handleConfirmMerge = async () => {
    if (!mergePreview) return;
    setIsMerging(true);
    try {
      const { targetPo, absorbedPos, combinedItems, totalAmount } = mergePreview;
      const absorbedIds = absorbedPos.map((p: any) => p.id);
      const absorbedCodes = absorbedPos.map((p: any) => p.oc_code).join(', ');

      // 1. Delete existing items of target PO and absorbed POs
      const { error: delErr } = await supabase
        .from('purchase_order_items')
        .delete()
        .in('purchase_order_id', [targetPo.id, ...absorbedIds]);

      if (delErr) throw delErr;

      // 2. Insert consolidated items into target PO
      const itemsToInsert = combinedItems.map(item => ({
        purchase_order_id: targetPo.id,
        product_id: item.productId,
        raw_product_name: item.rawProductName,
        quantity_ordered: item.quantityOrdered,
        unit_cost: item.unitCost,
        subtotal: item.subtotal,
        quantity_received: 0,
        status: 'Pendiente'
      }));

      const { error: insErr } = await supabase
        .from('purchase_order_items')
        .insert(itemsToInsert);

      if (insErr) throw insErr;

      // 3. Update target PO header
      const combinedNotes = [targetPo.notes, `Unificada con: ${absorbedCodes}`].filter(Boolean).join(' | ');
      const { error: updErr } = await supabase
        .from('purchase_orders')
        .update({
          total_amount: totalAmount,
          notes: combinedNotes
        })
        .eq('id', targetPo.id);

      if (updErr) throw updErr;

      // 4. Delete absorbed POs
      const { error: delPoErr } = await supabase
        .from('purchase_orders')
        .delete()
        .in('id', absorbedIds);

      if (delPoErr) throw delPoErr;

      const sheetOk=await autoPushPOsToSheet([targetPo.id]);
      alert(`Órdenes unificadas en ${targetPo.oc_code} por ${formatPrice(totalAmount)}.`+(sheetOk?" Reflejadas en planilla.":" La copia en planilla necesita reintento."));
      setShowMergePOModal(false);
      setSelectedPoIdsForMerge([]);
      setMergePreview(null);
      await loadAllData(true);
    } catch (err: any) {
      console.error("Error unificando órdenes:", err);
      alert("Error al unificar órdenes: " + err.message);
    } finally {
      setIsMerging(false);
    }
  };

  const handleSavePO = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!poSupplierId || !poCode) {
      alert("Proveedor y Código de OC son requeridos.");
      return;
    }
    if (poItems.length === 0) {
      alert("Debe agregar al menos un artículo a la orden de compra.");
      return;
    }

    if (poItems.some(item => item.priceUsd !== undefined && (!hasPoRate || !item.priceUsd.trim() || Number(item.priceUsd) <= 0))) {
      alert('Completá la cotización del dólar y el precio en USD/kg de cada artículo cotizado.');
      return;
    }
    if (poItems.some(item=>!Number.isFinite(item.quantityOrdered)||item.quantityOrdered<=0||!Number.isFinite(poUnitCost(item))||(Boolean(item.productId)&&poUnitCost(item)<0))) { alert("Completá una cantidad mayor a cero y un costo válido para cada artículo. Los valores negativos solo se admiten en conceptos no catalogados (ej. descuentos/bonificaciones)."); return; }
    const totalAmtCheck = poItems.reduce((acc, item) => acc + (item.quantityOrdered * poUnitCost(item)), 0);
    if (totalAmtCheck < 0) { alert("El monto total de la orden de compra no puede ser negativo."); return; }
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const currentUserId = user?.id;

      const totalAmt = poItems.reduce((acc, item) => acc + (item.quantityOrdered * poUnitCost(item)), 0);

      // Insert Purchase Order
      const { data: newPo, error: poErr } = await supabase
        .from('purchase_orders')
        .insert({
          oc_code: poCode.trim().toUpperCase(),
          supplier_id: poSupplierId,
          order_date: new Date().toISOString(),
          estimated_delivery_date: poEstimatedDeliveryDate ? new Date(poEstimatedDeliveryDate).toISOString() : null,
          payment_condition: poPaymentCondition,
          currency:poOrderCurrency,
          payment_term_days: parseInt(poPaymentTermDays) || 0,
          notes: poNotes || null,
          total_amount: totalAmt,
          status: 'Pendiente',
          created_by: currentUserId
        })
        .select()
        .single();

      if (poErr) throw poErr;

      // Insert Items
      const itemsPayload = poItems.map(item => ({
        purchase_order_id: newPo.id,
        product_id: item.productId || null,
        raw_product_name: item.rawProductName,
        notes: [purchaseUnitNote(item.purchaseUnit || 'unit', poOrderCurrency), item.priceUsd !== undefined
          ? `USD ${item.priceUsd}/kg × ARS ${poRate}/USD.` : ''].filter(Boolean).join(' '),
        quantity_ordered: item.quantityOrdered,
        quantity_received: 0,
        unit_cost: poUnitCost(item),
        subtotal: item.quantityOrdered * poUnitCost(item),
        status: 'Pendiente'
      }));

      const { error: itemsErr } = await supabase
        .from('purchase_order_items')
        .insert(itemsPayload);

      if (itemsErr) throw itemsErr;

      const sheetOk = await autoPushPOsToSheet([newPo.id]);
      alert(
        sheetOk
          ? "¡Orden de Compra creada con éxito y reflejada automáticamente en Google Sheets!"
          : "Orden de Compra creada con éxito en el ERP (no se pudo sincronizar al instante con Google Sheets)."
      );
      setShowNewPOModal(false);
      setPoSupplierId("");
      setPoCode("");
      setPoNotes("");
      setPoItems([]);
      loadAllData(true);
    } catch (err: any) {
      console.error("Error creating PO:", err);
      alert("Error al crear Orden de Compra: " + err.message);
    }
  };

  const handleOpenEditPO = async (po: any) => {
    setEditingPO(po);
    setEditPoSupplierId(po.supplier_id || "");
    setEditPoSupplierSearchText(po.supplier?.name || suppliers.find(s => s.id === po.supplier_id)?.name || "");
    setEditPoCode(po.oc_code || "");
    setEditPoCurrency(po.currency||"ARS");
    setEditPoPaymentCondition(po.payment_condition || "Efectivo");
    setEditPoPaymentTermDays(String(po.payment_term_days ?? 0));
    setEditPoEstimatedDeliveryDate(po.estimated_delivery_date ? po.estimated_delivery_date.substring(0, 10) : "");
    setEditPoNotes(po.notes || "");
    setEditDeletedItemIds([]);
    setEditPoProductSearchText("");
    setIsEditPoProductDropdownOpen(false);

    try {
      const { data, error } = await supabase
        .from('purchase_order_items')
        .select('*, product:products(id, name, sku, cost_price, unified_cost, price)')
        .eq('purchase_order_id', po.id)
        .order('created_at', { ascending: true });

      if (error) throw error;

      const items = (data || []).map(item => ({
        id: item.id,
        productId: item.product_id,
        rawProductName: item.raw_product_name,
        sku: item.product?.sku,
        quantityOrdered: Number(item.quantity_ordered),
        quantityReceived: Number(item.quantity_received || 0),
        unitCost: Number(item.unit_cost),
        catalogCost: Number(item.product?.unified_cost) > 0 ? Number(item.product?.unified_cost) : Number(item.product?.cost_price || 0),
        status: item.status,
        shortfall_closed: Boolean(item.shortfall_closed),
        notes: item.notes || "",
        isNew: false
      }));
      setEditPoItems(items);
      setShowEditPOModal(true);
    } catch (err: any) {
      console.error("Error cargando ítems de la OC para editar:", err);
      alert("Error al cargar ítems de la OC: " + err.message);
    }
  };

  const handleUpdateCostsToCatalog = () => {
    let changed = 0;
    const updated = editPoItems.map(item => {
      const catCost = Number(item.catalogCost || 0);
      if (catCost > 0 && Math.abs(catCost - item.unitCost) > 0.01) {
        changed++;
        return { ...item, unitCost: catCost };
      }
      return item;
    });
    if (changed === 0) {
      alert("Todos los artículos ya coinciden con el costo de planilla.");
      return;
    }
    setEditPoItems(updated);
  };

  const handleAlignAllWithReceived = () => {
    const hasDiff = editPoItems.some(i => i.quantityReceived > 0 && i.quantityOrdered !== i.quantityReceived);
    if (!hasDiff) {
      alert("No hay artículos con recepciones pendientes de alinear.");
      return;
    }
    if (!confirm("¿Ajustar la cantidad solicitada de todos los artículos recibidos para que sea exactamente igual a lo recibido?\n\nAl guardar, la orden pasará automáticamente al estado Cumplido sin saldos pendientes.")) {
      return;
    }
    setEditPoItems(prev => prev.map(item => {
      if (item.quantityReceived > 0) {
        return { ...item, quantityOrdered: item.quantityReceived };
      }
      return item;
    }));
  };

  const handleSaveEditPO = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPO) return;

    if (!editPoSupplierId || !editPoCode) {
      alert("Proveedor y Código de OC son requeridos.");
      return;
    }

    const activeItems = editPoItems.filter(i => !i.isDeleted);
    if (activeItems.length === 0) {
      alert("La orden de compra debe contener al menos un artículo.");
      return;
    }

    for (const item of activeItems) {
      if (!item.quantityOrdered || item.quantityOrdered <= 0) {
        alert(`La cantidad pedida para "${item.rawProductName}" debe ser mayor a 0.`);
        return;
      }
      if (!Number.isFinite(item.unitCost) || (Boolean(item.productId) && item.unitCost < 0)) {
        alert(`El costo unitario de "${item.rawProductName}" debe ser mayor o igual a 0. Los importes negativos solo se admiten en conceptos no catalogados (descuentos/bonificaciones).`);
        return;
      }
      if (item.quantityReceived > 0 && item.quantityOrdered < item.quantityReceived) {
        const proceed = confirm(`Atención: Para "${item.rawProductName}", la cantidad pedida (${item.quantityOrdered}) es MENOR a lo ya recibido (${item.quantityReceived}). ¿Deseás continuar?`);
        if (!proceed) return;
      }
    }
    const previewTotalEdit = activeItems
      .filter(i => i.status !== 'Cancelado')
      .reduce((acc, i) => acc + (i.quantityOrdered * i.unitCost), 0);
    if (previewTotalEdit < 0) {
      alert("El total modificado de la orden de compra no puede ser negativo.");
      return;
    }

    setIsSavingEditPO(true);
    try {
      // 1. Eliminar ítems borrados
      if (editDeletedItemIds.length > 0) {
        const { error: delErr } = await supabase
          .from('purchase_order_items')
          .delete()
          .in('id', editDeletedItemIds);
        if (delErr) throw delErr;
      }

      // 2. Guardar ítems nuevos y actualizados
      for (const item of activeItems) {
        const subtotal = item.quantityOrdered * item.unitCost;
        if (item.isNew || !item.id) {
          const { error: insErr } = await supabase
            .from('purchase_order_items')
            .insert({
              purchase_order_id: editingPO.id,
              product_id: item.productId || null,
              raw_product_name: item.rawProductName,
              quantity_ordered: item.quantityOrdered,
              quantity_received: 0,
              unit_cost: item.unitCost,
              subtotal: subtotal,
              status: 'Pendiente'
            });
          if (insErr) throw insErr;
        } else {
          let newStatus = item.status;
          if (item.status !== 'Cancelado') {
            if (item.quantityReceived >= item.quantityOrdered) {
              newStatus = 'Cumplido';
            } else if (item.quantityReceived > 0) {
              newStatus = 'Parcial';
            } else {
              newStatus = 'Pendiente';
            }
          }
          const { error: updErr } = await supabase
            .from('purchase_order_items')
            .update({
              raw_product_name: item.rawProductName,
              quantity_ordered: item.quantityOrdered,
              unit_cost: item.unitCost,
              subtotal: subtotal,
              status: newStatus
            })
            .eq('id', item.id);
          if (updErr) throw updErr;
        }
      }

      // 3. Recalcular estado y monto total de la cabecera
      const totalAmount = activeItems
        .filter(i => i.status !== 'Cancelado')
        .reduce((acc, i) => acc + (i.quantityOrdered * i.unitCost), 0);

      const nonCancelled = activeItems.filter(i => i.status !== 'Cancelado');
      const physicalNonCancelled = nonCancelled.filter(i => !( !i.productId && i.unitCost < 0 ));
      let newPoStatus = 'Pendiente';
      if (nonCancelled.length === 0) {
        newPoStatus = 'Cancelado';
      } else {
        const allFulfilled = physicalNonCancelled.length > 0 && physicalNonCancelled.every(i => i.quantityReceived >= i.quantityOrdered && i.quantityOrdered > 0);
        const anyReceived = physicalNonCancelled.some(i => i.quantityReceived > 0);
        if (allFulfilled) {
          newPoStatus = 'Cumplido';
        } else if (anyReceived) {
          newPoStatus = 'Parcial';
        } else {
          newPoStatus = 'Pendiente';
        }
      }

      const { error: poErr } = await supabase
        .from('purchase_orders')
        .update({
          oc_code: editPoCode.trim().toUpperCase(),
          supplier_id: editPoSupplierId,
          estimated_delivery_date: editPoEstimatedDeliveryDate ? new Date(editPoEstimatedDeliveryDate).toISOString() : null,
          payment_condition: editPoPaymentCondition,
          currency:editPoCurrency,
          payment_term_days: parseInt(editPoPaymentTermDays) || 0,
          notes: editPoNotes || null,
          total_amount: totalAmount,
          status: newPoStatus
        })
        .eq('id', editingPO.id);

      if (poErr) throw poErr;

      // Limpiar cache local de ítems expandidos
      setPoItemsMap(prev => {
        const next = { ...prev };
        delete next[editingPO.id];
        return next;
      });

      const sheetOk=await autoPushPOsToSheet([editingPO.id]);
      alert("Orden de Compra modificada y alineada."+(sheetOk?" Reflejada en planilla.":" La copia en planilla necesita reintento."));
      setShowEditPOModal(false);
      setEditingPO(null);
      loadAllData(true);
    } catch (err: any) {
      console.error("Error al guardar cambios de la OC:", err);
      alert("Error al actualizar la Orden de Compra: " + err.message);
    } finally {
      setIsSavingEditPO(false);
    }
  };

  const handleQuickAlignLine = async (po: any, item: any) => {
    const received = Number(item.quantity_received) || 0;
    const ordered = Number(item.quantity_ordered) || 0;
    if (received <= 0) {
      alert("No se han recibido unidades de este artículo aún.");
      return;
    }
    const confirmAlign = window.confirm(
      `¿Ajustar la cantidad solicitada de "${item.raw_product_name}" de ${ordered} a ${received} unidades (lo efectivamente recibido)?\n\n` +
      `Esto dará por cumplida esta línea y alineará el total de la Orden de Compra ${po.oc_code}.`
    );
    if (!confirmAlign) return;

    try {
      const newSubtotal = received * Number(item.unit_cost);
      const { error: itemErr } = await supabase
        .from('purchase_order_items')
        .update({
          quantity_ordered: received,
          subtotal: newSubtotal,
          status: 'Cumplido'
        })
        .eq('id', item.id);

      if (itemErr) throw itemErr;

      // Recalcular todos los ítems de esta orden
      const { data: allItems, error: allItemsErr } = await supabase
        .from('purchase_order_items')
        .select('*')
        .eq('purchase_order_id', po.id);

      if (allItemsErr) throw allItemsErr;

      const nonCancelled = (allItems || []).filter(i => i.status !== 'Cancelado');
      const allFulfilled = nonCancelled.length > 0 && nonCancelled.every(i => Number(i.quantity_received) >= Number(i.quantity_ordered));
      const anyReceived = nonCancelled.some(i => Number(i.quantity_received) > 0);
      const newPoStatus = nonCancelled.length === 0 ? 'Cancelado' : (allFulfilled ? 'Cumplido' : (anyReceived ? 'Parcial' : 'Pendiente'));
      const newTotalAmount = nonCancelled.reduce((acc, i) => acc + (Number(i.quantity_ordered) * Number(i.unit_cost)), 0);

      await supabase
        .from('purchase_orders')
        .update({
          total_amount: newTotalAmount,
          status: newPoStatus
        })
        .eq('id', po.id);

      setPoItemsMap(prev => {
        const next = { ...prev };
        delete next[po.id];
        return next;
      });

      const sheetOk=await autoPushPOsToSheet([po.id]);
      alert(`Línea alineada a ${received} unidades.`+(sheetOk?" Reflejada en planilla.":" La copia en planilla necesita reintento."));
      loadAllData(true);
    } catch (err: any) {
      console.error("Error al alinear línea:", err);
      alert("Error al alinear línea: " + err.message);
    }
  };

  const fetchReceptionDetails = async (recId: string) => {
    setLoadingRecDetail(true);
    try {
      const { data, error } = await supabase
        .from('purchase_reception_items')
        .select(`
          *,
          product:products(id, name, sku),
          purchase_order_items(purchase_orders(oc_code))
        `)
        .eq('purchase_reception_id', recId);
      
      if (error) throw error;
      setReceptionItemsDetail(data || []);
    } catch (err: any) {
      console.error("Error fetching reception details:", err);
      alert("Error al cargar detalle de recepción: " + err.message);
    } finally {
      setLoadingRecDetail(false);
    }
  };

  useEffect(() => {
    const receptionId = searchParams.get('reception');
    const reception = receptions.find(rec => rec.id === receptionId);
    if (reception && isPurchaseAdmin) {
      setSelectedReception(reception);
      void fetchReceptionDetails(reception.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, receptions, isPurchaseAdmin]);

  const handleSelectSupplierInModal = (supId: string, name: string) => {
    setReceptionSupplierId(supId);
    setModalSupplierSearchText(name);
    setIsModalSupplierDropdownOpen(false);
    
    // Clear OC selection
    setReceptionPOIds([]);
    setModalOCSearchText("");
    setReceptionItems([]);
  };

  const handleSelectOCInModal = async (poId: string, ocCode: string) => {
    if (receptionOrderLoading.current) return;
    if (!poId) {
      setReceptionPOIds([]);
      setReceptionItems(current => current.filter(item => !item.poItemId));
      setModalOCSearchText("");
      setIsModalOCDropdownOpen(false);
      return;
    }
    if (receptionPOIds.includes(poId)) {
      setReceptionPOIds(current => current.filter(id => id !== poId));
      setReceptionItems(current => current.filter(item => item.poId !== poId));
      setModalOCSearchText("");
      return;
    }
    if (receptionPOIds.length >= 20) { alert('Podés seleccionar hasta 20 OCs por recepción.'); return; }
    const po = purchaseOrders.find(order => order.id === poId);
    if (!po || po.supplier_id !== receptionSupplierId) { alert('La OC debe pertenecer al proveedor seleccionado.'); return; }
    receptionOrderLoading.current = true;
    setReceptionOrdersLoading(true);
    try {
      const {data, error} = await supabase.from('purchase_order_items')
        .select('*, product:products(id, name, sku)').eq('purchase_order_id', poId);
      if (error) throw error;
      const items = (data || []).filter(item => item.status !== 'Cancelado' && !item.shortfall_closed && Number(item.quantity_ordered) > Number(item.quantity_received)).map(item => ({
        poItemId: item.id, poId, ocCode, productId: item.product_id, productName: item.raw_product_name,
        sku: item.product?.sku, quantityOrdered: Number(item.quantity_ordered), quantityReceivedPrior: Number(item.quantity_received),
        quantityReceivedNew: Math.max(0, Number(item.quantity_ordered) - Number(item.quantity_received)), unitCost: Number(item.unit_cost)
      }));
      if (!items.length) { alert('La OC no tiene cantidades pendientes de recepción.'); return; }
      setReceptionPOIds(current => [...current, poId]);
      setReceptionItems(current => [...current, ...items]);
      setModalOCSearchText("");
      setIsModalOCDropdownOpen(false);
    } catch (error: any) { alert('Error al cargar la OC: ' + error.message); }
    finally { receptionOrderLoading.current = false; setReceptionOrdersLoading(false); }
  };


  const toggleReceiptPO = (po: any) => {
    if (selectedReceiptPOIds.includes(po.id)) { setSelectedReceiptPOIds(ids => ids.filter(id => id !== po.id)); return; }
    const first = purchaseOrders.find(order => selectedReceiptPOIds.includes(order.id));
    if (first && first.supplier_id !== po.supplier_id) { alert('Seleccioná OCs del mismo proveedor.'); return; }
    if (selectedReceiptPOIds.length >= 20) { alert('Podés seleccionar hasta 20 OCs.'); return; }
    setSelectedReceiptPOIds(ids => [...ids, po.id]);
  };

  const handleOpenReceptionForOrders = async (orders: any[]) => {
    if (receptionOrderLoading.current || !orders.length) return;
    if (orders.length > 20 || orders.some(po => po.supplier_id !== orders[0].supplier_id || ['Cumplido', 'Cancelado'].includes(po.status))) {
      alert('Seleccioná hasta 20 OCs pendientes del mismo proveedor.'); return;
    }
    receptionOrderLoading.current = true; setReceptionOrdersLoading(true);
    try {
      const { data, error } = await supabase.from('purchase_order_items').select('*, product:products(id, name, sku)').in('purchase_order_id', orders.map(po => po.id));
      if (error) throw error;
      const items = orders.flatMap(po => (data || []).filter(item => item.purchase_order_id === po.id && item.status !== 'Cancelado' && !item.shortfall_closed && Number(item.quantity_ordered) > Number(item.quantity_received)).map(item => ({
        poItemId: item.id, poId: po.id, ocCode: po.oc_code, productId: item.product_id, productName: item.raw_product_name, sku: item.product?.sku,
        quantityOrdered: Number(item.quantity_ordered), quantityReceivedPrior: Number(item.quantity_received),
        quantityReceivedNew: Math.max(0, Number(item.quantity_ordered) - Number(item.quantity_received)), unitCost: Number(item.unit_cost)
      })));
      if (orders.some(po => !items.some(item => item.poId === po.id))) { alert('Alguna OC ya no tiene cantidades pendientes. Actualizá el listado.'); return; }
      setReceptionSupplierId(orders[0].supplier_id); setModalSupplierSearchText(orders[0].supplier?.name || '');
      setReceptionSlipNumber(''); setReceptionNotes('Recepción de ' + orders.map(po => po.oc_code).join(', '));
      setReceptionPOIds(orders.map(po => po.id)); setModalOCSearchText(''); setReceptionAlignPO(false); setReceptionScrapExchange(false); setReceptionItems(items);
      setShowNewReceptionModal(true);
    } catch (error: any) { alert('Error al cargar las OCs: ' + error.message); }
    finally { receptionOrderLoading.current = false; setReceptionOrdersLoading(false); }
  };
  const handleOpenReceptionForPO = (po: any) => handleOpenReceptionForOrders([po]);

  const handleFulfillPOWithoutStock = async (poId: string, ocCode: string) => {
    const po = purchaseOrders.find(order => order.id === poId);
    if (!po) { alert("No se encontró la OC " + ocCode); return; }
    setReceptionUpdateStock(false);
    await handleOpenReceptionForPO(po);
  };

  const handleRevertPOStatus = async (poId: string, ocCode: string) => {
    try {
      const [{ data: directReceipts, error: receiptError }, { data: linkedReceipts, error: linkError }] = await Promise.all([
        supabase.from('purchase_receptions').select('id').eq('purchase_order_id', poId).limit(1),
        supabase.from('purchase_reception_orders').select('purchase_reception_id').eq('purchase_order_id', poId).limit(1),
      ]);
      if (receiptError) throw receiptError;
      if (linkError) throw linkError;
      if (directReceipts?.length || linkedReceipts?.length) {
        alert(
          `La Orden de Compra ${ocCode} ya tiene recepciones registradas.\n\n` +
          `No se debe revertir la OC directamente: ingresá a la pestaña "Recepciones" y editá el remito correspondiente para corregir cantidades o artículos. ` +
          `El sistema recalculará automáticamente el estado de la OC (Parcial / Pendiente), el stock y la deuda.`
        );
        return;
      }

      if (!confirm(`¿Revertir la Orden de Compra ${ocCode} al estado "Pendiente"?\n\nSe restablecerán las cantidades recibidas a 0 y la orden volverá a figurar como pendiente de recepción.`)) {
        return;
      }

      // 1. Revert PO items of this PO to quantity_received = 0, status = 'Pendiente'
      const { error: itemsErr } = await supabase
        .from('purchase_order_items')
        .update({
          quantity_received: 0,
          legacy_received_quantity: 0,
          shortfall_closed: false,
          status: 'Pendiente'
        })
        .eq('purchase_order_id', poId);

      if (itemsErr) throw itemsErr;

      // 2. Revert PO status to 'Pendiente'
      const { error: poErr } = await supabase
        .from('purchase_orders')
        .update({ status: 'Pendiente' })
        .eq('id', poId);

      if (poErr) throw poErr;

      const sheetOk=await autoPushPOsToSheet([poId]);
      alert(`Orden de Compra ${ocCode} revertida a Pendiente.`+(sheetOk?" Reflejada en planilla.":" La copia en planilla necesita reintento."));
      await loadAllData(true);
    } catch (err: any) {
      console.error("Error revirtiendo orden de compra:", err);
      alert("Error al revertir orden de compra: " + (err.message || String(err)));
    }
  };

  const handleOpenEditReception = async (rec: any) => {
    setEditingReception(rec);
    setEditRecSlip(rec.delivery_slip_number || "");
    const recDateStr = rec.reception_date
      ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date(rec.reception_date))
      : treasuryToday();
    setEditRecDate(recDateStr);
    setEditRecCurrency(rec.currency === 'USD' ? 'USD' : 'ARS');
    setEditRecNotes(rec.notes || "");
    setEditRecReason("");
    setEditRecUpdateStock(rec.impacts_stock !== false);
    setEditRecAlignPO(false);
    setEditRecScrapExchange(Boolean(rec.is_scrap_exchange));
    setEditRecError("");
    setEditRecItems([]);
    setShowEditReceptionModal(true);
    setLoadingEditReception(true);
    try {
      const { data, error } = await supabase
        .from('purchase_reception_items')
        .select(`
          *,
          product:products(id, name, sku),
          purchase_order_items(id, purchase_order_id, raw_product_name, quantity_ordered, quantity_received, shortfall_closed, purchase_orders(oc_code))
        `)
        .eq('purchase_reception_id', rec.id);
      if (error) throw error;
      const mapped = (data || []).map((ri: any) => {
        const poi = ri.purchase_order_items;
        const qtyThis = Number(ri.quantity_received || 0);
        const qtyTotalReceived = poi ? Number(poi.quantity_received || 0) : qtyThis;
        return {
          id: ri.id,
          poItemId: ri.purchase_order_item_id || null,
          poId: poi?.purchase_order_id || null,
          ocCode: poi?.purchase_orders?.oc_code || null,
          productId: ri.product_id || null,
          productName: ri.product?.name || ri.product_name || poi?.raw_product_name || 'Artículo sin catálogo',
          sku: ri.product?.sku || '',
          quantityOrdered: poi ? Number(poi.quantity_ordered || 0) : qtyThis,
          quantityReceivedPrior: poi ? Math.max(0, Math.round((qtyTotalReceived - qtyThis) * 1000) / 1000) : 0,
          quantityReceivedNew: qtyThis,
          unitCost: Number(ri.unit_cost || 0),
        };
      });
      setEditRecItems(mapped);
    } catch (err: any) {
      console.error("Error cargando recepción para editar:", err);
      setEditRecError("No se pudieron cargar los artículos de la recepción: " + (err.message || String(err)));
    } finally {
      setLoadingEditReception(false);
    }
  };

  const handleSaveEditReception = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingReception || savingEditReception) return;
    if (editRecItems.some(i => !Number.isFinite(i.quantityReceivedNew) || i.quantityReceivedNew < 0 || !Number.isFinite(i.unitCost) || (i.unitCost < 0 && Boolean(i.productId)))) {
      setEditRecError("Revisá las cantidades y los costos.");
      return;
    }
    const activeItems = editRecItems.filter(i => i.quantityReceivedNew > 0);
    if (!activeItems.length) {
      setEditRecError("Ingresá cantidad recibida mayor a 0 para al menos un artículo.");
      return;
    }
    const editTotal = activeItems.reduce((acc, i) => acc + (i.quantityReceivedNew * i.unitCost), 0);
    if (!Number.isFinite(editTotal) || editTotal < -0.005) {
      setEditRecError("El monto total de la recepción no puede ser negativo.");
      return;
    }
    setSavingEditReception(true);
    setEditRecError("");
    try {
      const resData: any = await receiptApi.current('/api/admin/supplier-accounts', {
        method: 'POST',
        body: JSON.stringify({
          action: 'updateReceipt',
          id: editingReception.id,
          supplierId: editingReception.supplier_id,
          slip: editRecSlip,
          date: editRecDate,
          currency: editRecCurrency,
          stock: editRecUpdateStock,
          close: editRecAlignPO,
          scrapExchange: editRecScrapExchange,
          notes: editRecNotes,
          reason: editRecReason,
          items: activeItems.map(i => ({
            id: i.id || null,
            poItemId: i.poItemId || null,
            productId: i.productId || null,
            productName: i.productName,
            quantity: i.quantityReceivedNew,
            unitCost: i.unitCost,
          })),
        }),
      });
      const sheetNotice = resData?.sheetSynced
        ? " Reflejado automáticamente en planilla."
        : resData?.sheetSyncWarning
          ? ` (Aviso Planilla: ${resData.sheetSyncWarning})`
          : "";
      alert("Recepción actualizada correctamente. Se recalcularon las OCs vinculadas, la deuda y el stock." + sheetNotice);
      setShowEditReceptionModal(false);
      setEditingReception(null);
      setSelectedReception(null);
      setPoItemsMap({});
      await loadAllData(true);
    } catch (err: any) {
      setEditRecError(err.message || String(err));
    } finally {
      setSavingEditReception(false);
    }
  };

  const handleCloseReception = () => {
    if (receiptSaving.current || receptionOrderLoading.current) return;
    setShowNewReceptionModal(false);
    if (receptionRecorded) {
      setPoItemsMap({});
      void loadAllData(true);
    }
  };

  const handleSaveReception = async (e: React.FormEvent) => {
    e.preventDefault();
    if (receiptSaving.current) return;
    if (!receptionSupplierId) { alert("Proveedor es requerido."); return; }
    if (receptionItems.some(i => !Number.isFinite(i.quantityReceivedNew) || i.quantityReceivedNew < 0 || !Number.isFinite(i.unitCost) || (i.unitCost < 0 && Boolean(i.productId)))) {
      alert("Revisá las cantidades y los costos."); return;
    }
    const activeItems = receptionItems.filter(i => i.quantityReceivedNew > 0);
    if (!activeItems.length) { alert("Ingresá cantidad recibida para al menos un artículo."); return; }
    const receptionTotal = activeItems.reduce((acc, i) => acc + (i.quantityReceivedNew * i.unitCost), 0);
    if (!Number.isFinite(receptionTotal) || receptionTotal < -0.005) {
      alert("El monto total de la recepción no puede ser negativo."); return;
    }
    if (receptionFiles.length > 5 || receptionFiles.some(file => !file.size || file.size > 10 * 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'].includes(file.type))) {
      alert('Adjuntá hasta 5 imágenes, PDF o Word de hasta 10 MB cada uno.'); return;
    }
    receiptSaving.current = true;
    setSavingReception(true);
    receiptRequestId.current ||= crypto.randomUUID();
    try {
      let sheetNotice = "";
      if (!receptionRecorded) {
        const resData: any = await receiptApi.current('/api/admin/supplier-accounts', { method: 'POST', body: JSON.stringify({
          action: 'receipt', id: receiptRequestId.current, supplierId: receptionSupplierId,
          poIds: receptionPOIds, slip: receptionSlipNumber, date: receptionDate, currency: receptionCurrency,
          stock: receptionUpdateStock, close: receptionAlignPO, scrapExchange: receptionScrapExchange, notes: receptionNotes,
          items: activeItems.map(i => ({ poItemId: i.poItemId || null, productId: i.productId || null,
            productName: i.productName, quantity: i.quantityReceivedNew, unitCost: i.unitCost }))
        }) });
        if (resData?.sheetSynced) {
          sheetNotice = " Reflejado automáticamente en hoja DocumentosDeRecepción.";
        } else if (resData?.sheetSyncWarning) {
          sheetNotice = ` (Aviso Planilla: ${resData.sheetSyncWarning})`;
        }
      }
      setReceptionRecorded(true);
      if (receptionFiles.length) {
        const form = new FormData(); form.set('id', receiptRequestId.current!);
        receptionFiles.forEach(file => form.append('files', file));
        try { await receiptApi.current('/api/admin/supplier-receipt-files', {method: 'POST', body: form}); }
        catch (error: any) { throw new Error('La recepción y la deuda ya están guardadas. No se pudieron adjuntar los archivos: ' + error.message + ' Podés reintentar sin duplicar la recepción.'); }
      }
      alert("Recepción y deuda registradas." + (receptionUpdateStock ? " Se incrementó el stock físico." : " Sin modificar stock físico.") + (receptionScrapExchange ? " Quedó marcada como pendiente de Nota de Crédito por scrap en Tesorería." : "") + sheetNotice);
      setShowNewReceptionModal(false);
      setSelectedReceiptPOIds([]);
      setReceptionSupplierId(""); setReceptionSlipNumber(""); setReceptionPOIds([]);
      setReceptionNotes(""); setReceptionItems([]); setReceptionScrapExchange(false); setModalSupplierSearchText(""); setModalOCSearchText("");
      setPoItemsMap({});
      await loadAllData(true);
    } catch (err: any) { alert("Error al registrar la recepción: " + err.message); }
    finally { receiptSaving.current = false; setSavingReception(false); }
  };

  // Helper helper function to parse CSV row text into fields
  // --- REPLENISHMENT ASSISTANT & CALCULATOR HELPERS ---
  const getValidReceptionDate = (baseDate: Date, coverageDays: number, graceDays: number = 2): { targetDate: Date; displayDays: number } => {
    // Total working days to add:
    // Coverage days from stock + transit, plus customer fulfillment window (1 a 3 días hábiles)
    let workingDaysToAdd = Math.max(0, Math.floor(coverageDays)) + Math.max(0, graceDays);

    let current = new Date(baseDate);

    // If starting on Sunday, advance to Monday
    if (current.getDay() === 0) {
      current.setDate(current.getDate() + 1);
    }

    while (workingDaysToAdd > 0) {
      current.setDate(current.getDate() + 1);
      // Skip Sunday (day 0) as it is non-working
      if (current.getDay() !== 0) {
        workingDaysToAdd--;
      }
    }

    // If result lands on Sunday, move back to Saturday
    if (current.getDay() === 0) {
      current.setDate(current.getDate() - 1);
    }

    const dMidnight = new Date(current.getFullYear(), current.getMonth(), current.getDate()).getTime();
    const bMidnight = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate()).getTime();
    const displayDays = Math.max(0, Math.round((dMidnight - bMidnight) / (1000 * 60 * 60 * 24)));

    return { targetDate: current, displayDays };
  };

  const handleSyncCostsFromSheet = async () => {
    if (syncingCosts) return;
    setSyncingCosts(true);
    try {
      const data = await receiptApi.current('/api/admin/sync-costs', { method: 'POST' });
      if (!data.success) {
        throw new Error(data.error || 'Error desconocido al sincronizar costos');
      }
      alert(`Costos actualizados.\n\n• Productos revisados: ${data.products}\n• Compras vinculadas: ${data.purchases}\n• Costos completos: ${data.complete}\n\nRevisá los costos parciales y las alertas en Costos y rentabilidad.`);
      await loadAllData(true);
    } catch (err: any) {
      console.error("Error sincronizando costos:", err);
      alert("❌ Error al sincronizar costos desde Google Sheets: " + err.message);
    } finally {
      setSyncingCosts(false);
    }
  };

  const fetchBaseReplenishmentDataset = async (minDays: number = 30, startDate?: string, endDate?: string) => {
    const fetchDays = Math.max(30, minDays || 30);
    const limitDate = new Date();
    limitDate.setDate(limitDate.getDate() - fetchDays);
    const defaultCutoffStr = limitDate.toISOString().split('T')[0];

    const effectiveCutoffStr = startDate && startDate < defaultCutoffStr ? startDate : defaultCutoffStr;

    type SaleRow = {
      item_id: string;
      order_id: string;
      order_date: string;
      product_id: string | null;
      product_name: string | null;
      quantity: number;
    };
    const fetchDbSales = async () => {
      const records: RawSaleRecord[] = [];
      let cursor: SaleRow | undefined;
      for (;;) {
        const { data, error } = await supabase.rpc('purchase_replenishment_sales', {
          p_from: effectiveCutoffStr,
          p_to: endDate ?? null,
          p_after_date: cursor?.order_date ?? null,
          p_after_order: cursor?.order_id ?? null,
          p_after_item: cursor?.item_id ?? null,
        });
        if (error) throw error;
        const rows = data as SaleRow[] | null;
        if (!rows?.length) break;

        for (const item of rows) {
          records.push({
            orderKey: `db_${item.order_id}`,
            productId: item.product_id,
            productName: (item.product_name || '').trim(),
            quantity: Number(item.quantity),
            orderDate: item.order_date,
            source: 'db',
          });
        }
        cursor = rows[rows.length - 1];
      }
      return records;
    };

    const fetchUnimportedOrders = async () => {
      try {
        const unRes = await fetch('/api/admin/unimported-orders');
        if (unRes.ok) return await unRes.json();
      } catch (err) {
        console.warn("No se pudieron cargar pedidos no importados para reposición:", err);
      }
      return null;
    };

    const [
      saleRecords,
      unimportedData,
      { data: latestProducts, error: prodErr },
      { data: transitData, error: transitErr },
    ] = await Promise.all([
      fetchDbSales(),
      fetchUnimportedOrders(),
      supabase
        .from('products')
        .select('id, name, sku, stock_physical, stock_reserved, stock_current, price, cost_price, unified_cost, category, is_active, is_discontinued')
        .eq('is_active', true)
        .eq('is_discontinued', false),
      supabase
        .from('purchase_order_items')
        .select('product_id, raw_product_name, quantity_ordered, quantity_received, purchase_orders!inner(status)')
        .neq('purchase_orders.status', 'Cumplido')
        .neq('purchase_orders.status', 'Cancelado'),
    ]);

    if (prodErr) throw prodErr;
    if (transitErr) throw transitErr;

    const unimportedReservesMap: Record<string, number> = {};
    const unimportedReservesNormMap: Record<string, number> = {};
    if (unimportedData && unimportedData.unimportedOrders) {
      let totalUnRes = 0;
      let totalUnSales = 0;

      unimportedData.unimportedOrders.forEach((order: any, ordIdx: number) => {
        const ordDate = (order.orderDate || '').split('T')[0];
        const isWithinPeriod = ordDate >= effectiveCutoffStr && (!endDate || ordDate <= endDate);
        const sheetOrderKey = `sheet_${order.id || order.orderCode || ordIdx}_${ordDate}`;

        order.items?.forEach((it: any) => {
          const qty = Number(it.quantity) || 0;
          if (qty <= 0) return;

          const norm = (it.normalizedName || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-z0-9]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();

          if (isWithinPeriod && ordDate) {
            saleRecords.push({
              orderKey: sheetOrderKey,
              productId: it.productId || null,
              productName: it.normalizedName || it.productName || '',
              quantity: qty,
              orderDate: ordDate,
              source: 'sheet',
            });
            totalUnSales += qty;
          }

          if (order.isReserved) {
            if (it.productId) {
              unimportedReservesMap[it.productId] = (unimportedReservesMap[it.productId] || 0) + qty;
            }
            if (norm) {
              unimportedReservesNormMap[norm] = (unimportedReservesNormMap[norm] || 0) + qty;
            }
            totalUnRes += qty;
          }
        });
      });

      setUnimportedStats({
        ordersCount: unimportedData.unimportedOrders.length,
        reservedUnits: totalUnRes,
        salesUnits: totalUnSales,
      });
    }

    const transitMap: Record<string, number> = {};
    const transitNormMap: Record<string, number> = {};

    transitData?.forEach(item => {
      const pId = item.product_id;
      const pName = (item.raw_product_name || '').trim();
      const qtyOrdered = Number(item.quantity_ordered) || 0;
      const qtyReceived = Number(item.quantity_received) || 0;
      const pending = Math.max(0, qtyOrdered - qtyReceived);
      if (pId) {
        transitMap[pId] = (transitMap[pId] || 0) + pending;
      }
      if (pName) {
        const norm = pName
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        transitNormMap[norm] = (transitNormMap[norm] || 0) + pending;
      }
    });

    return {
      saleRecords,
      unimportedReservesMap,
      unimportedReservesNormMap,
      latestProducts: latestProducts || [],
      transitMap,
      transitNormMap,
    };
  };

  const applyBudgetAndUnitCapsToResults = (
    rawItems: ReplenishmentItemResult[],
    maxUnitsVal: number,
    budgetLimitVal: number,
    targetDays: number
  ) => {
    const results = rawItems.map(r => ({ ...r }));

    // 1. Cap at configured maximum total units
    if (maxUnitsVal > 0) {
      const totalIdealUnits = results.reduce((acc, item) => acc + item.quantityDefaultSuggested, 0);
      if (totalIdealUnits > maxUnitsVal) {
        const ratio = maxUnitsVal / totalIdealUnits;
        let currentUnitsSum = 0;

        results.forEach(item => {
          const exactScaled = item.quantityDefaultSuggested * ratio;
          const floored = Math.floor(exactScaled);
          item.quantitySuggested = floored;
          item.subtotal = floored * item.unitCost;
          item.remainder = exactScaled - floored;
          currentUnitsSum += floored;
        });

        let unitsRemaining = maxUnitsVal - currentUnitsSum;
        const sortedByRemainder = [...results]
          .filter(item => item.quantityDefaultSuggested > 0)
          .sort((a, b) => {
            const abcWeightA = a.abcClass === 'A' ? 2 : a.abcClass === 'B' ? 1 : 0;
            const abcWeightB = b.abcClass === 'A' ? 2 : b.abcClass === 'B' ? 1 : 0;
            if (abcWeightB !== abcWeightA) return abcWeightB - abcWeightA;
            return (b.remainder || 0) - (a.remainder || 0);
          });

        let idx = 0;
        while (unitsRemaining > 0 && sortedByRemainder.length > 0) {
          const item = sortedByRemainder[idx % sortedByRemainder.length];
          item.quantitySuggested += 1;
          item.subtotal = item.quantitySuggested * item.unitCost;
          unitsRemaining--;
          idx++;
        }
      }
    }

    // 2. Apply budget constraint maintaining strict proportionality
    if (budgetLimitVal > 0) {
      const totalIdealCost = results.reduce((acc, item) => acc + (item.quantitySuggested * item.unitCost), 0);
      if (totalIdealCost > budgetLimitVal && totalIdealCost > 0) {
        const ratio = budgetLimitVal / totalIdealCost;
        let remainingBudget = budgetLimitVal;

        results.forEach(item => {
          const exactScaled = item.quantitySuggested * ratio;
          const floored = Math.floor(exactScaled);
          item.quantitySuggested = floored;
          item.subtotal = floored * item.unitCost;
          item.remainder = exactScaled - floored;
          remainingBudget -= item.subtotal;
        });

        const sortedByRemainder = [...results]
          .filter(item => item.unitCost > 0)
          .sort((a, b) => {
            const abcWeightA = a.abcClass === 'A' ? 2 : a.abcClass === 'B' ? 1 : 0;
            const abcWeightB = b.abcClass === 'A' ? 2 : b.abcClass === 'B' ? 1 : 0;
            if (abcWeightB !== abcWeightA) return abcWeightB - abcWeightA;
            return (b.remainder || 0) - (a.remainder || 0);
          });

        for (const item of sortedByRemainder) {
          if (remainingBudget >= item.unitCost) {
            item.quantitySuggested += 1;
            item.subtotal = item.quantitySuggested * item.unitCost;
            remainingBudget -= item.unitCost;
          }
        }
      }
    }

    // Calculate summary totals
    let totalCost = 0;
    let coverageSum = 0;
    let coverageCount = 0;
    results.forEach(item => {
      totalCost += item.subtotal;
      const finalCoverage = item.vpdActive > 0
        ? Math.max(0, ((item.stockAvailable + item.transit + item.quantitySuggested) / item.vpdActive))
        : 999;
      if (finalCoverage < 999) {
        coverageSum += finalCoverage;
        coverageCount++;
      }
    });

    const itemsBeingOrdered = results.filter(r => r.quantitySuggested > 0);
    let earliestDeliveryDateDisplay = 'Sin urgencia';
    let earliestDeliveryDays = 999;
    let earliestTargetDate: Date | null = null;

    if (itemsBeingOrdered.length > 0) {
      itemsBeingOrdered.forEach(it => {
        if (it.daysUntilStockout < earliestDeliveryDays) {
          earliestDeliveryDays = it.daysUntilStockout;
          earliestTargetDate = it.tentativeDateObj;
        }
      });

      if (earliestDeliveryDays <= 0) {
        earliestDeliveryDateDisplay = '¡Hoy! (Sin stock)';
      } else if (earliestDeliveryDays < 365 && earliestTargetDate) {
        earliestDeliveryDateDisplay = `${formatDateDDMMYYYY(earliestTargetDate)} (en ${earliestDeliveryDays}d)`;
      }
    }

    return {
      results,
      totalCost,
      averageCoverage: coverageCount > 0 ? (coverageSum / coverageCount) : targetDays,
      earliestDeliveryDateDisplay,
    };
  };

  // --- GLOBAL REPLENISHMENT RADAR HANDLERS ---
  const persistRadarConfigSilently = async (updated: ReplenishmentRadarConfig) => {
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(REPLENISHMENT_RADAR_SETTING_ID, JSON.stringify(updated));
      }
      await supabase
        .from('site_settings')
        .upsert(
          {
            id: REPLENISHMENT_RADAR_SETTING_ID,
            value: JSON.stringify(updated),
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'id' }
        );
    } catch (err) {
      console.warn('Guardado local activo para radarConfig:', err);
    }
  };

  const handleApplyRadarTargetDays = (rawDays: number) => {
    const cleanDays = Math.max(1, Math.min(365, Math.round(Number(rawDays) || 30)));
    setRadarTargetDaysInput(String(cleanDays));
    const nextCfg: ReplenishmentRadarConfig = {
      ...radarConfig,
      targetDays: cleanDays,
      configured: true,
    };
    setRadarConfig(nextCfg);

    if (radarItems.length > 0) {
      const recomputed = radarItems.map(item =>
        computeItemMetricsForMode({
          baseItem: item,
          historyMode: 'auto',
          customDays: 15,
          seasonalityMult: Number(calcSeasonality) || 1.0,
          targetDays: cleanDays,
          graceDays: Number(nextCfg.graceDays) || 2,
        })
      );
      recomputed.sort((a, b) => {
        if (b.priorityScore !== a.priorityScore) return b.priorityScore - a.priorityScore;
        return b.subtotal - a.subtotal;
      });
      setRadarItems(recomputed);
      setRadarWindowSummary(summarizeReplenishmentWindows(recomputed));
    }
    void persistRadarConfigSilently(nextCfg);
  };

  const handleOpenSupplierInSimulator = (supplierId: string, supplierName: string) => {
    if (!supplierId) return;
    setAssistantViewMode('supplier_simulator');
    setCalcSupplierId(supplierId);
    setCalcSupplierSearchText(supplierName);
    setCalcDaysToCover(String(radarConfig.targetDays || 30));
    void handleCalculateReplenishment(undefined, undefined, supplierId);
  };

  const handleSaveRadarConfig = async (newConfig: ReplenishmentRadarConfig, showNotification = true) => {
    setSavingRadarConfig(true);
    const updated: ReplenishmentRadarConfig = {
      ...newConfig,
      configured: true,
    };
    setRadarConfig(updated);
    setRadarTargetDaysInput(String(updated.targetDays || 30));
    try {
      await persistRadarConfigSilently(updated);
      if (showNotification) {
        setShowRadarSupplierModal(false);
      }
      void handleLoadGlobalRadar(updated);
    } finally {
      setSavingRadarConfig(false);
    }
  };

  const handleLoadGlobalRadar = async (overrideConfig?: ReplenishmentRadarConfig) => {
    const cfg = overrideConfig || radarConfig;
    setRadarLoading(true);
    try {
      const dataset = await fetchBaseReplenishmentDataset(30);
      const { items, windowSummary } = buildReplenishmentAnalysis({
        products: dataset.latestProducts,
        suppliers,
        relations,
        saleRecords: dataset.saleRecords,
        unimportedReservesMap: dataset.unimportedReservesMap,
        unimportedReservesNormMap: dataset.unimportedReservesNormMap,
        transitMap: dataset.transitMap,
        transitNormMap: dataset.transitNormMap,
        supplierFilterId: 'RADAR',
        excludedSupplierIds: cfg.excludedSupplierIds || [],
        includeUnassignedUrgent: cfg.includeUnassignedUrgent ?? true,
        historyMode: 'auto',
        customDays: 15,
        seasonalityMult: Number(calcSeasonality) || 1.0,
        targetDays: Number(cfg.targetDays) || 30,
        graceDays: Number(cfg.graceDays) || 2,
        defaultSmoothOutliers: cfg.smoothOutliers ?? true,
      });

      setRadarItems(items);
      setRadarWindowSummary(windowSummary);
    } catch (err: any) {
      console.error('Error cargando Radar Global de Compras:', err);
    } finally {
      setRadarLoading(false);
    }
  };

  useEffect(() => {
    if (activeSubTab === 'purchase_calculator' && radarConfigLoaded && suppliers.length > 0 && radarItems.length === 0 && !radarLoading) {
      void handleLoadGlobalRadar();
    }
  }, [activeSubTab, radarConfigLoaded, suppliers.length]);

  const handleToggleRadarItemSpike = (productId: string) => {
    const updated = radarItems.map(item => {
      if (item.productId !== productId) return item;
      const nextInclude = !item.includeOutlierSpike;
      return computeItemMetricsForMode({
        baseItem: {
          ...item,
          includeOutlierSpike: nextInclude,
        },
        historyMode: 'auto',
        customDays: 15,
        seasonalityMult: Number(calcSeasonality) || 1.0,
        targetDays: Number(radarConfig.targetDays) || 30,
        graceDays: Number(radarConfig.graceDays) || 2,
      });
    });
    setRadarItems(updated);
    setRadarWindowSummary(summarizeReplenishmentWindows(updated));
  };

  const handleChangeRadarItemSupplier = (productId: string, newSupplierId: string) => {
    const updated = radarItems.map(item => {
      if (item.productId !== productId) return item;
      const supOpt = item.availableSuppliers.find(s => s.supplierId === newSupplierId);
      const supObj = suppliers.find(s => s.id === newSupplierId);
      const hasSupplierCost = Boolean(supOpt && supOpt.purchaseCost > 0);
      const nextCost = hasSupplierCost ? supOpt!.purchaseCost : item.unitCost;
      const nextLead = supOpt ? supOpt.leadTimeDays : (Number(supObj?.delivery_time_days) || 5);
      const nextSafety = supOpt ? supOpt.safetyStockDays : (Number(supObj?.safety_stock_days) || 7);

      return computeItemMetricsForMode({
        baseItem: {
          ...item,
          supplierId: newSupplierId,
          supplierName: supOpt?.supplierName || supObj?.name || 'Sin proveedor asignado',
          unitCost: nextCost,
          costSource: hasSupplierCost ? 'supplier' : item.costSource,
          isEstimatedCost: hasSupplierCost ? false : item.isEstimatedCost,
          leadTimeDays: nextLead,
          safetyStockDays: nextSafety,
        },
        historyMode: 'auto',
        customDays: 15,
        seasonalityMult: Number(calcSeasonality) || 1.0,
        targetDays: Number(radarConfig.targetDays) || 30,
        graceDays: Number(radarConfig.graceDays) || 2,
      });
    });
    setRadarItems(updated);
  };

  const handleGeneratePOsFromRadar = async (onlySupplierId?: string) => {
    const targetSupFilter = onlySupplierId || (radarSelectedSupplierId !== 'ALL' ? radarSelectedSupplierId : undefined);
    const visibleActionable = radarItems.filter(item => {
      if (item.quantitySuggested <= 0) return false;
      if (targetSupFilter && item.supplierId !== targetSupFilter) return false;
      if (radarUrgencyFilter !== 'all_actionable' && item.urgencyLevel !== radarUrgencyFilter) return false;
      return true;
    });

    if (visibleActionable.length === 0) {
      alert("No hay productos con cantidad sugerida mayor a cero en la selección actual.");
      return;
    }

    const withSupplier = visibleActionable.filter(it => Boolean(it.supplierId));
    const withoutSupplier = visibleActionable.filter(it => !it.supplierId);

    if (withSupplier.length === 0) {
      alert("Los artículos seleccionados no tienen un proveedor asignado. Asignales un proveedor desde el selector de la fila antes de generar la OC.");
      return;
    }

    const grouped: Record<string, ReplenishmentItemResult[]> = {};
    for (const item of withSupplier) {
      if (!grouped[item.supplierId]) grouped[item.supplierId] = [];
      grouped[item.supplierId].push(item);
    }

    const supEntries = Object.entries(grouped);
    const breakdownLines = supEntries.map(([sId, items]) => {
      const sName = items[0]?.supplierName || suppliers.find(s => s.id === sId)?.name || 'Proveedor';
      const units = items.reduce((a, b) => a + b.quantitySuggested, 0);
      const sub = items.reduce((a, b) => a + b.quantitySuggested * b.unitCost, 0);
      return `• 1 OC para ${sName}: ${items.length} prod. (${units} u.) — ${formatPrice(sub)}`;
    });

    const estimatedItems = withSupplier.filter(it => it.isEstimatedCost);
    const estimatedWarning = estimatedItems.length > 0
      ? `\n\n⚠️ ATENCIÓN: ${estimatedItems.length} producto(s) NO tienen costo real cargado y se está usando un costo estimado (70% del precio de venta):\n${estimatedItems
          .slice(0, 8)
          .map(it => `• ${it.name}: ${formatPrice(it.unitCost)} (estimado)`)
          .join('\n')}${estimatedItems.length > 8 ? `\n... y ${estimatedItems.length - 8} más.` : ''}\nCargá el costo real en el producto o corregilo en la OC antes de enviarla.`
      : '';

    const msg = supEntries.length === 1
      ? `¿Confirmás generar la Orden de Compra para ${supEntries[0][1][0]?.supplierName || 'el proveedor seleccionado'}?\n\n${breakdownLines[0]}${estimatedWarning}`
      : `Se generarán ${supEntries.length} Órdenes de Compra POR SEPARADO (una por cada proveedor):\n\n${breakdownLines.join('\n')}${
          withoutSupplier.length > 0 ? `\n\n(${withoutSupplier.length} artículo(s) sin proveedor asignado serán omitidos).` : ''
        }${estimatedWarning}\n\n¿Confirmás la generación?`;

    if (!confirm(msg)) return;

    setRadarGeneratingPO(true);
    try {
      let poOffset = 0;
      const createdPoIds: string[] = [];
      for (const [supId, items] of supEntries) {
        poOffset++;
        const nextNum = purchaseOrders.length + poOffset;
        const ocCode = `OP-RADAR-${String(nextNum).padStart(5, '0')}`;
        const total = items.reduce((acc, i) => acc + (i.quantitySuggested * i.unitCost), 0);

        let minDaysToStockout = 999;
        let earliestDateForPo: Date | null = null;
        items.forEach(it => {
          if (typeof it.daysUntilStockout === 'number' && it.daysUntilStockout < minDaysToStockout) {
            minDaysToStockout = it.daysUntilStockout;
            earliestDateForPo = it.tentativeDateObj;
          }
        });
        const estDelivery = earliestDateForPo || getValidReceptionDate(new Date(), Math.max(0, minDaysToStockout), 0).targetDate;

        const { data: newPo, error: poErr } = await supabase
          .from('purchase_orders')
          .insert({
            oc_code: ocCode,
            supplier_id: supId,
            order_date: new Date().toISOString(),
            estimated_delivery_date: estDelivery.toISOString(),
            payment_condition: 'Cuenta Corriente',
            total_amount: total,
            status: 'Pendiente',
            notes: `OC generada desde Radar Inteligente de Compras (Recibir antes del ${formatDateDDMMYYYY(estDelivery)})`,
          })
          .select()
          .single();

        if (poErr) throw poErr;

        const itemsIns = items.map(item => ({
          purchase_order_id: newPo.id,
          product_id: item.productId,
          raw_product_name: item.name,
          quantity_ordered: item.quantitySuggested,
          unit_cost: item.unitCost,
          subtotal: item.quantitySuggested * item.unitCost,
        }));

        const { error: linesErr } = await supabase
          .from('purchase_order_items')
          .insert(itemsIns);

        if (linesErr) throw linesErr;
        createdPoIds.push(newPo.id);
      }

      const sheetOk=await autoPushPOsToSheet(createdPoIds);

      alert(
        supEntries.length === 1
          ? `Orden de Compra generada para ${supEntries[0][1][0]?.supplierName}.`+(sheetOk?" Reflejada en planilla.":" La copia en planilla necesita reintento.")
          : `Se generaron ${supEntries.length} OCs separadas por proveedor.`+(sheetOk?" Reflejadas en planilla.":" La copia en planilla necesita reintento.")
      );
      await loadAllData(true);
      navigateSubTab("purchase_orders");
    } catch (err: any) {
      alert("Error al generar OCs desde el Radar: " + err.message);
    } finally {
      setRadarGeneratingPO(false);
    }
  };

  // --- SIMULATOR / CALCULATOR HANDLERS ---
  const handleCalculateReplenishment = async (
    overrideHistoryType?: HistoryWindowMode,
    overrideHistoryPeriod?: string,
    overrideSupplierId?: string,
    overrideSmoothOutliers?: boolean
  ) => {
    const activeSupId = overrideSupplierId ?? calcSupplierId;
    if (!activeSupId) {
      alert("Por favor seleccioná un proveedor o la opción de Todos los Proveedores.");
      return;
    }

    const activeHistoryType = overrideHistoryType ?? calcHistoryType;
    const activePeriodStr = overrideHistoryPeriod ?? calcHistoryPeriod;
    const activeSmooth = overrideSmoothOutliers ?? calcSmoothOutliers;

    let customDays = 15;
    if (activeHistoryType === 'days') {
      customDays = Math.max(1, Number(activePeriodStr) || 15);
    } else if (activeHistoryType === 'range') {
      if (!calcStartDate || !calcEndDate) {
        alert("Por favor ingresá tanto la fecha de inicio como la de fin para el rango.");
        return;
      }
      const start = new Date(calcStartDate);
      const end = new Date(calcEndDate);
      const diffTime = Math.abs(end.getTime() - start.getTime());
      customDays = Math.max(1, Math.ceil(diffTime / (1000 * 60 * 60 * 24)));
    }

    setCalcLoading(true);
    setCalcResults([]);
    try {
      const dataset = await fetchBaseReplenishmentDataset(
        customDays,
        activeHistoryType === 'range' ? calcStartDate : undefined,
        activeHistoryType === 'range' ? calcEndDate : undefined
      );

      const targetDays = Number(calcDaysToCover) || 30;
      const seasonalityMult = Number(calcSeasonality) || 1.0;
      const graceDays = Number(calcDeliveryGraceDays) || 0;

      const { items, windowSummary } = buildReplenishmentAnalysis({
        products: dataset.latestProducts,
        suppliers,
        relations,
        saleRecords: dataset.saleRecords,
        unimportedReservesMap: dataset.unimportedReservesMap,
        unimportedReservesNormMap: dataset.unimportedReservesNormMap,
        transitMap: dataset.transitMap,
        transitNormMap: dataset.transitNormMap,
        supplierFilterId: activeSupId,
        historyMode: activeHistoryType,
        customDays,
        customStartDate: activeHistoryType === 'range' ? calcStartDate : undefined,
        customEndDate: activeHistoryType === 'range' ? calcEndDate : undefined,
        seasonalityMult,
        targetDays,
        graceDays,
        defaultSmoothOutliers: activeSmooth,
      });

      const { results, totalCost, averageCoverage, earliestDeliveryDateDisplay } = applyBudgetAndUnitCapsToResults(
        items,
        Number(calcMaxUnits) || 0,
        Number(calcBudget) || 0,
        targetDays
      );

      setCalcResults(results);
      setCalcWindowSummary(windowSummary);
      setCalcTotalCost(totalCost);
      setCalcAverageCoverage(averageCoverage);
      setCalcTargetDeliveryDate(earliestDeliveryDateDisplay);
    } catch (err: any) {
      alert("Error en el cálculo: " + err.message);
    } finally {
      setCalcLoading(false);
    }
  };

  const handleQuickSwitchCalcWindow = (mode: HistoryWindowMode, days?: number) => {
    setCalcHistoryType(mode);
    const periodStr = days ? String(days) : calcHistoryPeriod;
    if (days) setCalcHistoryPeriod(String(days));

    if (calcResults.length === 0) return;

    const customDays = days || Number(periodStr) || 15;
    const targetDays = Number(calcDaysToCover) || 30;
    const seasonalityMult = Number(calcSeasonality) || 1.0;
    const graceDays = Number(calcDeliveryGraceDays) || 0;

    const recomputed = calcResults.map(item =>
      computeItemMetricsForMode({
        baseItem: item,
        historyMode: mode,
        customDays,
        seasonalityMult,
        targetDays,
        graceDays,
      })
    );

    const { results, totalCost, averageCoverage, earliestDeliveryDateDisplay } = applyBudgetAndUnitCapsToResults(
      recomputed,
      Number(calcMaxUnits) || 0,
      Number(calcBudget) || 0,
      targetDays
    );

    setCalcResults(results);
    setCalcWindowSummary(summarizeReplenishmentWindows(results));
    setCalcTotalCost(totalCost);
    setCalcAverageCoverage(averageCoverage);
    setCalcTargetDeliveryDate(earliestDeliveryDateDisplay);
  };

  const handleToggleCalcItemSpike = (productId: string) => {
    const customDays = Number(calcHistoryPeriod) || 15;
    const targetDays = Number(calcDaysToCover) || 30;
    const seasonalityMult = Number(calcSeasonality) || 1.0;
    const graceDays = Number(calcDeliveryGraceDays) || 0;

    const recomputed = calcResults.map(item => {
      if (item.productId !== productId) return item;
      return computeItemMetricsForMode({
        baseItem: {
          ...item,
          includeOutlierSpike: !item.includeOutlierSpike,
        },
        historyMode: calcHistoryType,
        customDays,
        seasonalityMult,
        targetDays,
        graceDays,
      });
    });

    const { results, totalCost, averageCoverage, earliestDeliveryDateDisplay } = applyBudgetAndUnitCapsToResults(
      recomputed,
      Number(calcMaxUnits) || 0,
      Number(calcBudget) || 0,
      targetDays
    );

    setCalcResults(results);
    setCalcWindowSummary(summarizeReplenishmentWindows(results));
    setCalcTotalCost(totalCost);
    setCalcAverageCoverage(averageCoverage);
    setCalcTargetDeliveryDate(earliestDeliveryDateDisplay);
  };

  const handleToggleAllCalcSpikes = (smoothAll: boolean) => {
    setCalcSmoothOutliers(smoothAll);
    if (calcResults.length === 0) return;

    const customDays = Number(calcHistoryPeriod) || 15;
    const targetDays = Number(calcDaysToCover) || 30;
    const seasonalityMult = Number(calcSeasonality) || 1.0;
    const graceDays = Number(calcDeliveryGraceDays) || 0;

    const recomputed = calcResults.map(item =>
      computeItemMetricsForMode({
        baseItem: {
          ...item,
          includeOutlierSpike: !smoothAll,
        },
        historyMode: calcHistoryType,
        customDays,
        seasonalityMult,
        targetDays,
        graceDays,
      })
    );

    const { results, totalCost, averageCoverage, earliestDeliveryDateDisplay } = applyBudgetAndUnitCapsToResults(
      recomputed,
      Number(calcMaxUnits) || 0,
      Number(calcBudget) || 0,
      targetDays
    );

    setCalcResults(results);
    setCalcWindowSummary(summarizeReplenishmentWindows(results));
    setCalcTotalCost(totalCost);
    setCalcAverageCoverage(averageCoverage);
    setCalcTargetDeliveryDate(earliestDeliveryDateDisplay);
  };

  const handleGeneratePOFromCalc = async (onlySupplierId?: string) => {
    const itemsToOrder = calcResults.filter(r => {
      if (r.quantitySuggested <= 0) return false;
      if (onlySupplierId) {
        const supId = calcSupplierId === "ALL"
          ? (r.supplierId || (relations.find(rel => rel.product_id === r.productId && rel.is_primary) || relations.find(rel => rel.product_id === r.productId))?.supplier_id || "")
          : calcSupplierId;
        if (supId !== onlySupplierId) return false;
      }
      return true;
    });
    if (itemsToOrder.length === 0) {
      alert("No hay artículos con cantidad sugerida mayor a cero.");
      return;
    }

    const grouped: Record<string, any[]> = {};
    for (const item of itemsToOrder) {
      let supId = calcSupplierId;
      if (calcSupplierId === "ALL") {
        supId = item.supplierId || (relations.find(r => r.product_id === item.productId && r.is_primary) || relations.find(r => r.product_id === item.productId))?.supplier_id || "";
      }
      if (!supId) continue;
      if (!grouped[supId]) grouped[supId] = [];
      grouped[supId].push(item);
    }

    const supEntries = Object.entries(grouped);
    if (supEntries.length === 0) {
      alert("Los artículos seleccionados no tienen un proveedor vinculado.");
      return;
    }

    const breakdownLines = supEntries.map(([sId, items]) => {
      const sName = items[0]?.supplierName || suppliers.find(s => s.id === sId)?.name || 'Proveedor';
      const units = items.reduce((a, b) => a + b.quantitySuggested, 0);
      const sub = items.reduce((a, b) => a + b.quantitySuggested * b.unitCost, 0);
      return `• 1 OC para ${sName}: ${items.length} prod. (${units} u.) — ${formatPrice(sub)}`;
    });

    const estimatedItems = itemsToOrder.filter(it => it.isEstimatedCost);
    const estimatedWarning = estimatedItems.length > 0
      ? `\n\n⚠️ ATENCIÓN: ${estimatedItems.length} producto(s) NO tienen costo real cargado y se está usando un costo estimado (70% del precio de venta):\n${estimatedItems
          .slice(0, 8)
          .map(it => `• ${it.name}: ${formatPrice(it.unitCost)} (estimado)`)
          .join('\n')}${estimatedItems.length > 8 ? `\n... y ${estimatedItems.length - 8} más.` : ''}\nCargá el costo real en el producto o corregilo en la OC antes de enviarla.`
      : '';

    const confirmMsg = supEntries.length === 1
      ? `¿Confirmás la generación de la Orden de Compra para ${supEntries[0][1][0]?.supplierName || suppliers.find(s => s.id === supEntries[0][0])?.name || 'el proveedor'}?\n\n${breakdownLines[0]}${estimatedWarning}`
      : `Se generarán ${supEntries.length} Órdenes de Compra POR SEPARADO (una por cada proveedor):\n\n${breakdownLines.join('\n')}${estimatedWarning}\n\n¿Confirmás la generación?`;

    if (!confirm(confirmMsg)) {
      return;
    }

    setCalcLoading(true);
    try {
      let poIdx = 0;
      const createdPoIds: string[] = [];
      for (const [supId, items] of supEntries) {
        poIdx++;
        const nextNum = purchaseOrders.length + poIdx;
        const ocCode = `OP-AUTO-${String(nextNum).padStart(5, '0')}`;
        const total = items.reduce((acc, i) => acc + (i.quantitySuggested * i.unitCost), 0);

        // Find earliest days until stockout for items in this PO
        let minDaysToStockout = 999;
        let earliestDateForPo: Date | null = null;
        items.forEach(it => {
          if (typeof it.daysUntilStockout === 'number' && it.daysUntilStockout < minDaysToStockout) {
            minDaysToStockout = it.daysUntilStockout;
            earliestDateForPo = it.tentativeDateObj;
          }
        });
        const estDelivery = earliestDateForPo || getValidReceptionDate(new Date(), Math.max(0, minDaysToStockout), 0).targetDate;

        const { data: newPo, error: poErr } = await supabase
          .from('purchase_orders')
          .insert({
            oc_code: ocCode,
            supplier_id: supId,
            order_date: new Date().toISOString(),
            estimated_delivery_date: estDelivery.toISOString(),
            payment_condition: 'Cuenta Corriente',
            total_amount: total,
            status: 'Pendiente',
            notes: `OC de reabastecimiento (Recibir antes del ${formatDateDDMMYYYY(estDelivery)} para evitar quiebre de stock)`
          })
          .select()
          .single();

        if (poErr) throw poErr;

        const itemsIns = items.map(item => ({
          purchase_order_id: newPo.id,
          product_id: item.productId,
          raw_product_name: item.name,
          quantity_ordered: item.quantitySuggested,
          unit_cost: item.unitCost,
          subtotal: item.quantitySuggested * item.unitCost
        }));

        const { error: linesErr } = await supabase
          .from('purchase_order_items')
          .insert(itemsIns);

        if (linesErr) throw linesErr;
        createdPoIds.push(newPo.id);
      }

      const sheetOk=await autoPushPOsToSheet(createdPoIds);

      alert("Órdenes de Compra generadas."+(sheetOk?" Reflejadas en planilla.":" La copia en planilla necesita reintento."));
      await loadAllData(true);
      navigateSubTab("purchase_orders");
    } catch (err: any) {
      alert("Error al generar OCs: " + err.message);
    } finally {
      setCalcLoading(false);
    }
  };

  const handleGenerateStaggeredPOs = async () => {
    const itemsToOrder = calcResults.filter(r => r.quantitySuggested > 0);
    if (itemsToOrder.length === 0) {
      alert("No hay artículos para escalonar.");
      return;
    }

    const intervals = Number(staggeredInterval) || 15;
    const deliveries = Number(staggeredDeliveriesCount) || 4;

    const estimatedItems = itemsToOrder.filter(it => it.isEstimatedCost);
    const estimatedWarning = estimatedItems.length > 0
      ? `\n\n⚠️ ATENCIÓN: ${estimatedItems.length} producto(s) NO tienen costo real cargado (usando estimado 70% del precio de venta):\n${estimatedItems
          .slice(0, 8)
          .map(it => `• ${it.name}: ${formatPrice(it.unitCost)} (estimado)`)
          .join('\n')}${estimatedItems.length > 8 ? `\n... y ${estimatedItems.length - 8} más.` : ''}`
      : '';

    if (!confirm(`¿Confirmás la división del pedido en ${deliveries} entregas separadas por ${intervals} días?${estimatedWarning}`)) {
      return;
    }

    setCalcLoading(true);
    setShowStaggeredModal(false);
    try {
      const grouped: Record<string, any[]> = {};
      for (const item of itemsToOrder) {
        let supId = calcSupplierId;
        if (calcSupplierId === "ALL") {
          const rel = relations.find(r => r.product_id === item.productId && r.is_primary) || relations.find(r => r.product_id === item.productId);
          supId = rel ? rel.supplier_id : "";
        }
        if (!supId) continue;
        if (!grouped[supId]) grouped[supId] = [];
        grouped[supId].push(item);
      }

      const createdPoIds: string[] = [];
      for (const [supId, items] of Object.entries(grouped)) {
        const supplierObj = suppliers.find(s => s.id === supId);
        const baseLeadTime = Number(supplierObj?.delivery_time_days) || 5;

        for (let step = 0; step < deliveries; step++) {
          const nextNum = purchaseOrders.length + 1 + step;
          const ocCode = `OP-ESC-${String(nextNum).padStart(4, '0')}-${step + 1}/${deliveries}`;
          
          const stepItems = items.map(item => {
            const qty = item.quantitySuggested;
            const baseQty = Math.floor(qty / deliveries);
            const remainder = qty % deliveries;
            const stepQty = step < remainder ? baseQty + 1 : baseQty;
            return {
              ...item,
              stepQty
            };
          }).filter(i => i.stepQty > 0);

          if (stepItems.length === 0) continue;

          const total = stepItems.reduce((acc, i) => acc + (i.stepQty * i.unitCost), 0);
          const daysOffset = baseLeadTime + (step * intervals);
          const deliveryDate = new Date();
          deliveryDate.setDate(deliveryDate.getDate() + daysOffset);

          const { data: newPo, error: poErr } = await supabase
            .from('purchase_orders')
            .insert({
              oc_code: ocCode,
              supplier_id: supId,
              order_date: new Date().toISOString(),
              estimated_delivery_date: deliveryDate.toISOString(),
              payment_condition: 'Cuenta Corriente',
              total_amount: total,
              status: 'Pendiente',
              notes: `Entrega escalonada ${step + 1}/${deliveries} de reabastecimiento automático`
            })
            .select()
            .single();

          if (poErr) throw poErr;

          const itemsIns = stepItems.map(item => ({
            purchase_order_id: newPo.id,
            product_id: item.productId,
            raw_product_name: item.name,
            quantity_ordered: item.stepQty,
            unit_cost: item.unitCost,
            subtotal: item.stepQty * item.unitCost
          }));

          const { error: linesErr } = await supabase
            .from('purchase_order_items')
            .insert(itemsIns);

          if (linesErr) throw linesErr;
          createdPoIds.push(newPo.id);
        }
      }

      const sheetOk=await autoPushPOsToSheet(createdPoIds);

      alert(`Pedidos escalonados creados (${createdPoIds.length} OCs).`+(sheetOk?" Reflejadas en planilla.":" La copia en planilla necesita reintento."));
      await loadAllData(true);
      navigateSubTab("purchase_orders");
    } catch (err: any) {
      alert("Error al generar pedidos escalonados: " + err.message);
    } finally {
      setCalcLoading(false);
    }
  };

  // --- COSTOS & BOM HELPERS ---
  const fetchBom = async (productId: string) => {
    if (!productId) {
      setBomComponents([]);
      return;
    }
    setLoadingBom(true);
    try {
      const { data, error } = await supabase
        .from('product_boms')
        .select('*')
        .eq('parent_product_id', productId);
      
      if (error) {
        console.error("Error loading BOM from database:", error);
        alert("Error al cargar componentes de receta: " + error.message);
        setBomComponents([]);
      } else if (data) {
        // Map component relation in-memory using already fetched products array
        const mappedData = data.map(item => {
          const comp = products.find(p => p.id === item.component_product_id);
          return {
            ...item,
            component: comp || null
          };
        });
        setBomComponents(mappedData);
      }
      
      const prod = products.find(p => p.id === productId);
      if (prod) {
        setBomLaborCost(prod.labor_cost?.toString() || "0");
        setBomOverheadCost(prod.overhead_cost?.toString() || "0");
      }
    } catch (err: any) {
      console.error("Error loading BOM:", err);
      alert("Error inesperado al cargar la receta: " + err.message);
    } finally {
      setLoadingBom(false);
    }
  };

  const handleSaveBomCosts = async () => {
    if (!selectedBomProductId) return;
    setSavingBomCosts(true);
    try {
      const labor = parseFloat(bomLaborCost) || 0;
      const overhead = parseFloat(bomOverheadCost) || 0;
      const { error } = await supabase
        .from('products')
        .update({
          labor_cost: labor,
          overhead_cost: overhead
        })
        .eq('id', selectedBomProductId);
      if (error) throw error;
      
      alert("Costos de producción actualizados correctamente.");
      await loadAllData(true);
      await fetchBom(selectedBomProductId);
    } catch (err: any) {
      alert("Error al guardar costos: " + err.message);
    } finally {
      setSavingBomCosts(false);
    }
  };

  const handleAddBomComponent = async () => {
    if (!selectedBomProductId || !selectedComponentId) return;
    try {
      const qty = parseFloat(bomComponentQuantity) || 0;
      const waste = parseFloat(bomComponentWaste) || 0;
      if (qty <= 0) {
        alert("La cantidad debe ser mayor a 0");
        return;
      }

      const { error } = await supabase
        .from('product_boms')
        .insert({
          parent_product_id: selectedBomProductId,
          component_product_id: selectedComponentId,
          quantity: qty,
          waste_percentage: waste
        });
      if (error) {
        if (error.code === '23505') {
          alert("Este componente ya forma parte de la receta de este producto.");
        } else {
          throw error;
        }
        return;
      }

      setBomComponentQuantity("1");
      setBomComponentWaste("0");
      setSelectedComponentId("");
      await loadAllData(true);
      await fetchBom(selectedBomProductId);
    } catch (err: any) {
      alert("Error al agregar componente: " + err.message);
    }
  };

  const handleDeleteBomComponent = async (id: string) => {
    if (!confirm("¿Seguro que deseas eliminar este componente de la receta?")) return;
    try {
      const { error } = await supabase
        .from('product_boms')
        .delete()
        .eq('id', id);
      if (error) throw error;

      await loadAllData(true);
      await fetchBom(selectedBomProductId);
    } catch (err: any) {
      alert("Error al eliminar componente: " + err.message);
    }
  };

  // --- ORDEN DE PRODUCCION HELPERS ---
  const loadProductionBom = async (productId: string) => {
    if (!productId) {
      setProdComponents([]);
      return;
    }
    try {
      const { data: boms } = await supabase
        .from('product_boms')
        .select(`
          id,
          component_product_id,
          quantity,
          waste_percentage
        `)
        .eq('parent_product_id', productId);
        
      if (!boms || boms.length === 0) {
        setProdComponents([]);
        return;
      }

      const items = boms.map(bom => {
        const compProduct = products.find(p => p.id === bom.component_product_id);
        const isGeneric = compProduct?.is_generic || false;
        const targetProduct = (isGeneric && compProduct?.mapped_real_product_id) 
          ? products.find(p => p.id === compProduct.mapped_real_product_id) 
          : compProduct;

        const defaultSku = compProduct?.sku || "";
        const defaultName = compProduct?.name || "";
        const stockPhysical = targetProduct?.stock_physical || 0;
        
        // Buscar variantes del producto real
        const compParentId = targetProduct?.parent_id || targetProduct?.id;
        const relatedVariants = targetProduct ? products.filter(p => p.id === compParentId || p.parent_id === compParentId) : [];
        
        return {
          bom_id: bom.id,
          product_id: bom.component_product_id,
          default_sku: defaultSku,
          default_name: defaultName + (isGeneric ? " [Genérico]" : ""),
          default_qty: bom.quantity,
          waste_percentage: bom.waste_percentage || 0,
          selected_variant_id: targetProduct?.id || bom.component_product_id, // Por defecto al producto real mapeado
          quantity_to_consume: bom.quantity * (1 + (bom.waste_percentage || 0) / 100),
          stock_physical: stockPhysical,
          variants: relatedVariants.length > 0 ? relatedVariants : [targetProduct].filter(Boolean)
        };
      });
      
      setProdComponents(items);
    } catch (err) {
      console.error("Error loading production BOM:", err);
    }
  };

  const handleRegisterProduction = async () => {
    if (!prodProductId || !prodQuantity) return;
    const qtyToProduce = parseFloat(prodQuantity) || 0;
    if (qtyToProduce <= 0) {
      alert("La cantidad a producir debe ser mayor a 0");
      return;
    }

    // Validar si tiene componentes cargados
    if (prodComponents.length === 0) {
      alert("El producto no tiene una receta (BOM) configurada o no tiene componentes.");
      return;
    }

    setIsRegisteringProduction(true);
    try {
      // 1. Obtener ID del usuario actual
      const { data: { user } } = await supabase.auth.getUser();
      const userId = user?.id || null;

      // 2. Registrar el log de producción
      const prodType = products.find(p => p.id === prodProductId)?.production_type === 'ensamblado' ? 'ensamblado' : 'fabricacion';
      const { data: logData, error: logError } = await supabase
        .from('production_logs')
        .insert({
          product_id: prodProductId,
          quantity: qtyToProduce,
          type: prodType,
          notes: prodNotes || null,
          created_by: userId
        })
        .select()
        .single();
      
      if (logError) throw logError;

      // 3. Registrar consumos y transacciones de inventario
      const consumptions = [];
      const stockTransactions = [];

      for (const comp of prodComponents) {
        const variantProduct = products.find(p => p.id === comp.selected_variant_id);
        const unitCost = variantProduct?.cost_price || 0;
        const totalConsumed = comp.quantity_to_consume * qtyToProduce;

        // Registrar detalle del consumo
        consumptions.push({
          production_log_id: logData.id,
          component_product_id: comp.selected_variant_id,
          quantity_consumed: totalConsumed,
          unit_cost: unitCost
        });

        // Registrar transacción de inventario (resta stock de componentes)
        stockTransactions.push({
          product_id: comp.selected_variant_id,
          quantity: totalConsumed, // se restará en el trigger
          type: 'Produccion Consumo',
          reference_id: logData.id,
          user_id: userId
        });
      }

      // Registrar los consumos de producción
      const { error: consError } = await supabase
        .from('production_consumptions')
        .insert(consumptions);
      if (consError) throw consError;

      // Registrar transacciones de inventario de consumo
      const { error: txConsError } = await supabase
        .from('inventory_transactions')
        .insert(stockTransactions);
      if (txConsError) throw txConsError;

      // 4. Registrar transacción de ingreso de stock del producto final
      const { error: txProdError } = await supabase
        .from('inventory_transactions')
        .insert({
          product_id: prodProductId,
          quantity: qtyToProduce, // sumará stock
          type: 'Produccion Ingreso',
          reference_id: logData.id,
          user_id: userId
        });
      if (txProdError) throw txProdError;

      alert("Producción registrada exitosamente. Se ha actualizado el stock.");
      setProdQuantity("1");
      setProdNotes("");
      setProdComponents([]);
      setProdProductId("");
      await loadAllData(true);
    } catch (err: any) {
      alert("Error al registrar producción: " + err.message);
    } finally {
      setIsRegisteringProduction(false);
    }
  };

  // --- INSUMOS HELPERS ---
  const handleAdjustInsumoStock = async () => {
    if (!selectedInsumoToAdjust || !insumoAdjustQty) return;
    const qty = parseFloat(insumoAdjustQty) || 0;
    if (qty <= 0) {
      alert("La cantidad debe ser mayor a 0");
      return;
    }

    setIsAdjustingInsumo(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const userId = user?.id || null;

      const finalQty = insumoAdjustType === 'egreso' ? -qty : qty;
      const { error } = await supabase
        .from('inventory_transactions')
        .insert({
          product_id: selectedInsumoToAdjust.id,
          quantity: finalQty,
          type: 'Ajuste',
          user_id: userId
        });
      if (error) throw error;

      alert("Ajuste de stock registrado correctamente.");
      setSelectedInsumoToAdjust(null);
      setInsumoAdjustQty("1");
      await loadAllData(true);
    } catch (err: any) {
      alert("Error al ajustar stock: " + err.message);
    } finally {
      setIsAdjustingInsumo(false);
    }
  };

  const handleUpdateGenericMapping = async () => {
    if (!selectedGenericToMap) return;
    setIsUpdatingMapping(true);
    try {
      const { error } = await supabase
        .from('products')
        .update({ mapped_real_product_id: newMappedRealProductId || null })
        .eq('id', selectedGenericToMap.id);
      if (error) throw error;

      alert("Mapeo centralizado actualizado correctamente. Todos los costos y stock se sincronizaron.");
      setSelectedGenericToMap(null);
      setNewMappedRealProductId("");
      await loadAllData(true);
    } catch (err: any) {
      alert("Error al actualizar mapeo: " + err.message);
    } finally {
      setIsUpdatingMapping(false);
    }
  };

  const fetchSupplierComparison = async (prodId: string) => {
    if (!prodId) {
      setSupplierComparisonItems([]);
      return;
    }
    setLoadingComparison(true);
    try {
      const selectedProd = products.find(p => p.id === prodId);
      if (!selectedProd) return;

      // 1. Fetch active price lists
      const { data: activeLists, error: alErr } = await supabase
        .from('price_lists')
        .select('id, list_number, supplier_id, suppliers(name), list_date, currency')
        .eq('is_active', true);
      if (alErr) throw alErr;

      if (!activeLists || activeLists.length === 0) {
        setSupplierComparisonItems([]);
        return;
      }

      // 2. Fetch price list items for the SKU
      const listIds = activeLists.map(al => al.id);
      const { data: items, error: itemsErr } = await supabase
        .from('price_list_items')
        .select('*')
        .in('price_list_id', listIds)
        .eq('sku', selectedProd.sku);
      if (itemsErr) throw itemsErr;

      // Map to combined data
      const mapped = (items || []).map(item => {
        const listInfo = activeLists.find(al => al.id === item.price_list_id);
        const supplierName = (Array.isArray(listInfo?.suppliers) ? listInfo.suppliers[0]?.name : (listInfo?.suppliers as any)?.name) || 'Proveedor desconocido';
        const supplierId = listInfo?.supplier_id;
        const listNumber = listInfo?.list_number;
        const listDate = listInfo?.list_date;
        const currency = listInfo?.currency || 'ARS';

        let listCost = Number(item.list_cost) || 0;
        const discount = Number(item.discount) || 0;
        const taxes = Number(item.taxes) || 21.0;

        // Convertir a ARS si la lista está en USD
        if (currency === 'USD') {
          listCost = listCost * usdExchangeRate;
        }
        
        let netCost = listCost;
        if (item.discount_type === 'percentage') {
          netCost = listCost * (1 - discount / 100);
        } else if (item.discount_type === 'fixed') {
          netCost = listCost - discount;
        }
        
        const totalCost = netCost * (1 + taxes / 100);

        return {
          ...item,
          supplierName,
          supplierId,
          listNumber,
          validFrom: listDate, // Mapeamos list_date a validFrom para retrocompatibilidad en la UI
          netCost,
          totalCost,
          currency
        };
      });

      // Sort by netCost ascending
      mapped.sort((a, b) => a.netCost - b.netCost);
      setSupplierComparisonItems(mapped);
    } catch (err) {
      console.error("Error fetching supplier comparison:", err);
    } finally {
      setLoadingComparison(false);
    }
  };

  const handlePromoteToFabricado = async (productId: string) => {
    try {
      const { error } = await supabase
        .from('products')
        .update({ production_type: 'fabricado' })
        .eq('id', productId);
      if (error) throw error;

      alert("El producto ha sido cambiado a 'Fabricado por nosotros' correctamente. Su costo real fue recalculado.");
      await loadAllData(true);
    } catch (err: any) {
      alert("Error al promover producto: " + err.message);
    }
  };

  const handleSetPrimarySupplier = async (productId: string, supplierId: string) => {
    try {
      // Set all other supplier relations for this product as is_primary = false
      await supabase
        .from('product_supplier_relations')
        .update({ is_primary: false })
        .eq('product_id', productId);

      // Upsert relation for this supplier as is_primary = true
      const { error } = await supabase
        .from('product_supplier_relations')
        .upsert({
          product_id: productId,
          supplier_id: supplierId,
          is_primary: true
        }, { onConflict: 'product_id,supplier_id' });

      if (error) throw error;
      
      alert("Proveedor principal actualizado correctamente.");
      await loadAllData(true);
      if (compareProductId) {
        await fetchSupplierComparison(compareProductId);
      }
    } catch (err: any) {
      alert("Error al establecer proveedor principal: " + err.message);
    }
  };

  // Claims/Exchanges handlers
  const handleViewClaimDetail = async (claim: any) => {
    setSelectedClaim(claim);
    setResolutionMessage(claim.resolution_message || "");
    setLoadingClaimDetail(true);
    try {
      const { data: rItems } = await supabase
        .from("return_items")
        .select("*, products(name, sku)")
        .eq("return_id", claim.id);
      setClaimReturnItems(rItems || []);

      const { data: eItems } = await supabase
        .from("exchange_items")
        .select("*, products(name, sku)")
        .eq("return_id", claim.id);
      setClaimExchangeItems(eItems || []);

      if (claim.orders?.client_id) {
        setEvalSettlementMethod("cuenta_corriente");
      } else {
        setEvalSettlementMethod("caja");
      }

      if (paymentMethods.length > 0) {
        const cashMethod = paymentMethods.find(p => /efectivo|^contado$/i.test(p.name || ""));
        if (cashMethod) setEvalPaymentMethodId(cashMethod.id);
        else setEvalPaymentMethodId(paymentMethods[0].id);
      }
    } catch (err) {
      console.error("Error loading claim details:", err);
      alert("Error al cargar detalles del reclamo.");
    } finally {
      setLoadingClaimDetail(false);
    }
  };

  const handleApproveClaim = async (claim: any) => {
    if (!claim) return;
    
    if (!resolutionMessage.trim()) {
      alert("Debe ingresar un mensaje de resolución / respuesta al cliente para continuar.");
      return;
    }
    
    // Dynamic recalculation of exchange and difference amounts
    const finalExchangeAmount = claimExchangeItems.reduce((sum, item) => sum + (item.unit_price * item.quantity), 0);
    const finalDifferenceAmount = finalExchangeAmount - claim.refund_amount;
    
    // Check cash register if using cash settlement
    const isCashPayment = evalPaymentMethodId && /efectivo|^contado$/i.test(paymentMethods.find(p => p.id === evalPaymentMethodId)?.name || "");
    const needsCashRegister = (finalDifferenceAmount !== 0) && (evalSettlementMethod === 'caja') && (isCashPayment || finalDifferenceAmount < 0);
    
    if (needsCashRegister && !openRegister) {
      alert("No hay una caja diaria abierta. Debe abrir caja primero para registrar movimientos de efectivo.");
      return;
    }

    setEvaluatingClaimId(claim.id);
    try {
      // 1a. Sync final exchange items in the database
      const { error: deleteError } = await supabase
        .from("exchange_items")
        .delete()
        .eq("return_id", claim.id);
      if (deleteError) throw deleteError;

      if (claimExchangeItems.length > 0) {
        const exchangeItemsToInsert = claimExchangeItems.map(item => ({
          return_id: claim.id,
          product_id: item.product_id,
          quantity: item.quantity,
          unit_price: item.unit_price
        }));
        const { error: excItemsError } = await supabase
          .from('exchange_items')
          .insert(exchangeItemsToInsert);
        if (excItemsError) throw excItemsError;
      }

      // 1b. Update returns_exchanges status, exchange_amount, difference_amount to 'Resuelto'
      const { error: updateError } = await supabase
        .from("returns_exchanges")
        .update({ 
          status: "Resuelto",
          exchange_amount: finalExchangeAmount,
          difference_amount: finalDifferenceAmount,
          resolution_message: resolutionMessage.trim()
        })
        .eq("id", claim.id);
      if (updateError) throw updateError;

      // 2. Perform Cash / Ledger adjustments
      if (finalDifferenceAmount !== 0) {
        const pm = paymentMethods.find(p => p.id === evalPaymentMethodId);
        const pmName = pm ? pm.name : 'Postventa';

        if (evalSettlementMethod === 'caja') {
          const isRefund = finalDifferenceAmount < 0;
          const amtToRecord = Math.abs(finalDifferenceAmount);

          const { data: txData, error: txError } = await supabase
            .from('cash_transactions')
            .insert({
              register_id: openRegister.id,
              type: isRefund ? 'egreso' : 'ingreso',
              category: isRefund ? 'devolucion_reembolso' : 'cobro_pedido',
              amount: amtToRecord,
              currency: 'ARS',
              exchange_rate: 1.0,
              payment_method_id: evalPaymentMethodId,
              reference_id: claim.id,
              notes: `Aprobación Reclamo Pedido #${claim.orders?.legacy_code || claim.order_id?.substring(0,8)}. Razón: ${claim.reason}`,
              created_by: claim.created_by
            })
            .select()
            .single();
          if (txError) throw txError;

          const registerDiff = isRefund ? -amtToRecord : amtToRecord;
          const newExpectedArs = openRegister.expected_balance_ars + registerDiff;

          const { error: regError } = await supabase
            .from('cash_registers')
            .update({ expected_balance_ars: newExpectedArs })
            .eq('id', openRegister.id);
          if (regError) throw regError;

          if (claim.orders?.client_id) {
            const { error: pmError } = await supabase
              .from('client_payments')
              .insert({
                client_id: claim.orders.client_id,
                order_id: claim.order_id,
                amount: -finalDifferenceAmount,
                currency: 'ARS',
                exchange_rate: 1.0,
                payment_method_id: evalPaymentMethodId,
                cash_transaction_id: txData.id,
                notes: `Ajuste postventa registrado en caja (${pmName})`
              });
            if (pmError) throw pmError;
          }
        } else if (evalSettlementMethod === 'cuenta_corriente' && claim.orders?.client_id) {
          const { error: pmError } = await supabase
            .from('client_payments')
            .insert({
              client_id: claim.orders.client_id,
              order_id: claim.order_id,
              amount: -finalDifferenceAmount,
              currency: 'ARS',
              exchange_rate: 1.0,
              payment_method_id: evalPaymentMethodId || 'a3a890a8-b677-4b7b-8ffb-d36c2e7b5ad3',
              notes: `Ajuste postventa imputado en Cuenta Corriente. Razón: ${claim.reason}`
            });
          if (pmError) throw pmError;
        }
      }

      // 3. Logistics Integration: Create CAMB order if replacement items exist OR we need to collect returned items
      const hasExchangeItems = claimExchangeItems.length > 0;
      const hasReturnItems = claimReturnItems.length > 0;

      if (hasExchangeItems || hasReturnItems) {
        let sellerId = claim.orders?.seller_id;
        if (!sellerId) {
          const { data: sData } = await supabase.from("sellers").select("id").limit(1);
          if (sData && sData.length > 0) {
            sellerId = sData[0].id;
          } else {
            sellerId = "a0d663bb-a536-47a3-83f5-09bd26bbde70";
          }
        }

        const shippingSnapshot = claim.orders?.shipping_address_snapshot || null;

        const returnNotes = claimReturnItems
          .map(i => `${i.quantity}x ${i.products?.name} (${i.restock_action === 'reingreso_stock' ? 'Volver a Stock' : 'Descarte por Defectuoso'})`)
          .join("\n- ");

        const deliveryNotes = `🔄 RECLAMO / CAMBIO APROBADO (ID Reclamo: ${claim.id.substring(0,8)})\n` +
          (hasReturnItems ? `➡️ TRAER DE REGRESO DE CLIENTE:\n- ${returnNotes}\n` : "") +
          `➡️ MOTIVO: ${claim.reason}`;

        const { data: newOrder, error: orderError } = await supabase
          .from("orders")
          .insert({
            seller_id: sellerId,
            customer_name: claim.orders?.customer_name || 'Desconocido',
            client_id: claim.orders?.client_id || null,
            locality: claim.orders?.locality || '',
            address: claim.orders?.address || '',
            google_maps_link: claim.orders?.google_maps_link || '',
            shipping_address_id: claim.orders?.shipping_address_id || null,
            shipping_address_snapshot: shippingSnapshot,
            payment_method_id: evalPaymentMethodId || 'a3a890a8-b677-4b7b-8ffb-d36c2e7b5ad3',
            freight_type: 'Flete Propio',
            status: 'Listo para Entregar',
            payment_status: finalDifferenceAmount <= 0 ? 'Abonado' : 'Pendiente',
            total_amount: finalDifferenceAmount > 0 ? finalDifferenceAmount : 0,
            legacy_code: `CAMB-${claim.orders?.legacy_code || claim.orders?.id?.substring(0,6) || claim.id.substring(0,6)}`,
            delivery_notes: deliveryNotes,
            delivery_detail: deliveryNotes,
            initial_delivery_date: claim.orders?.initial_delivery_date || new Date().toISOString().split('T')[0],
            max_delivery_date: claim.orders?.max_delivery_date || new Date().toISOString().split('T')[0],
            logistics_zone_id: claim.orders?.logistics_zone_id || null
          })
          .select()
          .single();

        if (orderError) throw orderError;

        if (hasExchangeItems) {
          const itemsToInsert = claimExchangeItems.map(item => ({
            order_id: newOrder.id,
            product_id: item.product_id,
            product_name: item.products?.name || 'Desconocido',
            quantity: item.quantity,
            unit_price: item.unit_price,
            historical_unit_cost: 0,
            discount_percentage: 0
          }));

          const { error: itemsError } = await supabase
            .from("order_items")
            .insert(itemsToInsert);
          if (itemsError) throw itemsError;
        }
      }

      alert("Reclamo aprobado con éxito. Se actualizó el stock, la caja y se generó el pedido de cambio logístico 'CAMB' para la hoja de ruta.");
      setSelectedClaim(null);
      await loadAllData(true);
    } catch (err: any) {
      console.error("Error approving claim:", err);
      alert("Error al aprobar el reclamo: " + err.message);
    } finally {
      setEvaluatingClaimId(null);
    }
  };

  const handleRejectClaim = async (claimId: string) => {
    if (!resolutionMessage.trim()) {
      alert("Debe ingresar un mensaje de resolución / motivo de rechazo para continuar.");
      return;
    }
    setEvaluatingClaimId(claimId);
    try {
      const { error } = await supabase
        .from("returns_exchanges")
        .update({ 
          status: "Rechazado",
          rejection_reason: resolutionMessage.trim(),
          resolution_message: resolutionMessage.trim()
        })
        .eq("id", claimId);
      if (error) throw error;

      alert("Reclamo rechazado con éxito.");
      setSelectedClaim(null);
      await loadAllData(true);
    } catch (err: any) {
      console.error("Error rejecting claim:", err);
      alert("Error al rechazar el reclamo: " + err.message);
    } finally {
      setEvaluatingClaimId(null);
    }
  };

  const startEditSupplier = (sup: Supplier) => {
    setEditingSupplier(sup);
    setNewSupplierName(sup.name || "");
    setNewSupplierLegal(sup.legal_name || "");
    setNewSupplierCuit(sup.cuit || "");
    setNewSupplierDiscount(sup.base_discount_percentage || 0);
    setNewSupplierDelivery(sup.delivery_time_days || 0);
    setNewSupplierBankName(sup.bank_details?.bank_name || "");
    setNewSupplierAccount(sup.bank_details?.account_number || "");
    setNewSupplierCbu(sup.bank_details?.cbu || "");
    setNewSupplierAlias(sup.bank_details?.alias || "");
    
    setNewSupplierBusinessUnit(sup.business_unit || "Zono");
    setNewSupplierContacts(sup.contacts || "");
    setNewSupplierPhone(sup.phone || "");
    setNewSupplierAddress(sup.address || "");
    setNewSupplierLocality(sup.locality || "");
    setNewSupplierGpsLocation(sup.gps_location || "");
    setNewSupplierNotes(sup.notes || "");
    setNewSupplierDeliveryText(sup.delivery_time_text || "");
    setNewSupplierMainProducts(sup.main_products || "");
    setNewSupplierDiscount1(sup.discount_1?.toString() || "0");
    setNewSupplierDiscount2(sup.discount_2?.toString() || "0");
    setNewSupplierSurcharges(sup.surcharges?.toString() || "0");
    setNewSupplierDiscountCash(sup.discount_cash?.toString() || "0");
    setNewSupplierBonusCoef(sup.bonus_coef?.toString() || "1.0");

    setIsSupplierFormOpen(true);
  };

  const closeSupplierForm = () => {
    setEditingSupplier(null);
    setNewSupplierName("");
    setNewSupplierLegal("");
    setNewSupplierCuit("");
    setNewSupplierDiscount(0);
    setNewSupplierDelivery(0);
    setNewSupplierBankName("");
    setNewSupplierAccount("");
    setNewSupplierCbu("");
    setNewSupplierAlias("");
    
    setNewSupplierBusinessUnit("Zono");
    setNewSupplierContacts("");
    setNewSupplierPhone("");
    setNewSupplierAddress("");
    setNewSupplierLocality("");
    setNewSupplierGpsLocation("");
    setNewSupplierNotes("");
    setNewSupplierDeliveryText("");
    setNewSupplierMainProducts("");
    setNewSupplierDiscount1("0");
    setNewSupplierDiscount2("0");
    setNewSupplierSurcharges("0");
    setNewSupplierDiscountCash("0");
    setNewSupplierBonusCoef("1.0");

    setIsSupplierFormOpen(false);
  };

  const handleSyncSuppliersAndCatalog = async () => {
    try {
      setSyncingSuppliers(true);
      const res = await fetch("/api/admin/sync-products", { method: "POST" });
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || "Error al sincronizar");
      }
      await loadAllData(true);
      alert(`Sincronización completada con éxito:\n• ${data.suppliersCreatedCount || 0} proveedores nuevos registrados en la base de datos.\n• ${data.relationsLinkedCount || 0} vínculos producto-proveedor actualizados.\n• ${data.pricesUpdatedCount || 0} precios de productos actualizados.`);
    } catch (err: any) {
      alert("Error al sincronizar proveedores: " + err.message);
    } finally {
      setSyncingSuppliers(false);
    }
  };

  // Create or Update Supplier
  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSupplierName) return;

    try {
      const bankDetails = {
        bank_name: newSupplierBankName,
        account_number: newSupplierAccount,
        cbu: newSupplierCbu,
        alias: newSupplierAlias
      };

      const payload = {
        name: newSupplierName,
        legal_name: newSupplierLegal || null,
        cuit: newSupplierCuit || null,
        base_discount_percentage: Number(newSupplierDiscount) || 0,
        delivery_time_days: Number(newSupplierDelivery) || 0,
        bank_details: bankDetails,
        business_unit: newSupplierBusinessUnit,
        contacts: newSupplierContacts || null,
        phone: newSupplierPhone || null,
        address: newSupplierAddress || null,
        locality: newSupplierLocality || null,
        gps_location: newSupplierGpsLocation || null,
        notes: newSupplierNotes || null,
        delivery_time_text: newSupplierDeliveryText || null,
        main_products: newSupplierMainProducts || null,
        discount_1: Number(newSupplierDiscount1) || 0,
        discount_2: Number(newSupplierDiscount2) || 0,
        surcharges: Number(newSupplierSurcharges) || 0,
        discount_cash: Number(newSupplierDiscountCash) || 0,
        bonus_coef: Number(newSupplierBonusCoef) || 1.0
      };

      if (editingSupplier) {
        // UPDATE
        const { data, error } = await supabase
          .from("suppliers")
          .update(payload)
          .eq("id", editingSupplier.id)
          .select()
          .single();

        if (error) throw error;
        setSuppliers(prev => prev.map(s => s.id === editingSupplier.id ? data : s));
        alert("Proveedor actualizado con éxito.");
      } else {
        // CREATE
        const { data, error } = await supabase
          .from("suppliers")
          .insert(payload)
          .select()
          .single();

        if (error) throw error;
        setSuppliers(prev => [...prev, data]);
        alert("Proveedor registrado con éxito.");
      }

      closeSupplierForm();
    } catch (err) {
      alert("Error al guardar el proveedor: " + (err as any).message);
    }
  };

  // Delete Supplier
  const handleDeleteSupplier = async (id: string) => {
    if (!confirm("¿Seguro que querés eliminar este proveedor? Esto borrará todas sus listas de precios asociadas.")) return;
    try {
      const { error } = await supabase.from("suppliers").delete().eq("id", id);
      if (error) throw error;
      setSuppliers(prev => prev.filter(s => s.id !== id));
    } catch (err) {
      alert("Error al eliminar: " + (err as any).message);
    }
  };

  // Import Price List
  const handleImportPriceList = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSupplierId || !newPlNumber || !plRawText) {
      alert("Completá todos los campos requeridos.");
      return;
    }

    setSubmittingPl(true);
    try {
      const lines = plRawText.split("\n");
      const parsedItems: {sku: string, list_cost: number, discount: number, discount_type: string, taxes: number}[] = [];

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line || i === 0 && line.toLowerCase().startsWith("sku")) continue; // Ignorar cabecera

        const cols = line.split(/[,\t]/);
        if (cols.length >= 2) {
          const sku = cols[0].trim();
          const list_cost = Number(cols[1].trim());
          const discount = cols[2] ? Number(cols[2].trim()) : 0;
          const discount_type = cols[3] ? cols[3].trim().toLowerCase() : 'percentage';
          const taxes = cols[4] ? Number(cols[4].trim()) : 21.0;

          if (sku && !isNaN(list_cost)) {
            parsedItems.push({
              sku,
              list_cost,
              discount,
              discount_type: discount_type === 'fixed' ? 'fixed' : 'percentage',
              taxes
            });
          }
        }
      }

      if (parsedItems.length === 0) {
        throw new Error("No se encontraron registros válidos para importar. Asegurate de que el formato sea SKU, COSTO (separado por coma o tab).");
      }

      if (newPlActive) {
        await supabase
          .from("price_lists")
          .update({ is_active: false })
          .eq("supplier_id", selectedSupplierId);
      }

      const { data: newPl, error: plErr } = await supabase
        .from("price_lists")
        .insert({
          supplier_id: selectedSupplierId,
          list_number: newPlNumber,
          list_date: newPlDate,
          is_active: newPlActive,
          currency: newPlCurrency
        })
        .select()
        .single();

      if (plErr) throw plErr;

      const itemsToInsert = parsedItems.map(item => ({
        price_list_id: newPl.id,
        sku: item.sku,
        list_cost: item.list_cost,
        discount: item.discount,
        discount_type: item.discount_type,
        taxes: item.taxes
      }));

      const { error: itemsErr } = await supabase.from("price_list_items").insert(itemsToInsert);
      if (itemsErr) throw itemsErr;

      alert(`Lista de precios importada correctamente. Se cargaron ${parsedItems.length} artículos.`);
      setIsPricelistFormOpen(false);
      setPlRawText("");
      setNewPlNumber("");
      setNewPlCurrency("ARS");
      loadAllData();

    } catch (err) {
      alert("Error al importar lista: " + (err as any).message);
    } finally {
      setSubmittingPl(false);
    }
  };

  // Toggle active price list
  const handleTogglePriceList = async (listId: string, supplierId: string) => {
    try {
      await supabase.from("price_lists").update({ is_active: false }).eq("supplier_id", supplierId);
      const { error } = await supabase.from("price_lists").update({ is_active: true }).eq("id", listId);
      if (error) throw error;
      
      alert("Lista de precios activada.");
      loadAllData();
    } catch (err) {
      alert("Error al activar lista: " + (err as any).message);
    }
  };

  // Fetch price list items for inspection
  const handleViewPriceListItems = async (pl: PriceList) => {
    setInspectingPriceList(pl);
    setLoadingInspectingItems(true);
    setPlModalSearchQuery("");
    try {
      const { data, error } = await supabase
        .from('price_list_items')
        .select('*')
        .eq('price_list_id', pl.id)
        .order('sku');
      if (error) throw error;
      setInspectingItems(data || []);
    } catch (err: any) {
      console.error("Error fetching price list items:", err);
      alert("Error al cargar ítems de la lista: " + err.message);
    } finally {
      setLoadingInspectingItems(false);
    }
  };

  // Associate product with supplier
  const handleRelationChange = async (productId: string, supplierId: string, isPrimary: boolean) => {
    try {
      if (!supplierId) {
        await supabase.from("product_supplier_relations").delete().eq("product_id", productId);
      } else {
        if (isPrimary) {
          await supabase.from("product_supplier_relations").update({ is_primary: false }).eq("product_id", productId);
        }

        const { error } = await supabase
          .from("product_supplier_relations")
          .upsert({
            product_id: productId,
            supplier_id: supplierId,
            is_primary: isPrimary
          }, { onConflict: 'product_id,supplier_id' });

        if (error) throw error;
      }
      loadAllData(true);
    } catch (err) {
      alert("Error al vincular: " + (err as any).message);
    }
  };

  // Toggle product price formula
  const handleTogglePriceFormula = async (productId: string, fixedPrice: boolean) => {
    try {
      const { error } = await supabase
        .from("products")
        .update({ fixed_price: fixedPrice })
        .eq("id", productId);
      
      if (error) throw error;
      setProducts(prev => prev.map(p => p.id === productId ? { ...p, fixed_price: fixedPrice } : p));
    } catch (err) {
      alert("Error al actualizar fórmula: " + (err as any).message);
    }
  };

  // Update product markup
  const handleUpdateMarkup = async (productId: string, type: 'retail' | 'wholesale', value: number) => {
    try {
      const field = type === 'retail' ? 'markup_percentage' : 'markup_wholesale_percentage';
      const { error } = await supabase
        .from("products")
        .update({ [field]: value })
        .eq("id", productId);

      if (error) throw error;
      setProducts(prev => prev.map(p => p.id === productId ? { ...p, [field]: value } : p));
    } catch (err) {
      alert("Error al actualizar margen: " + (err as any).message);
    }
  };

  // --- COST ALERTS RESOLUTION LOGIC ---
  const handleResolveAlert = async (alertItem: ProductCostAlert, action: 'Actualizada' | 'Ignorada') => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const userId = user?.id;
      if (!userId) throw new Error("No se pudo autenticar el usuario.");

      if (action === 'Actualizada') {
        // Find product SKU
        const product = products.find(p => p.id === alertItem.product_id);
        const sku = product?.sku;
        if (!sku) throw new Error("El producto no posee SKU asignado para actualizar la lista de precios.");

        // Find primary relation supplier
        const rel = relations.find(r => r.product_id === alertItem.product_id && r.is_primary) || relations.find(r => r.product_id === alertItem.product_id);
        let supplierId = rel?.supplier_id;
        
        if (!supplierId) {
          // Fallback to purchase supplier
          supplierId = alertItem.purchase?.supplier?.id;
        }

        if (!supplierId) {
          throw new Error("No se pudo identificar el proveedor asociado.");
        }

        // Fetch active price list
        const { data: activeLists } = await supabase
          .from('price_lists')
          .select('id')
          .eq('supplier_id', supplierId)
          .eq('is_active', true)
          .limit(1);

        let activeListId = activeLists && activeLists.length > 0 ? activeLists[0].id : null;

        if (!activeListId) {
          // Create new price list
          const { data: newPl, error: plErr } = await supabase
            .from('price_lists')
            .insert({
              supplier_id: supplierId,
              list_number: 'AJUSTE-COSTO-COMPRA',
              is_active: true
            })
            .select()
            .single();
          if (plErr) throw plErr;
          activeListId = newPl.id;
        }

        // Fetch price list item
        const { data: plItems } = await supabase
          .from('price_list_items')
          .select('*')
          .eq('price_list_id', activeListId)
          .eq('sku', sku)
          .limit(1);

        const plItem = plItems && plItems.length > 0 ? plItems[0] : null;
        const newPurchaseCost = Number(alertItem.purchase_cost);

        if (plItem) {
          const taxes = Number(plItem.taxes) || 21.0;
          const discount = Number(plItem.discount) || 0;
          let newListCost = 0;

          if (plItem.discount_type === 'fixed') {
            newListCost = (newPurchaseCost / (1 + taxes / 100)) + discount;
          } else {
            newListCost = newPurchaseCost / ((1 - discount / 100) * (1 + taxes / 100));
          }

          const { error: updateItemErr } = await supabase
            .from('price_list_items')
            .update({ list_cost: newListCost })
            .eq('id', plItem.id);

          if (updateItemErr) throw updateItemErr;
        } else {
          // Create new price list item, assuming 21% IVA, no discounts
          const newListCost = newPurchaseCost / 1.21;
          const { error: insertItemErr } = await supabase
            .from('price_list_items')
            .insert({
              price_list_id: activeListId,
              sku: sku,
              list_cost: newListCost,
              discount: 0,
              discount_type: 'percentage',
              taxes: 21.0
            });

          if (insertItemErr) throw insertItemErr;
        }
      }

      // Resolve the alert and all other pending alerts for the same product
      const { error: updateAlertErr } = await supabase
        .from('product_cost_alerts')
        .update({
          status: action,
          resolved_at: new Date().toISOString(),
          created_by: userId
        })
        .eq('product_id', alertItem.product_id)
        .eq('status', 'Pendiente');

      if (updateAlertErr) throw updateAlertErr;

      alert(`Alerta marcada como ${action === 'Actualizada' ? 'Actualizada (Catálogo Modificado)' : 'Ignorada'} con éxito.`);
      loadAllData();
    } catch (err: any) {
      alert("Error al resolver la alerta: " + err.message);
    }
  };

  const loadPurchasePayments = async (purchaseId: string) => {
    setLoadingPayments(true);
    setPurchasePaymentsError('');
    try {
      setAssociatedPayments([]);
      const data = await receiptApi.current(`/api/admin/financial-operations?purchase_id=${purchaseId}`);
      setAssociatedPayments(data.payments || []);
    } catch (error) { setPurchasePaymentsError(error instanceof Error?error.message:'No se pudieron cargar las imputaciones.'); }
    finally { setLoadingPayments(false); }
  };

  const openedPurchaseReference=useRef('');
  useEffect(()=>{
    const id=searchParams.get('purchase');
    if(!isPurchaseAdmin||!id||openedPurchaseReference.current===id||!/^[0-9a-f-]{36}$/i.test(id))return;
    openedPurchaseReference.current=id;
    let active=true;
    supabase.from('supplier_purchases').select('*,suppliers(name)').eq('id',id).single().then(({data,error})=>{if(!active)return;if(error){setPurchasePaymentsError(error.message);openedPurchaseReference.current='';return;}void handleViewPurchaseDetails(data as SupplierPurchase);});
    return()=>{active=false;openedPurchaseReference.current='';};
  },[searchParams,isPurchaseAdmin]);
  const handleViewPurchaseDetails = async (purchase: SupplierPurchase) => {
    setSelectedPurchase(purchase);
    setLoadingDetail(true);
    setDetailTab('items');
    try {
      const [{ data: items, error }] = await Promise.all([
        supabase
          .from(purchase.purchase_reception_id ? 'purchase_reception_items' : 'supplier_purchase_items')
          .select(`
            *,
            product:products(name, sku)
          `)
          .eq(purchase.purchase_reception_id ? 'purchase_reception_id' : 'purchase_id', purchase.purchase_reception_id || purchase.id),
        loadPurchasePayments(purchase.id),
      ]);

      if (error) throw error;
      setPurchaseItemsDetail(items || []);
    } catch (err: any) {
      alert("Error al cargar detalles de la compra: " + err.message);
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleOpenEditPurchase = (purchase: any) => {
    if (purchase.purchase_reception_id) {
      setReconciliationTarget({supplierId:purchase.supplier_id,receiptId:purchase.purchase_reception_id});
      return;
    }
    setEditingPurchase(purchase);
    setEditInvoiceNumber(purchase.invoice_number || "");
    setEditPurchaseDate(purchase.purchase_date ? purchase.purchase_date.split('T')[0] : "");
    setEditTotalAmount(Number(purchase.total_amount) || 0);
    setEditDocumentType(purchase.document_type || "Factura");
    setEditStatus(purchase.status || "Pendiente");
    setEditNotes(purchase.notes || "");
    setEditPOId(purchase.purchase_order_id || "");
    setShowEditPurchaseModal(true);
  };

  const handleSaveEditPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPurchase) return;
    if (editingPurchase.purchase_reception_id) {
      setShowEditPurchaseModal(false);
      setReconciliationTarget({supplierId:editingPurchase.supplier_id,receiptId:editingPurchase.purchase_reception_id});
      return;
    }
    setSavingEdit(true);

    try {
      const { error } = await supabase
        .from('supplier_purchases')
        .update({
          invoice_number: editInvoiceNumber,
          ...(!editingPurchase.purchase_reception_id && {
            purchase_date: editPurchaseDate ? new Date(editPurchaseDate).toISOString() : null,
            status: editStatus,
            purchase_order_id: editPOId || null
          }),
          total_amount: editTotalAmount,
          document_type: editDocumentType,
          notes: editNotes || null
        })
        .eq('id', editingPurchase.id);

      if (error) throw error;

      alert("Comprobante actualizado correctamente.");
      setShowEditPurchaseModal(false);
      setEditingPurchase(null);
      loadAllData(true);
    } catch (err: any) {
      console.error("Error editing purchase:", err);
      alert("Error al actualizar comprobante: " + err.message);
    } finally {
      setSavingEdit(false);
    }
  };

  const productById = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  const primaryRelationByProductId = useMemo(() => {
    const map = new Map<string, any>();
    for (const r of relations) {
      if (!r.product_id) continue;
      if (r.is_primary || !map.has(r.product_id)) {
        map.set(r.product_id, r);
      }
    }
    return map;
  }, [relations]);

  const alertProductIds = useMemo(() => {
    const set = new Set<string>();
    for (const a of alerts) {
      if (a.product_id) set.add(a.product_id);
    }
    return set;
  }, [alerts]);

  const { bomsByParentId, bomsByComponentId, bomParentIds, bomComponentIds } = useMemo(() => {
    const byParent = new Map<string, any[]>();
    const byComp = new Map<string, any[]>();
    const parentIds = new Set<string>();
    const compIds = new Set<string>();
    for (const b of allBoms) {
      if (b.parent_product_id) {
        parentIds.add(b.parent_product_id);
        const list = byParent.get(b.parent_product_id);
        if (list) list.push(b);
        else byParent.set(b.parent_product_id, [b]);
      }
      if (b.component_product_id) {
        compIds.add(b.component_product_id);
        const list = byComp.get(b.component_product_id);
        if (list) list.push(b);
        else byComp.set(b.component_product_id, [b]);
      }
    }
    return { bomsByParentId: byParent, bomsByComponentId: byComp, bomParentIds: parentIds, bomComponentIds: compIds };
  }, [allBoms]);

  const filteredProducts = useMemo(() => {
    const q = searchRelationTerm.trim().toLowerCase();
    if (!q) return products;
    return products.filter(p => `${p.name} ${p.sku || ''}`.toLowerCase().includes(q));
  }, [products, searchRelationTerm]);

  const filteredPurchaseOrders = useMemo(() => {
    const supplierSet = filterPoSupplierIds.length > 0 ? new Set(filterPoSupplierIds) : null;
    return purchaseOrders.filter(po => {
      const matchStatus =
        filterPoStatus === "all" ? true :
        filterPoStatus === "activas" ? (po.status === "Pendiente" || po.status === "Parcial") :
        po.status === filterPoStatus;
      const matchSupplier = !supplierSet || supplierSet.has(po.supplier_id);
      return matchStatus && matchSupplier;
    });
  }, [purchaseOrders, filterPoStatus, filterPoSupplierIds]);

  const openClaimsCount = useMemo(
    () => claims.filter(c => c.status === 'Abierto' || c.status === 'Pendiente').length,
    [claims]
  );

  const selectedReceiptPOIdSet = useMemo(() => new Set(selectedReceiptPOIds), [selectedReceiptPOIds]);
  const selectedReceiptSupplierId = useMemo(() => {
    if (selectedReceiptPOIds.length === 0) return null;
    return purchaseOrders.find(order => order.id === selectedReceiptPOIds[0])?.supplier_id ?? null;
  }, [purchaseOrders, selectedReceiptPOIds]);

  if (loading) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-4">
        <Loader2 className="w-10 h-10 text-brand-600 animate-spin" />
        <p className="text-slate-500 font-medium">Cargando módulo de compras...</p>
      </div>
    );
  }

  if (purchaseAccessLoaded && !isPurchaseOrderViewer) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 text-center">
        <AlertTriangle className="w-10 h-10 text-amber-500" />
        <h2 className="text-lg font-black text-slate-900">Sin acceso al módulo de Compras</h2>
        <p className="max-w-md text-sm text-slate-500">Tu usuario no tiene permisos para acceder a este módulo. Si necesitás habilitarlo, solicitá el permiso a un administrador.</p>
      </div>
    );
  }

  // Make vs Buy calculations for the currently selected product
  const getSimulatedBomCost = (productId: string) => {
    const product = productById.get(productId);
    if (!product) return 0;
    const comps = bomsByParentId.get(productId) || [];
    if (comps.length === 0) return 0;
    const compCostVal = comps.reduce((sum, item) => {
      const compProduct = productById.get(item.component_product_id);
      const cost = compProduct?.cost_price || 0;
      const qty = Number(item.quantity) || 0;
      const waste = Number(item.waste_percentage) || 0;
      return sum + (cost * qty * (1 + waste / 100));
    }, 0);
    return compCostVal + (product.labor_cost || 0) + (product.overhead_cost || 0);
  };

  const currentBomProduct = selectedBomProductId ? productById.get(selectedBomProductId) : undefined;
  const isBomProductComprado = currentBomProduct?.production_type === 'comprado';
  const bomComponentsCost = bomComponents.reduce((sum, item) => 
    sum + ((item.component?.cost_price || 0) * item.quantity * (1 + (item.waste_percentage || 0) / 100))
  , 0);
  const bomLabor = parseFloat(bomLaborCost) || 0;
  const bomOverhead = parseFloat(bomOverheadCost) || 0;
  const bomSimulatedCost = bomComponentsCost + bomLabor + bomOverhead;
  const productionTabs = ['boms', 'production', 'make_vs_buy', 'bom_explorer'];
  const moduleHeading = productionTabs.includes(activeSubTab)
    ? {
        title: 'Fábrica y Producción',
        description: 'Recetas, insumos, órdenes de producción y análisis de fabricación.'
      }
    : activeSubTab === 'hold_orders'
      ? {
          title: 'Logística y Distribución',
          description: 'Seguimiento de pedidos en espera.'
        }
      : activeSubTab === 'claims_exchanges' ? {
          title: 'Postventa', description: 'Gestión operativa de reclamos y cambios.'
        }
      : {
          title: 'Compras y Proveedores',
          description: 'Órdenes, abastecimiento, proveedores y control de costos.'
        };

  const suggestNextPoCode = () => {
    let maxNum = 3999;
    for (const po of purchaseOrders) {
      const m = String(po.oc_code || '').trim().match(/^OP(\d+)$/i);
      if (!m) continue;
      const num = parseInt(m[1], 10);
      if (num > maxNum) maxNum = num;
    }
    return `OP${String(maxNum + 1).padStart(6, '0')}`;
  };

  return (
    <div className="space-y-4">
      {/* Cabecera */}
      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4">
        <div>
          <h1 className="text-lg font-black text-slate-900 tracking-tight">{moduleHeading.title}</h1>
          <p className="text-[11px] text-slate-400 font-semibold">{moduleHeading.description}</p>
        </div>

        <div className="flex bg-slate-200/50 p-0.5 rounded-xl flex-wrap gap-0.5">
          <button hidden={productionTabs.includes(activeSubTab) || activeSubTab === 'hold_orders' || activeSubTab === 'claims_exchanges'}
            onClick={() => navigateSubTab('suppliers')}
            className={`${isPurchaseOperator ? '' : 'hidden'} px-3 py-1.5 rounded-lg font-bold text-xs transition-all ${activeSubTab === 'suppliers' ? 'bg-white text-brand-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
          >
            Proveedores
          </button>
          <button hidden={productionTabs.includes(activeSubTab) || activeSubTab === 'hold_orders' || activeSubTab === 'claims_exchanges'}
            onClick={() => navigateSubTab('pricelists')}
            className={`${isPurchaseOperator ? '' : 'hidden'} px-3 py-1.5 rounded-lg font-bold text-xs transition-all ${activeSubTab === 'pricelists' ? 'bg-white text-brand-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
          >
            Listas de Proveedores
          </button>
          <button hidden={productionTabs.includes(activeSubTab) || activeSubTab === 'hold_orders' || activeSubTab === 'claims_exchanges'}
            onClick={() => navigateSubTab('relations')}
            className={`${isPurchaseAdmin ? '' : 'hidden'} px-3 py-1.5 rounded-lg font-bold text-xs transition-all ${activeSubTab === 'relations' ? 'bg-white text-brand-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
          >
            Precios y Fórmulas
          </button>
          <button hidden={productionTabs.includes(activeSubTab) || activeSubTab === 'hold_orders' || activeSubTab === 'claims_exchanges'}
            onClick={() => navigateSubTab('purchases_history')}
            className={`${isPurchaseAdmin ? '' : 'hidden'} px-3 py-1.5 rounded-lg font-bold text-xs transition-all ${activeSubTab === 'purchases_history' ? 'bg-white text-brand-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
          >
            Historial de Compras
          </button>
          <button hidden={productionTabs.includes(activeSubTab) || activeSubTab === 'hold_orders' || activeSubTab === 'claims_exchanges'}
            onClick={() => navigateSubTab('purchase_orders')}
            className={`px-3 py-1.5 rounded-lg font-bold text-xs transition-all ${activeSubTab === 'purchase_orders' ? 'bg-white text-brand-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
          >
            Órdenes de Compra (OC)
          </button>
          <button hidden={productionTabs.includes(activeSubTab) || activeSubTab === 'hold_orders' || activeSubTab === 'claims_exchanges'}
            onClick={() => navigateSubTab('receptions')}
            className={`${isPurchaseOperator ? '' : 'hidden'} px-3 py-1.5 rounded-lg font-bold text-xs transition-all ${activeSubTab === 'receptions' ? 'bg-white text-brand-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
          >
            Recepción Remitos
          </button>
          <button hidden={productionTabs.includes(activeSubTab) || activeSubTab === 'hold_orders' || activeSubTab === 'claims_exchanges'}
            onClick={() => navigateSubTab('insumos')}
            className={`${isPurchaseOperator ? '' : 'hidden'} px-3 py-1.5 rounded-lg font-bold text-xs transition-all ${activeSubTab === 'insumos' ? 'bg-white text-brand-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
          >
            Insumos / Stock
          </button>
          <button hidden={productionTabs.includes(activeSubTab) || activeSubTab === 'hold_orders' || activeSubTab === 'claims_exchanges'}
            onClick={() => {
              navigateSubTab('purchase_calculator');
              setCalcResults([]);
              setCalcSupplierId("");
            }}
            className={`${isPurchaseOperator ? '' : 'hidden'} px-3 py-1.5 rounded-lg font-bold text-xs transition-all ${activeSubTab === 'purchase_calculator' ? 'bg-white text-brand-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
          >
            Asistente de Compra
          </button>
          <button hidden={productionTabs.includes(activeSubTab) || activeSubTab === 'hold_orders' || activeSubTab === 'claims_exchanges'}
            onClick={() => navigateSubTab('alerts')}
            className={`${isPurchaseOperator ? '' : 'hidden'} px-3 py-1.5 rounded-lg font-bold text-xs transition-all flex items-center gap-1.5 ${
              activeSubTab === 'alerts' ? 'bg-white text-brand-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            Alertas de Costos
            {uniqueAlerts.length > 0 && (
              <span className="bg-red-500 text-white text-[9px] px-1.5 py-0.5 rounded-full font-black animate-pulse">
                {uniqueAlerts.length}
              </span>
            )}
          </button>
          <button hidden={activeSubTab !== 'hold_orders' || !isPurchaseAdmin}
            onClick={() => navigateSubTab('hold_orders')}
            className={`px-3 py-1.5 rounded-lg font-bold text-xs transition-all flex items-center gap-1.5 ${
              activeSubTab === 'hold_orders' ? 'bg-white text-brand-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            Pedidos en Espera
            {holdOrders.length > 0 && (
              <span className="bg-amber-500 text-white text-[9px] px-1.5 py-0.5 rounded-full font-black animate-pulse">
                {holdOrders.length}
              </span>
            )}
          </button>
          <button hidden={activeSubTab !== 'claims_exchanges' || !isPurchaseAdmin}
            onClick={() => navigateSubTab('claims_exchanges')}
            className={`px-3 py-1.5 rounded-lg font-bold text-xs transition-all flex items-center gap-1.5 ${
              activeSubTab === 'claims_exchanges' ? 'bg-white text-brand-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            Reclamos y Cambios
            {openClaimsCount > 0 && (
              <span className="bg-red-500 text-white text-[9px] px-1.5 py-0.5 rounded-full font-black animate-pulse">
                {openClaimsCount}
              </span>
            )}
          </button>
          <button hidden={!productionTabs.includes(activeSubTab) || !isPurchaseAdmin}
            onClick={() => {
              navigateSubTab('boms');
              if (products.length > 0 && !selectedBomProductId) {
                const firstMfg = products.find(p => p.production_type === 'fabricado' || p.production_type === 'ensamblado');
                if (firstMfg) {
                  setSelectedBomProductId(firstMfg.id);
                  fetchBom(firstMfg.id);
                }
              }
            }}
            className={`px-3 py-1.5 rounded-lg font-bold text-xs transition-all ${activeSubTab === 'boms' ? 'bg-white text-brand-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
          >
            Recetas de Producción
          </button>
          <button hidden={!productionTabs.includes(activeSubTab) || !isPurchaseAdmin}
            onClick={() => {
              navigateSubTab('production');
              setProdProductId("");
              setProdComponents([]);
            }}
            className={`px-3 py-1.5 rounded-lg font-bold text-xs transition-all ${activeSubTab === 'production' ? 'bg-white text-brand-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
          >
            Ordenes de Producción
          </button>
          <button hidden={!productionTabs.includes(activeSubTab) || !isPurchaseAdmin}
            onClick={() => navigateSubTab('insumos')}
            className={`px-3 py-1.5 rounded-lg font-bold text-xs transition-all ${activeSubTab === 'insumos' ? 'bg-white text-brand-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
          >
            Insumos / Stock
          </button>
          <button hidden={!productionTabs.includes(activeSubTab) || !isPurchaseAdmin}
            onClick={() => {
              navigateSubTab('make_vs_buy');
              setMakeVsBuySubTab('make_vs_buy_kpis');
              setCompareProductId("");
              setSupplierComparisonItems([]);
            }}
            className={`px-3 py-1.5 rounded-lg font-bold text-xs transition-all ${activeSubTab === 'make_vs_buy' ? 'bg-white text-brand-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
          >
            Fabricar o Comprar
          </button>

        </div>
      </div>

      {/* SUBTAB: PURCHASE ORDERS */}
      {activeSubTab === 'purchase_orders' && (
        <div className="space-y-4">
          <div className="flex justify-between items-center bg-white p-4 rounded-xl border border-slate-200/60 shadow-sm">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-black text-slate-900 text-sm">Órdenes de Compra (OC)</h3>
                {!isPurchaseOperator && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-slate-100 text-slate-600 border border-slate-200">
                    Solo lectura
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400">
                {isPurchaseOperator
                  ? 'Gestioná los pedidos emitidos a tus proveedores y realizá el seguimiento de su entrega.'
                  : 'Consultá las órdenes de compra emitidas, sus artículos solicitados y los montos para planificación.'}
              </p>
            </div>
            {isPurchaseOperator && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                onClick={() => void handleOpenSheetContrast()}
                disabled={sheetSyncLoading || sheetSyncExecuting}
                className="rounded-xl gap-1.5 py-2 px-3 text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white"
                title="Contrastar y sincronizar Órdenes de Compra y Documentos de Recepción con la planilla Google Sheets"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${sheetSyncLoading || sheetSyncExecuting ? 'animate-spin' : ''}`} />
                Sincronizar Planilla OC / DR
              </Button>
              <Button
                onClick={handleSyncCostsFromSheet}
                disabled={syncingCosts}
                className="rounded-xl gap-1.5 py-2 px-3 text-xs font-black bg-amber-500 hover:bg-amber-600 text-white"
                title="Sincronizar costos sin IVA desde la planilla BDCosto"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingCosts ? 'animate-spin' : ''}`} />
                {syncingCosts ? "Sincronizando Costos..." : "Sincronizar Costos (BDCosto)"}
              </Button>
              <Button onClick={() => {
                setPoSupplierId("");
                setPoExchangeRate('');
                setPoPlasticPrices(null);
                setPoCode(suggestNextPoCode());
                setPoPaymentCondition("Efectivo");
                setPoPaymentTermDays("0");
                setPoEstimatedDeliveryDate("");
                setPoNotes("");
                setPoItems([]);
                setShowNewPOModal(true);
              }} className="rounded-xl gap-1.5 py-2 px-3 text-xs font-black">
                <Plus className="w-3.5 h-3.5" /> Nueva OC
              </Button>
            </div>
            )}
          </div>

          {/* Filtros de Búsqueda y Control */}
          <div className="bg-white p-4 rounded-xl border border-slate-200/60 shadow-sm flex flex-wrap gap-4 items-center">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Estado:</span>
              <select
                value={filterPoStatus}
                onChange={e => setFilterPoStatus(e.target.value)}
                className="px-3 py-1.5 rounded-lg border bg-slate-50 font-bold text-xs"
              >
                <option value="activas">Activas (Pendiente/Parcial)</option>
                <option value="Pendiente">Solo Pendientes</option>
                <option value="Parcial">Solo Parciales</option>
                <option value="Cumplido">Cumplido</option>
                <option value="Cancelado">Cancelado</option>
                <option value="all">Todos</option>
              </select>
            </div>
            <div className="flex items-center gap-2 relative">
              <span className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Proveedor:</span>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowSupplierDropdown(prev => !prev)}
                  className="px-3 py-1.5 rounded-lg border bg-slate-50 font-bold text-xs flex items-center justify-between gap-2 min-w-[160px] text-left hover:bg-slate-100 transition-colors"
                >
                  <span className="truncate max-w-[140px]">
                    {filterPoSupplierIds.length === 0 
                      ? "Todos los proveedores" 
                      : filterPoSupplierIds.length === 1 
                      ? suppliers.find(s => s.id === filterPoSupplierIds[0])?.name || "1 seleccionado"
                      : `${filterPoSupplierIds.length} seleccionados`}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>

                {showSupplierDropdown && (
                  <>
                    <div 
                      className="fixed inset-0 z-20" 
                      onClick={() => {
                        setShowSupplierDropdown(false);
                        setSupplierSearchQuery("");
                      }}
                    />
                    
                    <div className="absolute left-0 mt-1.5 w-64 bg-white border border-slate-200/80 rounded-2xl shadow-xl p-3 space-y-2 z-30 animate-in fade-in slide-in-from-top-2 duration-150">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          placeholder="Buscar proveedor..."
                          value={supplierSearchQuery}
                          onChange={e => setSupplierSearchQuery(e.target.value)}
                          className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold bg-slate-50 focus:outline-none focus:border-brand-500 text-slate-800"
                          onClick={e => e.stopPropagation()}
                          autoFocus
                        />
                      </div>

                      <div className="flex justify-between items-center text-[9px] font-black uppercase text-brand-600 px-1">
                        <button 
                          type="button" 
                          onClick={() => setFilterPoSupplierIds([])} 
                          className="hover:underline"
                        >
                          Limpiar Todos
                        </button>
                        <button 
                          type="button" 
                          onClick={() => setFilterPoSupplierIds(suppliers.map(s => s.id))} 
                          className="hover:underline"
                        >
                          Seleccionar Todos
                        </button>
                      </div>

                      <div className="space-y-0.5 max-h-48 overflow-y-auto pr-1">
                        {suppliers
                          .filter(s => s.name.toLowerCase().includes(supplierSearchQuery.toLowerCase()))
                          .map(s => {
                            const isSelected = filterPoSupplierIds.includes(s.id);
                            return (
                              <label
                                key={s.id}
                                className="flex items-center gap-2 p-1.5 rounded-lg hover:bg-slate-50 cursor-pointer select-none text-xs font-bold text-slate-700 hover:text-brand-600 transition-colors"
                              >
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => {
                                    setFilterPoSupplierIds(prev => 
                                      prev.includes(s.id) 
                                        ? prev.filter(id => id !== s.id) 
                                        : [...prev, s.id]
                                    );
                                  }}
                                  className="rounded border-slate-300 text-brand-600 focus:ring-brand-500 w-3.5 h-3.5"
                                />
                                <span className="truncate">{s.name}</span>
                              </label>
                            );
                          })}
                        {suppliers.filter(s => s.name.toLowerCase().includes(supplierSearchQuery.toLowerCase())).length === 0 && (
                          <div className="text-center text-slate-400 text-xs py-4 font-bold">
                            No se encontraron proveedores.
                          </div>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
            <div className="text-xs text-slate-400 ml-auto font-bold">
              Mostrando {filteredPurchaseOrders.length} de {purchaseOrders.length} OCs
            </div>
          </div>

          {isPurchaseOperator && selectedReceiptPOIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-brand-200 bg-brand-50 p-3">
              <span className="text-xs font-bold">{selectedReceiptPOIds.length} OC seleccionadas · {purchaseOrders.find(po => po.id === selectedReceiptPOIds[0])?.supplier?.name}</span>
              <Button type="button" disabled={selectedReceiptPOIds.length < 2 || receptionOrdersLoading} onClick={() => void handleOpenReceptionForOrders(selectedReceiptPOIds.map(id => purchaseOrders.find(po => po.id === id)).filter(Boolean))}><Truck className="mr-2 h-4 w-4" />{receptionOrdersLoading ? 'Cargando...' : 'Recibir en conjunto'}</Button>
              <button type="button" onClick={() => setSelectedReceiptPOIds([])} className="text-xs text-slate-500">Limpiar selección</button>
            </div>
          )}

          <div className="bg-white border rounded-3xl overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b text-slate-400 font-bold uppercase tracking-wider">
                    {isPurchaseOperator && <th className="p-4"><span className="sr-only">Seleccionar OC para recibir en conjunto</span></th>}
                    <th className="p-4">Código OC</th>
                    <th className="p-4">Fecha</th>
                    <th className="p-4">Proveedor</th>
                    <th className="p-4">Condición Pago</th>
                    <th className="p-4">Total</th>
                    <th className="p-4">Estado</th>
                    <th className="p-4 text-center">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-bold text-slate-700">
                  {filteredPurchaseOrders.length === 0 ? (
                    <tr>
                      <td colSpan={isPurchaseOperator ? 8 : 7} className="p-8 text-center text-slate-400">No hay Órdenes de Compra que coincidan con los filtros.</td>
                    </tr>
                  ) : (
                    filteredPurchaseOrders.map(po => (
                      <React.Fragment key={po.id}>
                        <tr
                          onClick={() => togglePoExpand(po.id)}
                          className="hover:bg-slate-50/50 transition-colors cursor-pointer select-none"
                        >
                          {isPurchaseOperator && (
                            <td className="p-4" onClick={e => e.stopPropagation()}>
                              {po.status !== 'Cumplido' && po.status !== 'Cancelado' && <input type="checkbox" aria-label={'Seleccionar ' + po.oc_code} checked={selectedReceiptPOIdSet.has(po.id)} disabled={receptionOrdersLoading || (!selectedReceiptPOIdSet.has(po.id) && selectedReceiptSupplierId !== null && selectedReceiptSupplierId !== po.supplier_id)} onChange={() => toggleReceiptPO(po)} className="h-4 w-4 rounded border-slate-300" />}
                            </td>
                          )}
                          <td className="p-4 text-brand-600 font-black flex items-center gap-1.5">
                            <span className="text-[9px] text-slate-400 font-normal">
                              {expandedPoIds[po.id] ? '▼' : '▶'}
                            </span>
                            <span>{po.oc_code}</span>
                          </td>
                          <td className="p-4 font-normal">{formatDateDDMMYYYY(po.order_date)}</td>
                          <td className="p-4 text-slate-900">{po.supplier?.name}</td>
                          <td className="p-4 font-normal">{po.payment_condition} {po.payment_term_days > 0 ? `(${po.payment_term_days} días)` : ''}</td>
                          <td className="p-4 text-slate-900">{formatPoAmount(po.total_amount,po.currency)}</td>
                          <td className="p-4">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                              po.status === 'Cumplido' ? 'bg-green-50 text-green-700 border border-green-200' :
                              po.status === 'Parcial' ? 'bg-amber-50 text-amber-700 border border-amber-200' :
                              po.status === 'Cancelado' ? 'bg-rose-50 text-rose-700 border border-rose-200' :
                              'bg-slate-50 text-slate-700 border border-slate-200'
                            }`}>
                              {po.status}
                            </span>
                          </td>
                          <td className="p-4 text-center" onClick={e => e.stopPropagation()}>
                            <div className="flex items-center justify-center gap-1.5">
                              {isPurchaseOperator && po.status !== 'Cumplido' && po.status !== 'Cancelado' && (
                                <>
                                  <button
                                    onClick={() => handleFulfillPOWithoutStock(po.id, po.oc_code)}
                                    className="p-1.5 text-blue-600 hover:text-blue-800 hover:bg-blue-50 rounded-lg transition-all flex items-center gap-1 border border-blue-200 shadow-sm"
                                    title="Marcar como Cumplida / Ya recibida por fuera (Sin tocar stock)"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    <span className="text-[10px] font-black uppercase">Recibir sin stock</span>
                                  </button>
                                  <button
                                    onClick={() => handleOpenReceptionForPO(po)}
                                    className="p-1.5 text-emerald-600 hover:text-emerald-800 hover:bg-emerald-50 rounded-lg transition-all flex items-center gap-1 border border-emerald-200 shadow-sm"
                                    title="Recibir Mercadería con Remito"
                                  >
                                    <Truck className="w-3.5 h-3.5" />
                                    <span className="text-[10px] font-black uppercase">Recibir</span>
                                  </button>
                                </>
                              )}
                              {isPurchaseOperator && po.status !== 'Cancelado' && (
                                <button
                                  onClick={() => handleOpenEditPO(po)}
                                  className="p-1.5 text-amber-700 hover:text-amber-900 bg-amber-50/80 hover:bg-amber-100 rounded-lg transition-all flex items-center gap-1 border border-amber-300 shadow-sm"
                                  title="Modificar / Editar Orden de Compra (Cantidades, Precios o Artículos)"
                                >
                                  <Edit className="w-3.5 h-3.5" />
                                  <span className="text-[10px] font-black uppercase">Editar</span>
                                </button>
                              )}
                              {isPurchaseOperator && po.status === 'Cumplido' && (poReceptionsMap.get(po.id)?.length ? (
                                <button
                                  onClick={() => {
                                    const linked = poReceptionsMap.get(po.id) || [];
                                    if (linked.length === 1) {
                                      handleOpenEditReception(linked[0]);
                                    } else {
                                      setActiveSubTab('receptions');
                                    }
                                  }}
                                  className="p-1.5 text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition-all flex items-center gap-1 border border-indigo-200 shadow-sm cursor-pointer"
                                  title="Corregir la recepción / remito asociado a esta OC"
                                >
                                  <FileText className="w-3.5 h-3.5" />
                                  <span className="text-[10px] font-black uppercase">Editar Recepción</span>
                                </button>
                              ) : (
                                <button
                                  onClick={() => handleRevertPOStatus(po.id, po.oc_code)}
                                  className="p-1.5 text-amber-700 hover:text-amber-900 bg-amber-50 hover:bg-amber-100 rounded-lg transition-all flex items-center gap-1 border border-amber-200 shadow-sm cursor-pointer"
                                  title="Revertir a Pendiente / Reabrir OC (solo OCs sin recepciones)"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                  <span className="text-[10px] font-black uppercase">Revertir</span>
                                </button>
                              ))}
                              <button
                                onClick={() => {
                                  setSelectedPO(po);
                                  fetchPoDetails(po.id);
                                }}
                                className={isPurchaseOperator
                                  ? "p-1.5 text-slate-400 hover:text-brand-600 hover:bg-slate-100 rounded-lg transition-all"
                                  : "p-1.5 px-2.5 text-brand-700 hover:text-brand-900 bg-brand-50 hover:bg-brand-100 rounded-lg transition-all flex items-center gap-1 border border-brand-200 shadow-sm"}
                                title="Ver Detalle Completo"
                              >
                                <Eye className="w-4 h-4" />
                                {!isPurchaseOperator && <span className="text-[10px] font-black uppercase">Ver detalle</span>}
                              </button>
                              {isPurchaseOperator && po.status !== 'Cumplido' && po.status !== 'Cancelado' && (
                                <button
                                  onClick={() => handleCancelWholePO(po.id)}
                                  className="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-all"
                                  title="Cancelar Orden Completa"
                                >
                                  <XCircle className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                        {expandedPoIds[po.id] && (
                          <tr>
                            <td colSpan={isPurchaseOperator ? 8 : 7} className="bg-slate-50/50 p-4 border-t border-b border-slate-100">
                              {loadingPoItemsMap[po.id] ? (
                                <div className="flex items-center justify-center p-4">
                                  <Loader2 className="w-5 h-5 animate-spin text-slate-400" />
                                  <span className="text-xs text-slate-400 ml-2">Cargando productos...</span>
                                </div>
                              ) : !poItemsMap[po.id] || poItemsMap[po.id].length === 0 ? (
                                <div className="text-center text-xs text-slate-400 p-2 font-medium">
                                  No hay productos cargados en esta orden de compra.
                                </div>
                              ) : (
                                <div className="overflow-x-auto rounded-2xl border border-slate-200/60 bg-white shadow-sm max-w-4xl mx-auto my-1">
                                  <div className="flex justify-between items-center px-4 py-2.5 bg-slate-50 border-b border-slate-100">
                                    <span className="text-xs font-bold text-slate-500">
                                      Artículos de la Orden <span className="text-slate-900 font-black">{po.oc_code}</span>
                                    </span>
                                    {isPurchaseOperator && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleOpenEditPO(po);
                                      }}
                                      className="inline-flex items-center gap-1.5 px-3 py-1 bg-white border border-amber-300 text-amber-800 hover:bg-amber-50 text-xs font-black rounded-lg shadow-sm transition-all"
                                    >
                                      <Edit className="w-3.5 h-3.5" />
                                      <span>Modificar Orden</span>
                                    </button>
                                    )}
                                  </div>
                                  <table className="w-full text-left text-xs border-collapse">
                                    <thead>
                                      <tr className="bg-slate-100/80 border-b text-slate-400 font-bold uppercase tracking-wider">
                                        <th className="p-2.5 pl-4">Artículo / Detalle</th>
                                        <th className="p-2.5 text-right">Solicitado</th>
                                        <th className="p-2.5 text-right">Recibido</th>
                                        <th className="p-2.5 text-right">Pendiente</th>
                                        <th className="p-2.5 text-right">Costo Unit.</th>
                                        <th className="p-2.5 text-right">Subtotal</th>
                                        <th className="p-2.5 text-center">Estado</th>
                                        {isPurchaseOperator && <th className="p-2.5 text-center pr-4">Acción</th>}
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 text-slate-700 font-medium">
                                      {poItemsMap[po.id].map(item => {
                                        const pendingQty = item.shortfall_closed ? 0 : Math.max(0, item.quantity_ordered - item.quantity_received);
                                        return (
                                          <tr key={item.id} className="hover:bg-slate-50/30 transition-colors">
                                            <td className="p-2.5 pl-4 text-slate-900 font-bold">
                                              <div>{item.raw_product_name} {item.product?.sku && item.product.sku !== item.raw_product_name && !item.product.sku.endsWith('_OLD') && !item.product.sku.startsWith('AUTO-') ? `(${item.product.sku})` : ''}</div>
                                              {item.notes && <div className="text-[10px] text-slate-400 font-normal italic mt-0.5">Nota: {item.notes}</div>}
                                            </td>
                                            <td className="p-2.5 text-right font-normal">{item.quantity_ordered}</td>
                                            <td className="p-2.5 text-right text-green-600 font-normal">{item.quantity_received}</td>
                                            <td className={`p-2.5 text-right font-bold ${pendingQty > 0 ? 'text-amber-600' : 'text-slate-400'}`}>
                                              {pendingQty}
                                            </td>
                                            <td className="p-2.5 text-right font-normal">{formatPrice(item.unit_cost)}</td>
                                            <td className="p-2.5 text-right text-slate-900">{formatPrice(item.subtotal)}</td>
                                            <td className="p-2.5 text-center">
                                              <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-black ${
                                                item.status === 'Cumplido' ? 'bg-green-50 text-green-700 border border-green-200' :
                                                item.status === 'Parcial' ? 'bg-amber-50 text-amber-700 border border-amber-200' :
                                                item.status === 'Cancelado' ? 'bg-rose-50 text-rose-700 border border-rose-200' :
                                                'bg-slate-50 text-slate-700 border border-slate-200'
                                              }`}>
                                                {item.shortfall_closed ? 'Faltante cerrado' : item.status}
                                              </span>
                                            </td>
                                            {isPurchaseOperator && (
                                            <td className="p-2.5 text-center pr-4">
                                              <div className="flex items-center justify-center gap-1">
                                                {pendingQty > 0 && Number(item.quantity_received) > 0 && (
                                                  <button
                                                    type="button"
                                                    onClick={(e) => {
                                                      e.stopPropagation();
                                                      handleQuickAlignLine(po, item);
                                                    }}
                                                    className="px-2 py-0.5 text-[9px] font-black uppercase text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded transition-all whitespace-nowrap"
                                                    title={`Ajustar pedido a ${item.quantity_received} (cerrar faltante de ${pendingQty})`}
                                                  >
                                                    Alinear a {item.quantity_received}
                                                  </button>
                                                )}
                                                <button
                                                  type="button"
                                                  onClick={(e) => {
                                                    e.stopPropagation();
                                                    handleOpenEditPO(po);
                                                  }}
                                                  className="p-1 text-amber-600 hover:text-amber-800 hover:bg-amber-50 rounded-lg transition-all"
                                                  title="Modificar Orden / Ajustar Cantidades"
                                                >
                                                  <Edit className="w-3.5 h-3.5" />
                                                </button>
                                                {item.status !== 'Cumplido' && item.status !== 'Cancelado' && (
                                                  <button
                                                    type="button"
                                                    onClick={(e) => {
                                                      e.stopPropagation();
                                                      handleCancelPOLine(item.id, po.id, item.quantity_received);
                                                    }}
                                                    className="p-1 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-all"
                                                    title="Cancelar Línea"
                                                  >
                                                    <X className="w-3.5 h-3.5" />
                                                  </button>
                                                )}
                                                {item.status === 'Cancelado' && po.status !== 'Cancelado' && (
                                                  <button
                                                    type="button"
                                                    onClick={(e) => {
                                                      e.stopPropagation();
                                                      handleReactivatePOLine(item, po.id);
                                                    }}
                                                    className="px-2 py-0.5 text-[9px] font-black uppercase text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded transition-all whitespace-nowrap flex items-center gap-1"
                                                    title="Reactivar línea cancelada"
                                                  >
                                                    <RotateCcw className="w-3 h-3" /> Reactivar
                                                  </button>
                                                )}
                                              </div>
                                            </td>
                                            )}
                                          </tr>
                                        );
                                      })}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Modal PO Detail */}
          {selectedPO && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/40 backdrop-blur-sm overflow-y-auto">
              <div className="bg-white rounded-3xl w-full max-w-3xl shadow-2xl p-4 sm:p-6 space-y-5 sm:space-y-6 my-4 sm:my-8 animate-in fade-in duration-200">
                <div className="flex justify-between items-center gap-3 border-b pb-4">
                  <div>
                    <h3 className="text-lg font-black text-slate-900">Orden de Compra: {selectedPO.oc_code}</h3>
                    <p className="text-xs text-slate-400">Proveedor: {selectedPO.supplier?.name} | Moneda: {selectedPO.currency||'ARS'} | Fecha: {formatDateDDMMYYYY(selectedPO.order_date)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {!loadingPoDetail && (
                      <Button
                        type="button"
                        onClick={() => setShowSupplierPOImage(true)}
                        className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-black text-blue-700 hover:bg-blue-100"
                      >
                        <FileText className="h-4 w-4" /> Versión para proveedor
                      </Button>
                    )}
                    <button onClick={() => { setShowSupplierPOImage(false); setSelectedPO(null); }} className="p-2 hover:bg-slate-100 rounded-full text-slate-400 hover:text-slate-600 transition-colors">
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                </div>

                {loadingPoDetail ? (
                  <div className="p-12 text-center"><Loader2 className="w-8 h-8 animate-spin mx-auto text-slate-400" /></div>
                ) : (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-4 text-xs font-bold bg-slate-50 p-4 rounded-2xl border border-slate-100 text-slate-700">
                      <p>Condición de Pago: <span className="text-slate-900">{selectedPO.payment_condition}</span></p>
                      <p>Plazo de Pago: <span className="text-slate-900">{selectedPO.payment_term_days} días</span></p>
                      <p>Fecha Entrega Estimada: <span className="text-slate-900">{selectedPO.estimated_delivery_date ? formatDateDDMMYYYY(selectedPO.estimated_delivery_date) : 'No definida'}</span></p>
                      <p>Estado de OC: <span className="text-slate-900">{selectedPO.status}</span></p>
                      {selectedPO.notes && <p className="col-span-2 font-normal">Notas: {selectedPO.notes}</p>}
                    </div>

                    <div className="border border-slate-200 rounded-2xl overflow-x-auto shadow-sm">
                      <table className="w-full text-left text-xs min-w-[540px]">
                        <thead>
                          <tr className="bg-slate-50 border-b text-slate-400 font-bold uppercase tracking-wider">
                            <th className="p-3 whitespace-nowrap">Artículo / Detalle</th>
                            <th className="p-3 text-right whitespace-nowrap">Pedido</th>
                            <th className="p-3 text-right whitespace-nowrap">Recibido</th>
                            <th className="p-3 text-right whitespace-nowrap">Costo Unit.</th>
                            <th className="p-3 text-right whitespace-nowrap">Subtotal</th>
                            <th className="p-3 text-center whitespace-nowrap">Estado</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-bold text-slate-700">
                          {poItemsDetail.map(item => {
                            const isCancelled = item.status === 'Cancelado';
                            return (
                            <tr key={item.id} className={`hover:bg-slate-50/50 transition-colors ${isCancelled ? 'bg-rose-50/20 text-slate-400' : ''}`}>
                              <td className={`p-3 ${isCancelled ? 'text-slate-400 line-through' : 'text-slate-900'}`}>
                                <div>{item.raw_product_name} {item.product?.sku && item.product.sku !== item.raw_product_name && !item.product.sku.endsWith('_OLD') && !item.product.sku.startsWith('AUTO-') ? `(${item.product.sku})` : ''}</div>
                                {item.notes && <div className="text-[10px] text-slate-400 font-normal italic mt-0.5 no-underline">Nota: {item.notes}</div>}
                              </td>
                              <td className={`p-3 text-right whitespace-nowrap font-mono ${isCancelled ? 'line-through' : ''}`}>{item.quantity_ordered}</td>
                              <td className={`p-3 text-right whitespace-nowrap font-mono ${isCancelled ? 'text-slate-400 line-through' : 'text-brand-600'}`}>{item.quantity_received}</td>
                              <td className={`p-3 text-right whitespace-nowrap font-mono ${isCancelled ? 'line-through' : ''}`}>{formatPrice(item.unit_cost)}</td>
                              <td className={`p-3 text-right whitespace-nowrap font-mono ${isCancelled ? 'line-through' : ''}`}>{formatPrice(item.subtotal)}</td>
                              <td className="p-3 text-center whitespace-nowrap">
                                <div className="flex items-center justify-center gap-1.5">
                                  <span className={`px-2 py-0.5 rounded-full text-[9px] font-black ${
                                    item.status === 'Cumplido' ? 'bg-green-50 text-green-700 border border-green-200' :
                                    item.status === 'Parcial' ? 'bg-amber-50 text-amber-700 border border-amber-200' :
                                    item.status === 'Cancelado' ? 'bg-rose-50 text-rose-700 border border-rose-200' :
                                    'bg-slate-50 text-slate-700 border border-slate-200'
                                  }`}>
                                    {item.shortfall_closed ? 'Faltante cerrado' : item.status}
                                  </span>
                                  {isPurchaseOperator && isCancelled && selectedPO.status !== 'Cancelado' && (
                                    <button
                                      type="button"
                                      onClick={() => handleReactivatePOLine(item, selectedPO.id)}
                                      className="px-2 py-0.5 text-[9px] font-black uppercase text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded transition-all whitespace-nowrap flex items-center gap-1"
                                      title="Reactivar línea para volver a sumarla a la OC"
                                    >
                                      <RotateCcw className="w-3 h-3" /> Reactivar
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                            );
                          })}
                        </tbody>
                        <tfoot className="bg-slate-50 border-t-2 border-slate-200 font-black text-slate-900 text-xs">
                          {(() => {
                            const activeItems = poItemsDetail.filter(it => it.status !== 'Cancelado');
                            const totOrd = activeItems.reduce((acc, it) => acc + (Number(it.quantity_ordered) || 0), 0);
                            const totRec = activeItems.reduce((acc, it) => acc + (Number(it.quantity_received) || 0), 0);
                            const totAmt = activeItems.reduce((acc, it) => acc + (Number(it.subtotal) || (Number(it.quantity_ordered) * Number(it.unit_cost)) || 0), 0);
                            return (
                              <tr>
                                <td className="p-3 uppercase text-slate-500 whitespace-nowrap">TOTALES ORDEN</td>
                                <td className="p-3 text-right whitespace-nowrap font-mono">{totOrd}</td>
                                <td className="p-3 text-right text-brand-600 whitespace-nowrap font-mono">{totRec}</td>
                                <td className="p-3 text-right text-slate-400 whitespace-nowrap">-</td>
                                <td className="p-3 text-right text-slate-900 text-sm font-black whitespace-nowrap font-mono">{formatPrice(totAmt)}</td>
                                <td className="p-3 text-center text-[10px] text-slate-500 whitespace-nowrap">
                                  {totRec >= totOrd && totOrd > 0 ? '100% Recibido' : `${Math.round((totRec / (totOrd || 1)) * 100)}% Recibido`}
                                </td>
                              </tr>
                            );
                          })()}
                        </tfoot>
                      </table>
                    </div>

                    {/* Resumen Valorizado de la Orden */}
                    {(() => {
                      const activeItems = poItemsDetail.filter(it => it.status !== 'Cancelado');
                      const totOrd = activeItems.reduce((acc, it) => acc + (Number(it.quantity_ordered) || 0), 0);
                      const totRec = activeItems.reduce((acc, it) => acc + (Number(it.quantity_received) || 0), 0);
                      const totAmt = activeItems.reduce((acc, it) => acc + (Number(it.subtotal) || (Number(it.quantity_ordered) * Number(it.unit_cost)) || 0), 0);
                      const totRecAmt = activeItems.reduce((acc, it) => acc + ((Number(it.quantity_received) || 0) * (Number(it.unit_cost) || 0)), 0);
                      const totPendAmt = Math.max(0, totAmt - totRecAmt);
                      return (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 bg-slate-900 text-white rounded-2xl shadow-sm">
                          <div>
                            <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">Valorizado Total Pedido</span>
                            <span className="text-lg font-black text-white">{formatPrice(totAmt)}</span>
                            <span className="text-[10px] text-slate-400 block mt-0.5">{totOrd} unidades solicitadas</span>
                          </div>
                          <div>
                            <span className="text-[10px] uppercase font-bold text-emerald-400 block tracking-wider">Valorizado Recibido</span>
                            <span className="text-lg font-black text-emerald-400">{formatPrice(totRecAmt)}</span>
                            <span className="text-[10px] text-emerald-300/80 block mt-0.5">{totRec} unidades ingresadas</span>
                          </div>
                          <div>
                            <span className="text-[10px] uppercase font-bold text-amber-400 block tracking-wider">Saldo Pendiente Valorizado</span>
                            <span className="text-lg font-black text-amber-400">{formatPrice(totPendAmt)}</span>
                            <span className="text-[10px] text-amber-300/80 block mt-0.5">{Math.max(0, totOrd - totRec)} unidades pendientes</span>
                          </div>
                        </div>
                      );
                    })()}

                    {isPurchaseOperator && selectedPO.status !== 'Cumplido' && selectedPO.status !== 'Cancelado' && (
                      <div className="flex flex-col sm:flex-row justify-between items-center gap-3 pt-4 border-t border-slate-100">
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            type="button"
                            onClick={() => {
                              const po = selectedPO;
                              setSelectedPO(null);
                              handleOpenEditPO(po);
                            }}
                            className="bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded-xl font-black text-xs px-4 py-2.5 flex items-center gap-1.5"
                          >
                            <Edit className="w-4 h-4" /> Modificar Orden
                          </Button>
                          <Button
                            type="button"
                            onClick={() => {
                              const poId = selectedPO.id;
                              const ocCode = selectedPO.oc_code;
                              setSelectedPO(null);
                              handleFulfillPOWithoutStock(poId, ocCode);
                            }}
                            className="bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl font-black text-xs px-4 py-2.5 flex items-center gap-1.5"
                          >
                            <CheckCircle2 className="w-4 h-4" /> Recibir sin stock
                          </Button>
                          <Button
                            type="button"
                            onClick={() => {
                              const po = selectedPO;
                              setSelectedPO(null);
                              handleOpenReceptionForPO(po);
                            }}
                            className="bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-black text-xs px-4 py-2.5 flex items-center gap-1.5 shadow-md shadow-emerald-600/20"
                          >
                            <Truck className="w-4 h-4" /> Recibir con Remito
                          </Button>
                        </div>
                        <Button
                          type="button"
                          onClick={() => {
                            handleCancelWholePO(selectedPO.id);
                            setSelectedPO(null);
                          }}
                          className="bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl font-black text-xs px-4 py-2.5"
                        >
                          Cancelar Orden
                        </Button>
                      </div>
                    )}

                    {isPurchaseOperator && selectedPO.status === 'Cumplido' && (
                      <div className="flex justify-between items-center pt-4 border-t border-slate-100">
                        <Button
                          type="button"
                          onClick={() => {
                            const po = selectedPO;
                            setSelectedPO(null);
                            handleOpenEditPO(po);
                          }}
                          className="bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded-xl font-black text-xs px-4 py-2.5 flex items-center gap-1.5"
                        >
                          <Edit className="w-4 h-4" /> Modificar Orden
                        </Button>
                        {poReceptionsMap.get(selectedPO.id)?.length ? (
                          <Button
                            type="button"
                            onClick={() => {
                              const linked = poReceptionsMap.get(selectedPO.id) || [];
                              setSelectedPO(null);
                              if (linked.length === 1) {
                                handleOpenEditReception(linked[0]);
                              } else {
                                setActiveSubTab('receptions');
                              }
                            }}
                            className="bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-300 rounded-xl font-black text-xs px-4 py-2.5 flex items-center gap-1.5 shadow-sm cursor-pointer"
                          >
                            <FileText className="w-4 h-4" /> Editar Recepción Asociada
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            onClick={() => {
                              const poId = selectedPO.id;
                              const ocCode = selectedPO.oc_code;
                              setSelectedPO(null);
                              handleRevertPOStatus(poId, ocCode);
                            }}
                            className="bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded-xl font-black text-xs px-4 py-2.5 flex items-center gap-1.5 shadow-sm cursor-pointer"
                          >
                            <RotateCcw className="w-4 h-4" /> Revertir a Pendiente / Reabrir OC
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          <SupplierPurchaseOrderImageModal
            isOpen={showSupplierPOImage && Boolean(selectedPO)}
            onClose={() => setShowSupplierPOImage(false)}
            order={selectedPO}
            items={poItemsDetail}
          />

          {/* Modal Unificar Ordenes de Compra */}
          {showMergePOModal && mergePreview && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm overflow-y-auto">
              <div className="bg-white rounded-3xl w-full max-w-3xl shadow-2xl p-6 space-y-6 animate-in zoom-in-95 duration-150">
                <div className="flex justify-between items-start border-b pb-4">
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 bg-brand-50 rounded-2xl text-brand-600">
                      <Link2 className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="text-lg font-black text-slate-900">
                        Unificar Órdenes de Compra
                      </h3>
                      <p className="text-xs text-slate-500 font-medium">
                        Proveedor: <span className="font-bold text-slate-900">{mergePreview.targetPo.supplier?.name}</span>
                      </p>
                    </div>
                  </div>
                  <button 
                    type="button" 
                    onClick={() => setShowMergePOModal(false)}
                    className="p-2 hover:bg-slate-100 rounded-full text-slate-400 hover:text-slate-600 transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-900 space-y-1">
                  <p className="font-bold">
                    Se unificarán las órdenes <span className="font-black text-amber-950">{mergePreview.targetPo.oc_code}</span> y <span className="font-black text-amber-950">{mergePreview.absorbedPos.map((p: any) => p.oc_code).join(', ')}</span> en una sola orden principal:
                  </p>
                  <p className="text-[11px] text-amber-700">
                    Los productos idénticos sumarán sus cantidades automáticamente y las órdenes secundarias serán canceladas/absorbidas.
                  </p>
                </div>

                {/* Combined Items Table */}
                <div className="border rounded-2xl overflow-x-auto max-h-64 overflow-y-auto">
                  <table className="w-full text-left text-xs min-w-[500px]">
                    <thead className="bg-slate-50 border-b text-slate-400 font-bold uppercase tracking-wider sticky top-0">
                      <tr>
                        <th className="p-3 whitespace-nowrap">Artículo Consolidado</th>
                        <th className="p-3 text-right whitespace-nowrap">Cant. Total</th>
                        <th className="p-3 text-right whitespace-nowrap">Costo Unit.</th>
                        <th className="p-3 text-right whitespace-nowrap">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-bold text-slate-700">
                      {mergePreview.combinedItems.map((item: any, idx: number) => (
                        <tr key={idx} className="hover:bg-slate-50/50">
                          <td className="p-3 text-slate-900">{item.rawProductName}</td>
                          <td className="p-3 text-right text-brand-600">{item.quantityOrdered}</td>
                          <td className="p-3 text-right">{formatPrice(item.unitCost)}</td>
                          <td className="p-3 text-right text-slate-900">{formatPrice(item.subtotal)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-slate-50 border-t font-black text-slate-900">
                      <tr>
                        <td className="p-3 uppercase">Total Consolidado</td>
                        <td className="p-3 text-right">{mergePreview.combinedItems.reduce((acc: number, it: any) => acc + (it.quantityOrdered || 0), 0)} u.</td>
                        <td className="p-3 text-right">-</td>
                        <td className="p-3 text-right text-brand-600 text-sm">{formatPrice(mergePreview.totalAmount)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {/* Actions */}
                <div className="flex justify-end items-center gap-3 pt-4 border-t">
                  <button
                    type="button"
                    onClick={() => setShowMergePOModal(false)}
                    className="px-4 py-2.5 rounded-xl border text-xs font-bold text-slate-600 hover:bg-slate-50"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={isMerging}
                    onClick={handleConfirmMerge}
                    className="px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-black text-xs shadow-md shadow-brand-600/20 flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {isMerging ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" /> Unificando...
                      </>
                    ) : (
                      <>
                        <Link2 className="w-4 h-4" /> Confirmar y Unificar en {mergePreview.targetPo.oc_code}
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Modal New PO */}
          {showNewPOModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm overflow-y-auto">
              <form data-shortcut-submit onSubmit={handleSavePO} className="bg-white rounded-3xl w-full max-w-4xl shadow-2xl p-6 space-y-6 my-8 animate-in zoom-in-95 duration-150">
                <div className="flex justify-between items-center border-b pb-4">
                  <div>
                    <h3 className="text-lg font-black text-slate-900">Registrar Nueva Orden de Compra</h3>
                    <p className="text-xs text-slate-400">Ingresá los datos principales y los artículos correspondientes.</p>
                  </div>
                  <button type="button" onClick={() => setShowNewPOModal(false)} className="p-2 hover:bg-slate-100 rounded-full text-slate-400 hover:text-slate-600 transition-colors">
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="space-y-1 relative">
                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Proveedor *</label>
                    <div className="relative">
                      <input
                        type="text"
                        placeholder="Buscar proveedor..."
                        value={poSupplierSearchText || (suppliers.find(s => s.id === poSupplierId)?.name || "")}
                        onFocus={() => setIsPoSupplierDropdownOpen(true)}
                        onChange={e => {
                          setPoSupplierSearchText(e.target.value);
                          setIsPoSupplierDropdownOpen(true);
                        }}
                        className="w-full px-3 py-2 pr-8 rounded-xl border bg-slate-50 font-bold text-xs outline-none focus:border-brand-500 focus:bg-white"
                      />
                      {(poSupplierId || poSupplierSearchText) && (
                        <button
                          type="button"
                          onClick={() => {
                            if (poItems.length && !window.confirm('¿Quitar el proveedor y los artículos de esta orden?')) return;
                            setPoSupplierId("");
                            setPoExchangeRate('');
                            setPoPlasticPrices(null);
                            setPoItems([]);
                            setPoSupplierSearchText("");
                            setIsPoSupplierDropdownOpen(false);
                          }}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {isPoSupplierDropdownOpen && (
                      <>
                        <div 
                          className="fixed inset-0 z-20" 
                          onClick={() => setIsPoSupplierDropdownOpen(false)} 
                        />
                        <div className="absolute left-0 right-0 mt-1 max-h-56 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-xl z-30 py-1 divide-y divide-slate-50">
                          {suppliers
                            .filter(s => !poSupplierSearchText || s.name.toLowerCase().includes(poSupplierSearchText.toLowerCase()))
                            .map(s => (
                              <button
                                key={s.id}
                                type="button"
                                onClick={() => {
                                  if (s.id !== poSupplierId) {
                                    if (poItems.length && !window.confirm('¿Cambiar de proveedor y quitar los artículos de esta orden?')) return;
                                    setPoExchangeRate('');
                                    setPoPlasticPrices(null);
                                    setPoItems([]);
                                  }
                                  setPoSupplierId(s.id);
                                  setPoSupplierSearchText(s.name);
                                  setIsPoSupplierDropdownOpen(false);
                                }}
                                className="w-full text-left px-3 py-2 text-xs font-bold hover:bg-brand-50 hover:text-brand-700 text-slate-700 transition-colors flex items-center justify-between cursor-pointer"
                              >
                                <span>{s.name}</span>
                                {poSupplierId === s.id && <span className="text-brand-600 font-bold">✓</span>}
                              </button>
                            ))}
                        </div>
                      </>
                    )}
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Código OC *</label>
                    <input
                      type="text"
                      required
                      value={poCode}
                      onChange={e => setPoCode(e.target.value)}
                      className="w-full px-4 py-2.5 rounded-xl border bg-slate-50 font-bold text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Fecha Est. Entrega</label>
                    <DatePickerDDMMYYYY
                      value={poEstimatedDeliveryDate}
                      onChange={setPoEstimatedDeliveryDate}
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Condición de Pago</label>
                    <div className={poPlasticSupplier ? 'grid grid-cols-[4.5rem_1fr] gap-2' : undefined}>
                      <label className="block text-xs">Moneda<select aria-label="Moneda de OC" required disabled={!!poPlasticSupplier} value={poOrderCurrency} onChange={e=>setPoCurrency(e.target.value)} className="w-full border rounded p-2"><option>ARS</option><option>USD</option></select></label>
                      {poPlasticSupplier && <label className="block text-xs">Cotización (ARS por USD)
                        <input type="number" min="0.000001" step="any" value={poExchangeRate} onChange={e => setPoExchangeRate(e.target.value)} className="block w-full min-w-0 rounded border p-2" />
                      </label>}
                    </div>
                    <select
                      value={poPaymentCondition}
                      onChange={e => setPoPaymentCondition(e.target.value)}
                      className="w-full px-4 py-2.5 rounded-xl border bg-slate-50 font-bold text-xs"
                    >
                      <option value="Efectivo">Efectivo</option>
                      <option value="Transferencia">Transferencia</option>
                      <option value="Cheque">Cheque</option>
                      <option value="Cuenta Corriente">Cuenta Corriente</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Plazo Pago (Días)</label>
                    <input
                      type="number"
                      value={poPaymentTermDays}
                      onChange={e => setPoPaymentTermDays(e.target.value)}
                      className="w-full px-4 py-2.5 rounded-xl border bg-slate-50 font-bold text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Notas</label>
                    <input
                      type="text"
                      placeholder="Observaciones de la OC"
                      value={poNotes}
                      onChange={e => setPoNotes(e.target.value)}
                      className="w-full px-4 py-2.5 rounded-xl border bg-slate-50 font-bold text-xs"
                    />
                  </div>
                </div>

                <div className="border-t pt-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-black text-slate-800">Cargar Artículos</h4>
                    <button
                      type="button"
                      onClick={() => setPoItems(current => [...current, { productId: null, rawProductName: 'Descuento / Bonificación', quantityOrdered: 1, unitCost: 0, purchaseUnit: 'unit' }])}
                      className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100"
                    >
                      + Agregar descuento / bonificación
                    </button>
                  </div>
                  {poItems.some(item=>item.purchaseUnit==='kg')&&<p className="text-xs text-slate-500">Polietileno: cantidad en kg y precio por kg.</p>}
                  
                  {poPlasticSupplier && (!poPricesReady || !poSupplierPrices) && <p role="status" className="text-xs text-slate-500">
                    {!poPricesReady ? 'Cargando precios…' : 'No se pudieron cargar los precios. Ingresá el valor en USD/kg.'}
                  </p>}
                  <fieldset disabled={!!poPlasticSupplier && !poPricesReady}>
                    <SupplierOrderItemPicker
                      key={poSupplierId}
                      supplierId={poSupplierId}
                      products={products}
                      relations={relations}
                      items={poItems}
                      priceListItems={poPriceListItems}
                      onAdd={item => {
                      const matchedPrice = poSupplierPrices?.prices[plasticPriceName(item.rawProductName)];
                      const price = typeof matchedPrice === 'number' ? matchedPrice : undefined;
                      const purchaseUnit = price === undefined ? suggestedPurchaseUnit(poSupplierName, item.rawProductName) : 'kg';
                      const priceUsd = poPlasticSupplier && purchaseUnit === 'kg' ? String(price ?? '') : undefined;
                      setPoItems(current => [...current, { ...item, quantityOrdered: 0, purchaseUnit, priceUsd }]);
                    }} />
                  </fieldset>

                  <div className="border border-slate-200 rounded-2xl overflow-x-auto bg-white max-h-60 overflow-y-auto">
                    <table className="w-full text-left text-xs min-w-[540px] border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b text-slate-400 font-bold uppercase tracking-wider">
                          <th className="p-3 whitespace-nowrap">Artículo / Detalle</th>
                          <th className="p-3 text-right whitespace-nowrap" style={{ width: '120px' }}>Cantidad</th>
                          <th className="p-3 text-right whitespace-nowrap" style={{ width: '150px' }}>Precio de compra</th>
                          <th className="p-3 text-right whitespace-nowrap">Subtotal</th>
                          <th className="p-3 text-center whitespace-nowrap" style={{ width: '60px' }}>Acciones</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-bold text-slate-700">
                        {poItems.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="p-6 text-center text-slate-400 font-normal">Agregá artículos usando el selector de arriba.</td>
                          </tr>
                        ) : (
                          poItems.map((item, idx) => (
                            <tr key={idx} className="hover:bg-slate-50/50">
                              <td className="p-3 text-slate-900">{item.rawProductName}</td>
                              <td className="p-3 text-right">
                                <PurchaseQuantityInput name={item.rawProductName} unit={item.purchaseUnit||'unit'} quantity={item.quantityOrdered} onChange={value=>{const updated=[...poItems];updated[idx]={...item,quantityOrdered:value};setPoItems(updated);}} />
                              </td>
                              <td className="p-3 text-right">
                                {item.purchaseUnit==='kg'&&<div className="mb-1 text-[10px] text-slate-500">{item.priceUsd !== undefined ? 'USD' : poOrderCurrency}/kg</div>}
                                <input
                                  type="number"
                                  min={item.productId ? "0" : undefined}
                                  step="any"
                                  required
                                  aria-label={(item.purchaseUnit==='kg'?'Precio por kg':'Precio por unidad')+' de '+item.rawProductName}
                                  value={item.priceUsd ?? item.unitCost}
                                  onChange={e => {
                                    const updated = [...poItems];
                                    updated[idx] = item.priceUsd === undefined
                                      ? { ...item, unitCost: parseFloat(e.target.value) || 0 }
                                      : { ...item, priceUsd: e.target.value };
                                    setPoItems(updated);
                                  }}
                                  className={`w-28 px-2 py-1 border rounded-lg text-right text-xs ${!item.productId && poUnitCost(item) < 0 ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : ''}`}
                                />
                                {!item.productId && <div className="mt-0.5 text-[10px] font-normal text-slate-400">Admite negativo (descuento)</div>}
                                {item.priceUsd && hasPoRate && <div className="mt-1 text-[10px] font-normal text-slate-500">ARS {poUnitCost(item).toLocaleString('es-AR', { maximumFractionDigits: 2 })}/kg</div>}
                              </td>
                              <td className="p-3 text-right text-slate-900">{item.priceUsd !== undefined && (!item.priceUsd || !hasPoRate) ? '—' : formatPrice(item.quantityOrdered * poUnitCost(item))}</td>
                              <td className="p-3 text-center">
                                <button
                                  type="button"
                                  onClick={() => setPoItems(poItems.filter((_, i) => i !== idx))}
                                  className="text-red-500 hover:text-red-700 p-1 rounded-lg"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex justify-between items-center bg-slate-50 p-4 rounded-2xl border border-slate-100 font-black">
                    <span className="text-slate-600 text-xs">Monto Total de Orden:</span>
                    <span className="text-slate-900 text-sm">
                      {poItems.some(item => item.priceUsd !== undefined && (!item.priceUsd || !hasPoRate)) ? '—' : formatPrice(poItems.reduce((acc, item) => acc + item.quantityOrdered * poUnitCost(item), 0))}
                    </span>
                  </div>
                </div>

                <div className="flex justify-end gap-3 border-t pt-4">
                  <Button type="button" onClick={() => setShowNewPOModal(false)} className="bg-slate-100 text-slate-600 hover:bg-slate-200 py-2.5 px-4 rounded-xl">
                    Cancelar
                  </Button>
                  <Button type="submit" className="bg-brand-600 hover:bg-brand-700 py-2.5 px-6 rounded-xl text-white">
                    <Save className="w-4 h-4 mr-1.5" /> Registrar OC
                  </Button>
                </div>
              </form>
            </div>
          )}

          {/* Modal Edit PO */}
          {showEditPOModal && editingPO && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm overflow-y-auto">
              <form data-shortcut-submit onSubmit={handleSaveEditPO} className="bg-white rounded-3xl w-full max-w-4xl shadow-2xl p-6 space-y-6 my-8 animate-in zoom-in-95 duration-150">
                <div className="flex justify-between items-center border-b pb-4">
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 bg-amber-100 text-amber-800 rounded-2xl">
                      <Edit className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-lg font-black text-slate-900">Modificar Orden de Compra: {editPoCode}</h3>
                      <p className="text-xs text-slate-400">Ajustá las cantidades pedidas, precios o artículos para reflejar lo efectivamente acordado o enviado.</p>
                    </div>
                  </div>
                  <button type="button" onClick={() => setShowEditPOModal(false)} className="p-2 hover:bg-slate-100 rounded-full text-slate-400 hover:text-slate-600 transition-colors">
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {/* Proveedor */}
                  <div className="space-y-1 relative">
                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Proveedor *</label>
                    <div className="relative">
                      <input
                        type="text"
                        placeholder="Buscar proveedor..."
                        value={editPoSupplierSearchText || (suppliers.find(s => s.id === editPoSupplierId)?.name || "")}
                        onFocus={() => setIsEditPoSupplierDropdownOpen(true)}
                        onChange={e => {
                          setEditPoSupplierSearchText(e.target.value);
                          setIsEditPoSupplierDropdownOpen(true);
                        }}
                        className="w-full px-3 py-2 pr-8 rounded-xl border bg-slate-50 font-bold text-xs outline-none focus:border-brand-500 focus:bg-white"
                      />
                      {(editPoSupplierId || editPoSupplierSearchText) && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditPoSupplierId("");
                            setEditPoSupplierSearchText("");
                            setIsEditPoSupplierDropdownOpen(false);
                          }}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {isEditPoSupplierDropdownOpen && (
                      <>
                        <div 
                          className="fixed inset-0 z-20" 
                          onClick={() => setIsEditPoSupplierDropdownOpen(false)} 
                        />
                        <div className="absolute left-0 right-0 mt-1 max-h-56 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-xl z-30 py-1 divide-y divide-slate-50">
                          {suppliers
                            .filter(s => !editPoSupplierSearchText || s.name.toLowerCase().includes(editPoSupplierSearchText.toLowerCase()))
                            .map(s => (
                              <button
                                key={s.id}
                                type="button"
                                onClick={() => {
                                  setEditPoSupplierId(s.id);
                                  setEditPoSupplierSearchText(s.name);
                                  setIsEditPoSupplierDropdownOpen(false);
                                }}
                                className="w-full text-left px-3 py-2 text-xs font-bold hover:bg-brand-50 hover:text-brand-700 text-slate-700 transition-colors flex items-center justify-between cursor-pointer"
                              >
                                <span>{s.name}</span>
                                {editPoSupplierId === s.id && <span className="text-brand-600 font-bold">✓</span>}
                              </button>
                            ))}
                        </div>
                      </>
                    )}
                  </div>

                  {/* Código OC */}
                  <div className="space-y-1">
                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Código OC *</label>
                    <input
                      type="text"
                      required
                      value={editPoCode}
                      onChange={e => setEditPoCode(e.target.value)}
                      className="w-full px-4 py-2.5 rounded-xl border bg-slate-50 font-bold text-xs uppercase"
                    />
                  </div>

                  {/* Fecha Est. Entrega */}
                  <div className="space-y-1">
                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Fecha Est. Entrega</label>
                    <DatePickerDDMMYYYY
                      value={editPoEstimatedDeliveryDate}
                      onChange={setEditPoEstimatedDeliveryDate}
                    />
                  </div>

                  {/* Condición de Pago */}
                  <div className="space-y-1">
                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Condición de Pago</label>
                    <label className="block text-xs">Moneda<select aria-label="Moneda de OC existente" value={editPoCurrency} onChange={e=>setEditPoCurrency(e.target.value)} className="w-full border rounded p-2"><option>ARS</option><option>USD</option></select></label>
                    <select
                      value={editPoPaymentCondition}
                      onChange={e => setEditPoPaymentCondition(e.target.value)}
                      className="w-full px-4 py-2.5 rounded-xl border bg-slate-50 font-bold text-xs"
                    >
                      <option value="Efectivo">Efectivo</option>
                      <option value="Transferencia">Transferencia</option>
                      <option value="Cheque">Cheque</option>
                      <option value="Cuenta Corriente">Cuenta Corriente</option>
                    </select>
                  </div>

                  {/* Plazo Pago */}
                  <div className="space-y-1">
                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Plazo Pago (Días)</label>
                    <input
                      type="number"
                      value={editPoPaymentTermDays}
                      onChange={e => setEditPoPaymentTermDays(e.target.value)}
                      className="w-full px-4 py-2.5 rounded-xl border bg-slate-50 font-bold text-xs"
                    />
                  </div>

                  {/* Notas */}
                  <div className="space-y-1">
                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Notas / Observaciones</label>
                    <input
                      type="text"
                      placeholder="Observaciones de la OC"
                      value={editPoNotes}
                      onChange={e => setEditPoNotes(e.target.value)}
                      className="w-full px-4 py-2.5 rounded-xl border bg-slate-50 font-bold text-xs"
                    />
                  </div>
                </div>

                <div className="border-t pt-4 space-y-4">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
                    <div>
                      <h4 className="text-xs font-black text-slate-800">Artículos de la Orden</h4>
                      <p className="text-[11px] text-slate-400">Modificá la cantidad pedida para ajustarla a lo que mandó el proveedor (ej. un termo menos).</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {editPoItems.some(i => !i.isDeleted && i.catalogCost > 0 && Math.abs(i.catalogCost - i.unitCost) > 0.01) && (
                        <button
                          type="button"
                          onClick={handleUpdateCostsToCatalog}
                          className="inline-flex items-center gap-1 text-[10px] font-black uppercase text-blue-800 bg-blue-50 hover:bg-blue-100 border border-blue-300 px-3 py-1.5 rounded-xl transition-all shadow-sm"
                          title="Actualizar todos los costos al valor sin IVA vigente de la planilla"
                        >
                          <RefreshCw className="w-3.5 h-3.5" /> Actualizar a costos de planilla
                        </button>
                      )}
                      {editPoItems.some(i => i.quantityReceived > 0 && i.quantityOrdered !== i.quantityReceived) && (
                        <button
                          type="button"
                          onClick={handleAlignAllWithReceived}
                          className="inline-flex items-center gap-1 text-[10px] font-black uppercase text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-300 px-3 py-1.5 rounded-xl transition-all shadow-sm"
                        >
                          <Sparkles className="w-3.5 h-3.5" /> Alinear todo con lo recibido
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Fila para agregar nuevo ítem a la OC */}
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-100">
                    <div className="md:col-span-2 space-y-1 relative">
                      <label className="text-[9px] font-black uppercase text-slate-400 tracking-wider">Agregar Producto (Catálogo o Libre)</label>
                      <div className="relative">
                        <input
                          type="text"
                          placeholder={editPoSupplierId ? "Buscar producto en catálogo..." : "Seleccioná un proveedor arriba..."}
                          disabled={!editPoSupplierId}
                          value={editPoProductSearchText}
                          onFocus={() => setIsEditPoProductDropdownOpen(true)}
                          onChange={e => {
                            setEditPoProductSearchText(e.target.value);
                            setIsEditPoProductDropdownOpen(true);
                          }}
                          className="w-full px-3 py-2 pr-8 rounded-xl border bg-white font-bold text-xs outline-none focus:border-brand-500 disabled:opacity-50"
                        />
                        {editPoProductSearchText && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditPoProductSearchText("");
                              setIsEditPoProductDropdownOpen(false);
                            }}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {isEditPoProductDropdownOpen && editPoSupplierId && (
                        <>
                          <div 
                            className="fixed inset-0 z-10" 
                            onClick={() => setIsEditPoProductDropdownOpen(false)} 
                          />
                          <div className="absolute left-0 right-0 mt-1 max-h-60 overflow-y-auto bg-white border border-slate-200 rounded-lg shadow-lg z-20 py-1 divide-y divide-slate-50">
                            {(() => {
                              const supplierProductIds = relations
                                .filter(r => r.supplier_id === editPoSupplierId)
                                .map(r => r.product_id);
                              
                              const filtered = products
                                .filter(p => {
                                  const pName = p.name || '';
                                  const pSku = p.sku || '';
                                  const anyP = p as any;
                                  if (pName.includes('_OLD') || pSku.includes('_OLD') || pName.startsWith('[Interno]') || anyP.is_discontinued || anyP.is_active === false) {
                                    return false;
                                  }
                                  if (supplierProductIds.length > 0 && !supplierProductIds.includes(p.id)) return false;
                                  if (editPoProductSearchText) {
                                    const search = editPoProductSearchText.toLowerCase();
                                    return pName.toLowerCase().includes(search) || pSku.toLowerCase().includes(search);
                                  }
                                  return true;
                                });

                              return (
                                <>
                                  {filtered.map(p => (
                                    <button
                                      key={p.id}
                                      type="button"
                                      onClick={() => {
                                        const exists = editPoItems.some(i => !i.isDeleted && i.productId === p.id);
                                        if (exists) {
                                          alert("El producto ya se encuentra en la orden de compra.");
                                          setIsEditPoProductDropdownOpen(false);
                                          return;
                                        }
                                        setEditPoItems([...editPoItems, {
                                          id: null,
                                          productId: p.id,
                                          rawProductName: p.name,
                                          sku: p.sku,
                                          quantityOrdered: 1,
                                          quantityReceived: 0,
                                          unitCost: (p.unified_cost && Number(p.unified_cost) > 0)
                                            ? Number(p.unified_cost)
                                            : (p.cost_price && Number(p.cost_price) > 0)
                                              ? Number(p.cost_price)
                                              : (Number(p.price) || 0),
                                          status: 'Pendiente',
                                          isNew: true
                                        }]);
                                        setEditPoProductSearchText("");
                                        setIsEditPoProductDropdownOpen(false);
                                      }}
                                      className="w-full text-left px-3 py-2 text-xs font-semibold hover:bg-slate-50 text-slate-700 hover:text-brand-600 transition-colors"
                                    >
                                      {p.name} {p.sku ? `(${p.sku})` : ''}
                                    </button>
                                  ))}
                                  {filtered.length === 0 && (
                                    <div className="px-3 py-2 text-xs text-slate-400 italic">
                                      No se encontraron productos
                                    </div>
                                  )}
                                </>
                              );
                            })()}
                          </div>
                        </>
                      )}

                      <div className="pt-2 flex gap-2">
                        <input
                          id="editManualProductName"
                          type="text"
                          placeholder="O agregá un artículo no catalogado..."
                          className="w-full px-3 py-1.5 rounded-lg border bg-white text-xs font-bold"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const input = document.getElementById("editManualProductName") as HTMLInputElement;
                            if (input && input.value.trim()) {
                              setEditPoItems([...editPoItems, {
                                id: null,
                                productId: null,
                                rawProductName: input.value.trim(),
                                sku: null,
                                quantityOrdered: 1,
                                quantityReceived: 0,
                                unitCost: 0,
                                status: 'Pendiente',
                                isNew: true
                              }]);
                              input.value = "";
                            }
                          }}
                          className="bg-slate-200 text-slate-700 px-3 rounded-lg text-xs font-bold hover:bg-slate-300"
                        >
                          Agregar
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditPoItems([...editPoItems, {
                              id: null,
                              productId: null,
                              rawProductName: "Descuento / Bonificación",
                              sku: null,
                              quantityOrdered: 1,
                              quantityReceived: 0,
                              unitCost: 0,
                              status: 'Pendiente',
                              isNew: true
                            }]);
                          }}
                          className="whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                        >
                          + Descuento
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Tabla de Artículos a Modificar */}
                  <div className="border border-slate-200 rounded-2xl overflow-x-auto bg-white max-h-72 overflow-y-auto">
                    <table className="w-full text-left text-xs min-w-[620px] border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b text-slate-400 font-bold uppercase tracking-wider">
                          <th className="p-3">Artículo / Detalle</th>
                          <th className="p-3 text-center" style={{ width: '110px' }}>Ingresado</th>
                          <th className="p-3 text-right" style={{ width: '130px' }}>Cant. Pedida</th>
                          <th className="p-3 text-right" style={{ width: '140px' }}>Costo Unitario ($)</th>
                          <th className="p-3 text-right" style={{ width: '130px' }}>Subtotal</th>
                          <th className="p-3 text-center" style={{ width: '100px' }}>Acciones</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-bold text-slate-700">
                        {editPoItems.filter(i => !i.isDeleted).length === 0 ? (
                          <tr>
                            <td colSpan={6} className="p-6 text-center text-slate-400 font-normal">No hay artículos en la orden de compra.</td>
                          </tr>
                        ) : (
                          editPoItems.map((item, idx) => {
                            if (item.isDeleted) return null;
                            const isAligned = item.quantityReceived > 0 && item.quantityOrdered === item.quantityReceived;
                            const hasDiff = item.quantityReceived > 0 && item.quantityOrdered !== item.quantityReceived;
                            return (
                              <tr key={item.id || `new-${idx}`} className="hover:bg-slate-50/50">
                                <td className="p-3 text-slate-900">
                                  <div className={`font-bold ${item.status === 'Cancelado' ? 'line-through text-slate-400' : ''}`}>{item.rawProductName} {item.sku ? `(${item.sku})` : ''}</div>
                                  {item.status && (
                                    <div className="flex items-center gap-2 mt-0.5">
                                      <span className={`text-[10px] font-bold ${item.status === 'Cancelado' ? 'px-1.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200' : 'text-slate-400 font-normal'}`}>
                                        Estado: {item.shortfall_closed ? 'Faltante cerrado' : item.status}
                                      </span>
                                      {item.status === 'Cancelado' && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const updated = [...editPoItems];
                                            const qtyRec = Number(item.quantityReceived) || 0;
                                            const qtyOrd = Number(item.quantityOrdered) || 0;
                                            updated[idx] = {
                                              ...updated[idx],
                                              status: qtyRec >= qtyOrd && qtyOrd > 0 ? 'Cumplido' : qtyRec > 0 ? 'Parcial' : 'Pendiente'
                                            };
                                            setEditPoItems(updated);
                                          }}
                                          className="text-[10px] px-2 py-0.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded font-black uppercase flex items-center gap-1"
                                          title="Reactivar esta línea para volver a incluirla en la OC"
                                        >
                                          <RotateCcw className="w-3 h-3" /> Reactivar
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </td>
                                <td className="p-3 text-center">
                                  {item.quantityReceived > 0 ? (
                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                                      isAligned ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800'
                                    }`}>
                                      {item.quantityReceived} recibidos
                                    </span>
                                  ) : (
                                    <span className="text-slate-400 text-[10px] font-normal">0 recibido</span>
                                  )}
                                </td>
                                <td className="p-3 text-right">
                                  <div className="flex items-center justify-end gap-1">
                                    <input
                                      type="number"
                                      min="0.001"
                                      step="any"
                                      required
                                      value={item.quantityOrdered}
                                      onChange={e => {
                                        const val = parseFloat(e.target.value) || 0;
                                        const updated = [...editPoItems];
                                        updated[idx].quantityOrdered = val;
                                        setEditPoItems(updated);
                                      }}
                                      className="w-20 px-2 py-1 border rounded-lg text-right text-xs font-mono font-bold bg-amber-50/40 border-amber-300 focus:bg-white focus:border-brand-500 outline-none"
                                    />
                                    {hasDiff && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const updated = [...editPoItems];
                                          updated[idx].quantityOrdered = item.quantityReceived;
                                          setEditPoItems(updated);
                                        }}
                                        className="text-[9px] px-1.5 py-1 bg-amber-100 hover:bg-amber-200 text-amber-800 rounded font-black uppercase whitespace-nowrap"
                                        title={`Alinear con lo recibido (${item.quantityReceived})`}
                                      >
                                        ={item.quantityReceived}
                                      </button>
                                    )}
                                  </div>
                                </td>
                                <td className="p-3 text-right">
                                  <input
                                    type="number"
                                    min={item.productId ? "0" : undefined}
                                    step="any"
                                    required
                                    value={item.unitCost}
                                    onChange={e => {
                                      const val = parseFloat(e.target.value) || 0;
                                      const updated = [...editPoItems];
                                      updated[idx].unitCost = val;
                                      setEditPoItems(updated);
                                    }}
                                    className={`w-28 px-2 py-1 border rounded-lg text-right text-xs font-mono ${!item.productId && item.unitCost < 0 ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : ''}`}
                                  />
                                  {!item.productId && (
                                    <span className="mt-0.5 block text-right text-[10px] font-normal text-slate-400">
                                      {item.unitCost < 0 ? 'Bonificación global' : 'Admite negativo'}
                                    </span>
                                  )}
                                  {item.catalogCost && item.catalogCost > 0 && Math.abs(item.catalogCost - item.unitCost) > 0.01 && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const updated = [...editPoItems];
                                        updated[idx].unitCost = item.catalogCost;
                                        setEditPoItems(updated);
                                      }}
                                      className="text-[10px] text-blue-600 hover:text-blue-800 font-bold block text-right mt-0.5 whitespace-nowrap"
                                      title="Click para igualar al costo sin IVA de la planilla"
                                    >
                                      Planilla: {formatPrice(item.catalogCost)}
                                    </button>
                                  )}
                                </td>
                                <td className="p-3 text-right text-slate-900 font-mono font-bold">
                                  {formatPrice(item.quantityOrdered * item.unitCost)}
                                </td>
                                <td className="p-3 text-center">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (item.quantityReceived > 0) {
                                        alert(`No podés eliminar este artículo porque ya tiene ${item.quantityReceived} unidades recibidas.\n\nPara cerrar la línea, igualá la cantidad pedida a ${item.quantityReceived}.`);
                                        return;
                                      }
                                      if (item.id) {
                                        setEditDeletedItemIds(prev => [...prev, item.id]);
                                      }
                                      const updated = [...editPoItems];
                                      updated[idx].isDeleted = true;
                                      setEditPoItems(updated);
                                    }}
                                    className="text-red-400 hover:text-red-700 p-1.5 rounded-lg hover:bg-red-50 transition-colors"
                                    title="Quitar artículo de la orden"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center bg-slate-50 p-4 rounded-2xl border border-slate-100 font-black gap-2">
                    <div className="text-xs text-slate-500 font-normal">
                      <span>💡 Si ajustás la cantidad pedida para que iguale a lo ingresado, la orden pasará a estado <strong>Cumplido</strong> al guardar.</span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-slate-600 text-xs">Total Modificado:</span>
                      <span className="text-slate-900 text-base font-black">
                        {formatPrice(editPoItems.filter(i => !i.isDeleted && i.status !== 'Cancelado').reduce((acc, i) => acc + (i.quantityOrdered * i.unitCost), 0))}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end gap-3 border-t pt-4">
                  <Button type="button" onClick={() => setShowEditPOModal(false)} className="bg-slate-100 text-slate-600 hover:bg-slate-200 py-2.5 px-4 rounded-xl">
                    Cancelar
                  </Button>
                  <Button type="submit" disabled={isSavingEditPO} className="bg-brand-600 hover:bg-brand-700 py-2.5 px-6 rounded-xl text-white font-bold">
                    <Save className="w-4 h-4 mr-1.5" />
                    {isSavingEditPO ? "Guardando..." : "Guardar Modificaciones"}
                  </Button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}

      {/* MODAL CONTRASTE Y SINCRONIZACIÓN BIDIRECCIONAL CON PLANILLA OC / DR */}
      {sheetSyncModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm overflow-y-auto">
          <div className="bg-white rounded-3xl w-full max-w-4xl max-h-[90vh] overflow-y-auto shadow-2xl p-6 space-y-5 my-8 animate-in zoom-in-95 duration-150">
            <div className="flex justify-between items-start border-b pb-4 gap-3">
              <div>
                <h3 className="text-lg font-black text-slate-900">
                  Sincronizar órdenes de compra y recepciones
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Compara las órdenes y los remitos de Zono y de Aquafort (insumos y plástico) desde el <strong>{/^\d{4}-\d{2}-\d{2}$/.test(sheetSyncSinceDate) ? sheetSyncSinceDate.split("-").reverse().join("/") : formatDateDDMMYYYY(sheetSyncSinceDate)}</strong>. Las exportaciones del ERP se envían a Zono.
                  Al sincronizar, también actualiza el stock físico desde la planilla maestra y recalcula las reservas.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSheetSyncModalOpen(false)}
                className="p-2 hover:bg-slate-100 rounded-full text-slate-400 hover:text-slate-600 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 p-3 rounded-2xl border border-slate-200/70">
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-black uppercase text-slate-500 tracking-wider">Desde Fecha:</span>
                <DatePickerDDMMYYYY
                  value={sheetSyncSinceDate}
                  onChange={(v) => {
                    const nextVal = v || "2026-09-01";
                    setSheetSyncSinceDate(nextVal);
                    void handleOpenSheetContrast(nextVal);
                  }}
                />
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  onClick={() => void handleOpenSheetContrast()}
                  disabled={sheetSyncLoading || sheetSyncExecuting}
                  className="bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 text-xs font-black rounded-xl py-2 px-3 gap-1.5"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${sheetSyncLoading ? 'animate-spin' : ''}`} />
                  Volver a Contrastar
                </Button>
                <Button
                  type="button"
                  onClick={() => void handleExecuteSheetSync()}
                  disabled={sheetSyncLoading || sheetSyncExecuting || !sheetSyncSummary}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black rounded-xl py-2 px-4 gap-1.5 shadow-sm disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${sheetSyncExecuting ? 'animate-spin' : ''}`} />
                  {sheetSyncExecuting ? "Sincronizando..." : "Sincronizar OC, remitos y stock"}
                </Button>
              </div>
            </div>

            {sheetSyncLoading ? (
              <div className="py-12 text-center space-y-2">
                <Loader2 className="w-7 h-7 animate-spin mx-auto text-brand-600" />
                <p className="text-xs font-bold text-slate-500">Contrastando planilla de Google Sheets contra el ERP...</p>
              </div>
            ) : sheetSyncSummary ? (
              <div className="space-y-4">
                {sheetSyncSummary.executed && (
                  <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-bold flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {sheetSyncSummary.executed.importedOCsCount} OC y {sheetSyncSummary.executed.importedReceptionsCount} recepciones importadas al ERP · {sheetSyncSummary.executed.pushedOCsCount} OC y {sheetSyncSummary.executed.pushedReceptionItemsCount} líneas de recepción enviadas a la planilla.
                    </span>
                  </div>
                )}
                {sheetSyncSummary.review?.length > 0 && (
                  <details className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs">
                    <summary className="cursor-pointer font-bold">Registros para revisar ({sheetSyncSummary.review.length})</summary>
                    <ul className="mt-2 space-y-1 max-h-56 overflow-y-auto pr-2">{sheetSyncSummary.review.map((message: string) => <li key={message}>{message}</li>)}</ul>
                  </details>
                )}
                {sheetSyncSummary.stockSync && (
                  <p role="status" className={`p-3.5 rounded-2xl border text-xs font-bold ${sheetSyncSummary.stockSync.success ? "bg-emerald-50 border-emerald-200 text-emerald-900" : "bg-amber-50 border-amber-200 text-amber-900"}`}>
                    {sheetSyncSummary.stockSync.success
                      ? `Stock sincronizado. Productos actualizados: ${sheetSyncSummary.stockSync.updatedCount}.`
                      : "No se pudo completar la actualización de stock. Volvé a sincronizar para reintentar."}
                  </p>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Planilla -> ERP */}
                  <div className="border border-slate-200 rounded-2xl p-4 space-y-3 bg-slate-50/40">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-black uppercase tracking-wider text-slate-800">
                        1. En Planilla y faltantes en ERP (Importar)
                      </h4>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-blue-50 text-blue-700 border border-blue-200">
                        {sheetSyncSummary.sheetToErp?.missingOCs?.length || 0} OCs · {sheetSyncSummary.sheetToErp?.missingReceptions?.length || 0} DR
                      </span>
                    </div>

                    <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
                      {(sheetSyncSummary.sheetToErp?.missingOCs?.length || 0) === 0 &&
                      (sheetSyncSummary.sheetToErp?.missingReceptions?.length || 0) === 0 ? (
                        <div className="text-xs text-emerald-700 bg-emerald-50/70 border border-emerald-200/80 rounded-xl p-3 font-bold">
                          No hay órdenes ni remitos pendientes de importación automática.
                        </div>
                      ) : (
                        <>
                          {sheetSyncSummary.sheetToErp?.missingOCs?.map((o: any) => (
                            <div key={o.oc_code} className="p-2.5 bg-white rounded-xl border border-slate-200/80 text-xs flex justify-between items-center gap-2">
                              <div>
                                <span className="font-black text-brand-700">{o.oc_code}</span>
                                <span className="text-slate-500 ml-1.5">{o.date}</span>
                                <span className="font-bold text-slate-800 block">{o.supplier} · {o.source}</span>
                              </div>
                              <div className="text-right">
                                <span className="font-black text-slate-900 block">{formatPrice(o.total)}</span>
                                <span className="text-[10px] text-slate-500">{o.itemsCount} ítems · {o.status}</span>
                              </div>
                            </div>
                          ))}
                          {sheetSyncSummary.sheetToErp?.missingReceptions?.map((r: any, idx: number) => (
                            <div key={`${r.oc_code}-${r.date}-${idx}`} className="p-2.5 bg-white rounded-xl border border-blue-200/80 text-xs flex justify-between items-center gap-2">
                              <div>
                                <span className="font-black text-blue-700">DR {r.oc_code}</span>
                                <span className="text-slate-500 ml-1.5">{r.date}</span>
                                <span className="font-bold text-slate-800 block">{r.supplier} · {r.source}</span>
                              </div>
                              <div className="text-right">
                                <span className="font-black text-blue-700 block">{r.totalUnits} u. recibidas</span>
                                <span className="text-[10px] text-slate-500">{r.itemsCount} líneas</span>
                              </div>
                            </div>
                          ))}
                        </>
                      )}
                    </div>
                  </div>

                  {/* ERP -> Planilla */}
                  <div className="border border-slate-200 rounded-2xl p-4 space-y-3 bg-slate-50/40">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-black uppercase tracking-wider text-slate-800">
                        2. En ERP y faltantes en Planilla (Subir)
                      </h4>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-50 text-amber-800 border border-amber-200">
                        {sheetSyncSummary.erpToSheet?.missingOCs?.length || 0} OCs · {sheetSyncSummary.erpToSheet?.missingReceptionLines?.length || 0} líneas DR
                      </span>
                    </div>

                    <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
                      {(sheetSyncSummary.erpToSheet?.missingOCs?.length || 0) === 0 &&
                      (sheetSyncSummary.erpToSheet?.missingReceptionLines?.length || 0) === 0 ? (
                        <div className="text-xs text-emerald-700 bg-emerald-50/70 border border-emerald-200/80 rounded-xl p-3 font-bold">
                          ✓ Todas las OCs y Recepciones del ERP están reflejadas en la planilla.
                        </div>
                      ) : (
                        <>
                          {sheetSyncSummary.erpToSheet?.missingOCs?.map((o: any) => (
                            <div key={o.oc_code} className="p-2.5 bg-white rounded-xl border border-slate-200/80 text-xs flex justify-between items-center gap-2">
                              <div>
                                <span className="font-black text-amber-700">{o.oc_code}</span>
                                <span className="text-slate-500 ml-1.5">{o.date}</span>
                                <span className="font-bold text-slate-800 block">{o.supplier}</span>
                              </div>
                              <div className="text-right">
                                <span className="font-black text-slate-900 block">{formatPrice(o.total)}</span>
                                <span className="text-[10px] text-slate-500">{o.itemsCount} ítems · {o.status}</span>
                              </div>
                            </div>
                          ))}
                          {sheetSyncSummary.erpToSheet?.missingReceptionLines?.map((l: any, idx: number) => (
                            <div key={`${l.oc_code}-${l.productName}-${idx}`} className="p-2.5 bg-white rounded-xl border border-amber-200/80 text-xs flex justify-between items-center gap-2">
                              <div>
                                <span className="font-black text-amber-800">DR {l.oc_code}</span>
                                <span className="text-slate-500 ml-1.5">{l.date}</span>
                                <span className="font-bold text-slate-800 block truncate max-w-[220px]">{l.productName}</span>
                              </div>
                              <div className="text-right">
                                <span className="font-black text-amber-800 block">{l.quantityReceived} u.</span>
                                <span className="text-[10px] text-slate-500">{l.supplier}</span>
                              </div>
                            </div>
                          ))}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* SUBTAB: RECEPTIONS */}
      {reconciliationTarget && <PurchaseReconciliation {...reconciliationTarget} onClose={() => setReconciliationTarget(null)} onChanged={() => { void loadAllData(true); }} />}
      {activeSubTab === 'receptions' && (
        <div className="space-y-4">
          <div className="flex justify-between items-center bg-white p-4 rounded-xl border border-slate-200/60 shadow-sm">
            <div>
              <h3 className="font-black text-slate-900 text-sm">Recepción de Mercadería</h3>
              <p className="text-xs text-slate-400">Registrá lo recibido para generar la deuda y actualizar la OC, con o sin impacto en stock.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={() => setReconciliationTarget({})} className="rounded-xl gap-1.5 py-2 px-3 text-xs font-black">Conciliación / pendientes</Button>
              <Button
                onClick={() => void handleOpenSheetContrast()}
                disabled={sheetSyncLoading || sheetSyncExecuting}
                className="rounded-xl gap-1.5 py-2 px-3 text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white"
                title="Contrastar y sincronizar Órdenes de Compra y Documentos de Recepción con la planilla Google Sheets"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${sheetSyncLoading || sheetSyncExecuting ? 'animate-spin' : ''}`} />
                Sincronizar Planilla OC / DR
              </Button>
              <Button onClick={() => {
                setReceptionSupplierId("");
                setReceptionSlipNumber("");
                setReceptionPOIds([]);
                setReceptionNotes("");
                setReceptionItems([]);
                setReceptionUpdateStock(false);
                setReceptionAlignPO(false);
                setReceptionScrapExchange(false);
                setModalSupplierSearchText("");
                setModalOCSearchText("");
                setShowNewReceptionModal(true);
              }} className="rounded-xl gap-1.5 py-2 px-3 text-xs font-black">
                <Plus className="w-3.5 h-3.5" /> Registrar Recepción
              </Button>
            </div>
          </div>

          <div className="bg-white border rounded-3xl overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b text-slate-400 font-bold uppercase tracking-wider">
                    <th className="p-4">Remito / Comprobante</th>
                    <th className="p-4">Fecha Ingreso</th>
                    <th className="p-4">Proveedor</th>
                    <th className="p-4">OC Asociada</th>
                    <th className="p-4">Observaciones</th>
                    <th className="p-4 text-center">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-bold text-slate-700">
                  {receptions.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-slate-400">No hay Documentos de Recepción registrados.</td>
                    </tr>
                  ) : (
                    receptions.map(rec => (
                      <tr key={rec.id} className="hover:bg-slate-50/50 transition-colors">
                        <td className="p-4 text-brand-600 font-black">
                          <div>{rec.delivery_slip_number || `Remito-${rec.id.substring(0,8).toUpperCase()}`}</div>
                          {rec.is_scrap_exchange && (
                            <span className="mt-1 inline-flex items-center rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10px] font-black text-violet-800">
                              Canje scrap · NC Tesorería
                            </span>
                          )}
                        </td>
                        <td className="p-4 font-normal">{formatDateDDMMYYYY(rec.reception_date)}</td>
                        <td className="p-4 text-slate-900">{rec.supplier?.name}</td>
                        <td className="p-4 text-slate-700">{receptionOrderCodes(rec)}</td>
                        <td className="p-4 font-normal text-slate-500 max-w-xs truncate">{rec.notes || '-'}</td>
                        <td className="p-4 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenEditReception(rec)}
                              className="p-1.5 text-amber-700 hover:text-amber-900 bg-amber-50/80 hover:bg-amber-100 rounded-lg transition-all inline-flex items-center gap-1 border border-amber-300 shadow-sm"
                              title="Editar cantidades, costos o artículos recibidos"
                            >
                              <Edit className="w-3.5 h-3.5" />
                              <span className="text-[10px] font-black uppercase">Editar</span>
                            </button>
                            <button type="button" onClick={() => setReconciliationTarget({supplierId:rec.supplier_id,receiptId:rec.id})} className="rounded-lg border px-2 py-1 text-xs text-brand-700 hover:bg-slate-50">Completar comprobante y conciliar</button>
                            <button
                              onClick={() => {
                                setSelectedReception(rec);
                                fetchReceptionDetails(rec.id);
                              }}
                              className="p-1 text-slate-400 hover:text-brand-600 hover:bg-slate-100 rounded-lg transition-all"
                              title="Ver Detalle"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {isPurchaseAdmin && (
            <div className="bg-white rounded-2xl border border-slate-200/60 shadow-sm p-3">
              <PurchaseSourceReview
                onReceipt={(id) => {
                  const rec = receptions.find(r => r.id === id);
                  if (rec) {
                    setSelectedReception(rec);
                    fetchReceptionDetails(rec.id);
                  } else {
                    setReconciliationTarget({ receiptId: id });
                  }
                }}
              />
            </div>
          )}

          {/* Modal Reception Detail */}
          {selectedReception && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm overflow-y-auto">
              <div className="bg-white rounded-3xl w-full max-w-3xl max-h-[calc(100dvh-2rem)] overflow-y-auto shadow-2xl p-5 space-y-4 animate-in fade-in duration-200">
                <div className="flex justify-between items-center border-b pb-4">
                  <div>
                    <h3 className="text-lg font-black text-slate-900">Documento de Recepción / Remito</h3>
                    <p className="text-xs text-slate-400">Proveedor: {selectedReception.supplier?.name} | Fecha: {formatDateDDMMYYYY(selectedReception.reception_date)}</p>
                  </div>
                  <button onClick={() => setSelectedReception(null)} className="p-2 hover:bg-slate-100 rounded-full text-slate-400 hover:text-slate-600 transition-colors">
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {loadingRecDetail ? (
                  <div className="p-12 text-center"><Loader2 className="w-8 h-8 animate-spin mx-auto text-slate-400" /></div>
                ) : (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-4 text-xs font-bold bg-slate-50 p-4 rounded-2xl border border-slate-100 text-slate-700">
                      <p>Nro Remito: <span className="text-slate-900">{selectedReception.delivery_slip_number || 'S/D'}</span></p>
                      <p>Stock: <span className="text-slate-900">{selectedReception.impacts_stock === false ? "Sin impacto" : "Con impacto"}</span> · Moneda: {selectedReception.currency || "ARS"}</p>
                      <p>OC Relacionada: <span className="text-slate-900">{receptionOrderCodes(selectedReception)}</span></p>
                      {selectedReception.is_scrap_exchange && (
                        <p className="col-span-2">
                          <span className="inline-flex items-center rounded-full border border-violet-200 bg-violet-50 px-2.5 py-1 text-[11px] font-black text-violet-800">
                            Canje por entrega de scrap · Genera pendiente de Nota de Crédito en Tesorería
                          </span>
                        </p>
                      )}
                      {selectedReception.notes && <p className="col-span-2 font-normal">Notas: {selectedReception.notes}</p>}
                    </div>

                    <SupplierReceiptFiles key={selectedReception.id} id={selectedReception.id} />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleOpenEditReception(selectedReception)}
                        className="rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 px-4 py-2 text-sm font-bold text-amber-900 inline-flex items-center gap-1.5"
                      >
                        <Edit className="w-4 h-4" /> Editar Recepción
                      </button>
                      <button type="button" onClick={() => setReconciliationTarget({supplierId:selectedReception.supplier_id,receiptId:selectedReception.id})} className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-bold text-white">Completar comprobante y conciliar</button>
                    </div>
                    <div className="border border-slate-200 rounded-2xl overflow-x-auto shadow-sm">
                      <table className="w-full text-left text-xs min-w-[500px]">
                        <thead>
                          <tr className="bg-slate-50 border-b text-slate-400 font-bold uppercase tracking-wider">
                            <th className="p-3 whitespace-nowrap">Artículo / Detalle</th>
                            <th className="p-3 whitespace-nowrap">OC</th>
                            <th className="p-3 text-right whitespace-nowrap">Cant. Recibida</th>
                            <th className="p-3 text-right whitespace-nowrap">Costo Unitario ($)</th>
                            <th className="p-3 text-right whitespace-nowrap">Subtotal</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-bold text-slate-700">
                          {receptionItemsDetail.map(item => (
                            <tr key={item.id} className="hover:bg-slate-50/50 transition-colors">
                              <td className="p-3 text-slate-900">{item.product?.name || item.product_name || "Artículo sin catálogo"} {item.product?.sku && item.product.sku !== item.product?.name && !item.product.sku.endsWith('_OLD') && !item.product.sku.startsWith('AUTO-') ? `(${item.product.sku})` : ''}</td>
                              <td className="p-3 text-slate-700">{item.purchase_order_items?.purchase_orders?.oc_code || '—'}</td>
                              <td className="p-3 text-right text-green-600">{item.quantity_received}</td>
                              <td className="p-3 text-right">{formatPrice(item.unit_cost)}</td>
                              <td className="p-3 text-right text-slate-900">{formatPrice(item.quantity_received * item.unit_cost)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Modal Edit Purchase Invoice */}
          {showEditPurchaseModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm overflow-y-auto">
              <form data-shortcut-submit onSubmit={handleSaveEditPurchase} className="bg-white rounded-3xl w-full max-w-xl shadow-2xl p-6 space-y-6 my-8 animate-in zoom-in-95 duration-150">
                <div className="flex justify-between items-center border-b pb-4">
                  <div>
                    <h3 className="text-lg font-black text-slate-900">Editar Comprobante de Compra</h3>
                    <p className="text-xs text-slate-400">Modificá los detalles de la factura o boleta.</p>
                  </div>
                  <button type="button" onClick={() => { setShowEditPurchaseModal(false); setEditingPurchase(null); }} className="p-2 hover:bg-slate-100 rounded-full text-slate-400 hover:text-slate-600 transition-colors">
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Nro de Comprobante / Factura</label>
                      <input
                        type="text"
                        required
                        value={editInvoiceNumber}
                        onChange={e => setEditInvoiceNumber(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold text-xs outline-none focus:border-brand-500"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Fecha</label>
                      <ErpDateInput
                        type="date"
                        required
                        disabled={Boolean(editingPurchase?.purchase_reception_id)}
                        value={editPurchaseDate}
                        onChange={e => setEditPurchaseDate(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold text-xs outline-none focus:border-brand-500 disabled:bg-slate-100"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Tipo de Documento</label>
                      <select
                        value={editDocumentType}
                        onChange={e => setEditDocumentType(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold text-xs outline-none focus:border-brand-500"
                      >
                        <option value="Factura">Factura (FC A)</option>
                        <option value="Nota de Crédito">Nota de Crédito (NC)</option>
                        <option value="Remito">Remito / Boleta</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Monto Total</label>
                      <input
                        type="number"
                        step="0.01"
                        required
                        value={editTotalAmount}
                        onChange={e => setEditTotalAmount(Number(e.target.value))}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold text-xs outline-none focus:border-brand-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Estado de Pago</label>
                      <select
                        value={editStatus}
                        disabled={Boolean(editingPurchase?.purchase_reception_id)}
                        onChange={e => setEditStatus(e.target.value as any)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold text-xs outline-none focus:border-brand-500"
                      >
                        <option value="Pendiente">Pendiente</option>
                        <option value="Parcial">Parcial</option>
                        <option value="Pagado">Pagado</option>
                        <option value="Anulado">Anulado</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">OC Asociada</label>
                      <select
                        value={editPOId}
                        disabled={Boolean(editingPurchase?.purchase_reception_id)}
                        onChange={e => setEditPOId(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold text-xs outline-none focus:border-brand-500"
                      >
                        <option value="">Ninguna OC</option>
                        {purchaseOrders
                          .filter(po => po.supplier_id === editingPurchase?.supplier_id)
                          .map(po => (
                            <option key={po.id} value={po.id}>{po.oc_code} (Total: {formatPoAmount(po.total_amount,po.currency)})</option>
                          ))}
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Notas / Observaciones</label>
                    <textarea
                      rows={2}
                      value={editNotes}
                      onChange={e => setEditNotes(e.target.value)}
                      placeholder="Observaciones adicionales..."
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold text-xs outline-none focus:border-brand-500 resize-none"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-3 pt-4 border-t">
                  <button
                    type="button"
                    onClick={() => { setShowEditPurchaseModal(false); setEditingPurchase(null); }}
                    className="px-4 py-2 hover:bg-slate-50 text-slate-500 rounded-xl font-bold text-xs"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={savingEdit}
                    className="px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-xl font-bold text-xs flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {savingEdit && <Loader2 className="w-3 h-3 animate-spin" />}
                    Guardar Cambios
                  </button>
                </div>
              </form>
            </div>
          )}

        </div>
      )}

      {/* Modal Edit Goods Reception */}
      {showEditReceptionModal && editingReception && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm overflow-y-auto">
          <form role="dialog" aria-modal="true" aria-labelledby="edit-receipt-form-title" data-shortcut-submit onSubmit={handleSaveEditReception} className="bg-white rounded-3xl w-full max-w-6xl max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden shadow-2xl animate-in zoom-in-95 duration-150">
            <div className="flex shrink-0 justify-between items-center gap-3 border-b px-5 py-4 bg-amber-50/40">
              <div>
                <h3 id="edit-receipt-form-title" className="text-lg font-black text-slate-900">Editar Recepción / Remito</h3>
                <p className="text-xs text-slate-500">
                  Proveedor: <strong className="text-slate-800">{editingReception.supplier?.name || '—'}</strong> · OCs vinculadas: <strong className="text-slate-800">{receptionOrderCodes(editingReception)}</strong>
                </p>
              </div>
              <button
                type="button"
                disabled={savingEditReception}
                onClick={() => { setShowEditReceptionModal(false); setEditingReception(null); }}
                className="p-2 hover:bg-slate-100 rounded-full text-slate-400 hover:text-slate-600 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="min-h-0 overflow-y-auto px-5 py-4 space-y-4">
              <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 px-4 py-3 text-xs text-indigo-950 flex items-start gap-2.5">
                <Info className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Corrección segura de recepción</p>
                  <p className="text-indigo-800 mt-0.5">
                    Al guardar, el sistema recalcula automáticamente las cantidades recibidas y el estado de las OCs vinculadas (por ejemplo, vuelve de <strong>Cumplido</strong> a <strong>Parcial</strong> o <strong>Pendiente</strong>), ajusta la deuda en cuenta corriente, actualiza el stock físico (si aplica) y sincroniza la planilla espejo.
                  </p>
                </div>
              </div>

              {editRecError && (
                <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-800 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                  <span>{editRecError}</span>
                </div>
              )}

              {loadingEditReception ? (
                <div className="p-12 text-center">
                  <Loader2 className="w-8 h-8 animate-spin mx-auto text-slate-400" />
                  <p className="text-xs text-slate-400 mt-2 font-bold">Cargando artículos de la recepción...</p>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <div className="space-y-1">
                      <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Nro de Remito</label>
                      <input
                        type="text"
                        placeholder="Ej. R-0001-00001234"
                        value={editRecSlip}
                        onChange={e => setEditRecSlip(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border bg-slate-50 font-bold text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Fecha de Recepción</label>
                      <ErpDateInput
                        required
                        aria-label="Fecha de recepción"
                        value={editRecDate}
                        onChange={e => setEditRecDate(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border bg-slate-50 font-bold text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Moneda</label>
                      <select
                        value={editRecCurrency}
                        onChange={e => setEditRecCurrency(e.target.value === 'USD' ? 'USD' : 'ARS')}
                        className="w-full px-3 py-2 rounded-xl border bg-slate-50 font-bold text-xs"
                      >
                        <option value="ARS">ARS ($)</option>
                        <option value="USD">USD (US$)</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Motivo de la corrección</label>
                      <input
                        type="text"
                        placeholder="Ej. Llegaron menos unidades de termotanques"
                        value={editRecReason}
                        onChange={e => setEditRecReason(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border bg-amber-50/50 border-amber-200 font-bold text-xs"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Observaciones del Remito</label>
                    <input
                      type="text"
                      placeholder="Observaciones..."
                      value={editRecNotes}
                      onChange={e => setEditRecNotes(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border bg-slate-50 font-bold text-xs"
                    />
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="flex items-center justify-between p-3 bg-slate-50 border border-slate-200/80 rounded-2xl gap-3">
                      <div className="flex items-start gap-2.5">
                        <input
                          type="checkbox"
                          id="editRecUpdateStockCheck"
                          checked={editRecUpdateStock}
                          onChange={(e) => setEditRecUpdateStock(e.target.checked)}
                          className="w-4 h-4 mt-0.5 rounded text-brand-600 focus:ring-brand-500 border-slate-300 cursor-pointer"
                        />
                        <label htmlFor="editRecUpdateStockCheck" className="text-xs font-bold text-slate-800 cursor-pointer select-none">
                          Sumar al stock físico
                          <span className="block text-[11px] text-slate-500 font-normal mt-0.5">
                            {editRecUpdateStock ? "Se ajusta el movimiento de stock con las cantidades corregidas." : "Sin impacto en stock físico."}
                          </span>
                        </label>
                      </div>
                      <span className={`text-[10px] font-black px-2.5 py-1 rounded-full border shrink-0 ${editRecUpdateStock ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-700 border-amber-200'}`}>
                        {editRecUpdateStock ? 'Afecta Stock' : 'Sin Stock'}
                      </span>
                    </div>

                    {editRecItems.some(i => i.poItemId) && (
                      <div className="flex items-center justify-between p-3 bg-amber-50/60 border border-amber-200/80 rounded-2xl gap-3">
                        <div className="flex items-start gap-2.5">
                          <input
                            type="checkbox"
                            id="editRecAlignPOCheck"
                            checked={editRecAlignPO}
                            onChange={(e) => setEditRecAlignPO(e.target.checked)}
                            className="w-4 h-4 mt-0.5 rounded text-amber-600 focus:ring-amber-500 border-amber-300 cursor-pointer"
                          />
                          <label htmlFor="editRecAlignPOCheck" className="text-xs font-bold text-amber-950 cursor-pointer select-none">
                            Cerrar saldos pendientes de las OCs
                            <span className="block text-[11px] text-amber-800 font-normal mt-0.5">
                              Dejalo desmarcado para que lo faltante quede pendiente de entrega.
                            </span>
                          </label>
                        </div>
                        <span className={`text-[10px] font-black px-2.5 py-1 rounded-full border shrink-0 ${editRecAlignPO ? 'bg-amber-100 text-amber-900 border-amber-300' : 'bg-slate-100 text-slate-500 border-slate-200'}`}>
                          {editRecAlignPO ? 'Cierra OC' : 'Deja Pendiente'}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between p-3 bg-violet-50/70 border border-violet-200 rounded-2xl gap-3">
                    <div className="flex items-start gap-2.5">
                      <input
                        type="checkbox"
                        id="editRecScrapExchangeCheck"
                        checked={editRecScrapExchange}
                        onChange={(e) => setEditRecScrapExchange(e.target.checked)}
                        className="w-4 h-4 mt-0.5 rounded text-violet-600 focus:ring-violet-500 border-violet-300 cursor-pointer"
                      />
                      <label htmlFor="editRecScrapExchangeCheck" className="text-xs font-bold text-violet-950 cursor-pointer select-none">
                        Mercadería por canje / entrega de scrap (pendiente Nota de Crédito en Tesorería)
                        <span className="block text-[11px] text-violet-800 font-normal mt-0.5">
                          Cargá los artículos a su valor real; Tesorería verá un pendiente para cargar la Nota de Crédito y reflejar el recupero en el EERR.
                        </span>
                      </label>
                    </div>
                    <span className={`text-[10px] font-black px-2.5 py-1 rounded-full border shrink-0 ${editRecScrapExchange ? 'bg-violet-100 text-violet-900 border-violet-300' : 'bg-white text-slate-500 border-slate-200'}`}>
                      {editRecScrapExchange ? 'Canje Scrap · Pendiente NC' : 'Compra Habitual'}
                    </span>
                  </div>

                  <div className="border-t pt-4 space-y-3">
                    <div className="flex flex-wrap justify-between items-center gap-2">
                      <div>
                        <h4 className="text-xs font-black text-slate-800">Artículos Recibidos</h4>
                        <p className="text-[11px] text-slate-500">Modificá las cantidades efectivamente recibidas, quitá artículos que no llegaron o agregá uno distinto.</p>
                      </div>
                      <select
                        aria-label="Agregar artículo distinto"
                        value=""
                        onChange={(e) => {
                          const prod = products.find(p => p.id === e.target.value);
                          if (!prod) return;
                          setEditRecItems(prev => [...prev, {
                            id: null,
                            poItemId: null,
                            poId: null,
                            ocCode: null,
                            productId: prod.id,
                            productName: prod.name,
                            sku: prod.sku || '',
                            quantityOrdered: 0,
                            quantityReceivedPrior: 0,
                            quantityReceivedNew: 1,
                            unitCost: Number(prod.unified_cost) > 0 ? Number(prod.unified_cost) : Number(prod.cost_price || 0),
                          }]);
                        }}
                        className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 max-w-xs"
                      >
                        <option value="">+ Agregar artículo distinto (sin OC)...</option>
                        {products.map(p => (
                          <option key={p.id} value={p.id}>{p.name} {p.sku ? `(${p.sku})` : ''}</option>
                        ))}
                      </select>
                    </div>

                    <SupplierReceiptItems
                      items={editRecItems}
                      onChange={setEditRecItems}
                      formatPrice={formatPrice}
                      supplierName={editingReception?.supplier?.name || suppliers.find(s => s.id === editingReception?.supplier_id)?.name || ''}
                    />
                  </div>
                </>
              )}
            </div>

            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t bg-slate-50 px-5 py-3.5">
              <div className="text-xs font-bold text-slate-600">
                Total recepción corregida:{' '}
                <span className="text-base font-black text-slate-900">
                  {editRecCurrency} {formatPrice(editRecItems.reduce((sum, i) => sum + (Number(i.quantityReceivedNew) || 0) * (Number(i.unitCost) || 0), 0))}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={savingEditReception}
                  onClick={() => { setShowEditReceptionModal(false); setEditingReception(null); }}
                  className="rounded-xl text-xs font-bold"
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  disabled={savingEditReception || loadingEditReception || !editRecItems.some(i => i.quantityReceivedNew > 0)}
                  className="rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black px-5 gap-1.5"
                >
                  {savingEditReception ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  {savingEditReception ? 'Guardando corrección...' : 'Guardar corrección de recepción'}
                </Button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Modal New Goods Reception */}
      {showNewReceptionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm overflow-y-auto">
          <form role="dialog" aria-modal="true" aria-labelledby="receipt-form-title" data-shortcut-submit onSubmit={handleSaveReception} className="bg-white rounded-3xl w-full max-w-6xl max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden shadow-2xl animate-in zoom-in-95 duration-150">
            <div className="flex shrink-0 justify-between items-center gap-3 border-b px-5 py-4">
              <div>
                <h3 id="receipt-form-title" className="text-lg font-black text-slate-900">Registrar Recepción de Mercadería</h3>
                <p className="text-xs text-slate-400">Un envío, un remito y una deuda. Podés incluir varias OCs del mismo proveedor.</p>
              </div>
              <button type="button" disabled={savingReception} onClick={handleCloseReception} className="p-2 hover:bg-slate-100 rounded-full text-slate-400 hover:text-slate-600 transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="min-h-0 overflow-y-auto px-5 py-4 space-y-4">
            <fieldset disabled={savingReception || receptionRecorded || receptionOrdersLoading} className="min-w-0 space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <label className="text-xs font-bold text-slate-500">Fecha de recepción
                <PlanningDateInput key={receptionDate} label="Fecha de recepción" required value={receptionDate} onChange={setReceptionDate} className="w-full" />
              </label>
              <label className="text-xs font-bold text-slate-500">Moneda de la deuda
                <select value={receptionCurrency} onChange={e => setReceptionCurrency(e.target.value as 'ARS' | 'USD')} className="w-full border rounded-lg p-2 mt-1"><option value="ARS">Pesos (ARS)</option><option value="USD">Dólares (USD)</option></select>
              </label>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-1 relative">
                <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Proveedor *</label>
                <div className="relative">
                  <input
                    type="text"
                    placeholder="Buscar proveedor..."
                    required={!receptionSupplierId}
                    value={modalSupplierSearchText}
                    onFocus={() => setIsModalSupplierDropdownOpen(true)}
                    onChange={e => {
                      setModalSupplierSearchText(e.target.value);
                      setIsModalSupplierDropdownOpen(true);
                      if (e.target.value === "") {
                        setReceptionSupplierId("");
                        setReceptionPOIds([]);
                        setModalOCSearchText("");
                        setReceptionItems([]);
                      }
                    }}
                    className="w-full px-4 py-2.5 rounded-xl border bg-slate-50 font-bold text-xs outline-none focus:border-brand-500"
                  />
                  {modalSupplierSearchText && (
                    <button
                      type="button"
                      onClick={() => {
                        setModalSupplierSearchText("");
                        setReceptionSupplierId("");
                        setReceptionPOIds([]);
                        setModalOCSearchText("");
                        setReceptionItems([]);
                        setIsModalSupplierDropdownOpen(false);
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {isModalSupplierDropdownOpen && (
                  <>
                    <div 
                      className="fixed inset-0 z-10" 
                      onClick={() => setIsModalSupplierDropdownOpen(false)} 
                    />
                    <div className="absolute left-0 right-0 mt-1 max-h-60 overflow-y-auto bg-white border border-slate-200 rounded-lg shadow-lg z-20 py-1 divide-y divide-slate-50">
                      {suppliers
                        .filter(s => s.name.toLowerCase().includes(modalSupplierSearchText.toLowerCase()))
                        .map(s => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => handleSelectSupplierInModal(s.id, s.name)}
                            className="w-full text-left px-3 py-2 text-xs font-semibold hover:bg-slate-50 text-slate-700 hover:text-brand-600 transition-colors"
                          >
                            {s.name}
                          </button>
                        ))}
                      {suppliers.filter(s => s.name.toLowerCase().includes(modalSupplierSearchText.toLowerCase())).length === 0 && (
                        <div className="px-3 py-2 text-xs text-slate-400 italic">
                          No se encontraron proveedores
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Nro de Remito del Proveedor</label>
                <input
                  type="text"
                  placeholder="Ej. RT-0001-00004567"
                  value={receptionSlipNumber}
                  onChange={e => setReceptionSlipNumber(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border bg-slate-50 font-bold text-xs"
                />
              </div>

              <div className="space-y-1 relative">
                <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Órdenes de compra del envío</label>
                <div className="relative">
                  <input
                    type="text"
                    placeholder={receptionSupplierId ? "Agregar OC al envío..." : "Seleccioná un proveedor..."}
                    disabled={!receptionSupplierId}
                    value={modalOCSearchText}
                    onFocus={() => setIsModalOCDropdownOpen(true)}
                    onChange={e => {
                      setModalOCSearchText(e.target.value);
                      setIsModalOCDropdownOpen(true);
                    }}
                    className="w-full px-4 py-2.5 rounded-xl border bg-slate-50 font-bold text-xs outline-none focus:border-brand-500 disabled:opacity-50"
                  />
                  {modalOCSearchText && (
                    <button
                      type="button"
                      onClick={() => {
                        handleSelectOCInModal("", "");
                        setIsModalOCDropdownOpen(false);
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  {receptionPOIds.map(id => {
                    const po = purchaseOrders.find(order => order.id === id);
                    return <span key={id} className="inline-flex items-center gap-1 rounded-lg border border-brand-200 bg-brand-50 px-2 py-1 text-[11px] font-bold text-brand-700">
                      {po?.oc_code || id}
                      <button type="button" aria-label={'Quitar OC ' + po?.oc_code} onClick={() => void handleSelectOCInModal(id, po?.oc_code || '')}><X className="w-3.5 h-3.5" /></button>
                    </span>;
                  })}
                </div>
                {receptionOrdersLoading && <p className="text-xs text-slate-500">Cargando artículos…</p>}

                {isModalOCDropdownOpen && receptionSupplierId && (
                  <>
                    <div 
                      className="fixed inset-0 z-10" 
                      onClick={() => setIsModalOCDropdownOpen(false)} 
                    />
                    <div className="absolute left-0 right-0 mt-1 max-h-60 overflow-y-auto bg-white border border-slate-200 rounded-lg shadow-lg z-20 py-1 divide-y divide-slate-50">
                      {/* Option for Sin OC */}
                      <button
                        type="button"
                        onClick={() => handleSelectOCInModal("", "")}
                        className="w-full text-left px-3 py-2 text-xs font-black text-brand-600 hover:bg-slate-50 transition-colors"
                      >
                        Quitar todas las OCs (recepción sin OC)
                      </button>
                      {(() => {
                        const filteredOCs = purchaseOrders
                          .filter(po => po.supplier_id === receptionSupplierId && po.status !== 'Cumplido' && po.status !== 'Cancelado')
                          .filter(po => {
                            if (!modalOCSearchText) return true;
                            return po.oc_code.toLowerCase().includes(modalOCSearchText.toLowerCase());
                          });

                        return (
                          <>
                            {filteredOCs.map(po => (
                              <button
                                key={po.id}
                                type="button"
                                onClick={() => handleSelectOCInModal(po.id, po.oc_code)}
                                aria-pressed={receptionPOIds.includes(po.id)}
                                className="w-full text-left px-3 py-2 text-xs font-semibold hover:bg-slate-50 text-slate-700 hover:text-brand-600 transition-colors"
                              >
                                {receptionPOIds.includes(po.id) ? "✓ " : "+ "}{po.oc_code} (Monto: {formatPoAmount(po.total_amount,po.currency)})
                              </button>
                            ))}
                            {filteredOCs.length === 0 && (
                              <div className="px-3 py-2 text-xs text-slate-400 italic">
                                No se encontraron OCs pendientes para este proveedor
                              </div>
                            )}
                          </>
                        );
                      })()}
                    </div>
                  </>
                )}
              </div>

              <div className="md:col-span-3 space-y-1">
                <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Observaciones</label>
                <input
                  type="text"
                  placeholder="Ej. Ingreso de materiales especiales de fábrica..."
                  value={receptionNotes}
                  onChange={e => setReceptionNotes(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border bg-slate-50 font-bold text-xs"
                />
              </div>
            </div>

            {/* Switch / Checkbox de Impacto en Stock */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between p-3.5 bg-slate-50 border border-slate-200/80 rounded-2xl gap-3">
              <div className="flex items-start sm:items-center gap-3">
                <input
                  type="checkbox"
                  id="updateStockCheck"
                  checked={receptionUpdateStock}
                  onChange={(e) => setReceptionUpdateStock(e.target.checked)}
                  className="w-4 h-4 mt-0.5 sm:mt-0 rounded text-brand-600 focus:ring-brand-500 border-slate-300 cursor-pointer"
                />
                <label htmlFor="updateStockCheck" className="text-xs font-bold text-slate-800 cursor-pointer select-none">
                  Sumar al stock físico
                  <span className="block text-[11px] text-slate-500 font-normal mt-0.5">
                    {receptionUpdateStock 
                      ? "✅ Se sumará la cantidad recibida al stock físico de cada producto." 
                      : "No modifica el stock físico."}
                  </span>
                </label>
              </div>
              <span className={`text-[10px] font-black px-2.5 py-1 rounded-full border shrink-0 ${
                receptionUpdateStock ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-700 border-amber-200'
              }`}>
                {receptionUpdateStock ? 'Afecta Stock' : 'Sin Tocar Stock'}
              </span>
            </div>

            {/* Switch / Checkbox de Alinear OC con lo recibido */}
            {receptionPOIds.length > 0 && (
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between p-3.5 bg-amber-50/60 border border-amber-200/80 rounded-2xl gap-3">
                <div className="flex items-start sm:items-center gap-3">
                  <input
                    type="checkbox"
                    id="alignPOCheck"
                    checked={receptionAlignPO}
                    onChange={(e) => setReceptionAlignPO(e.target.checked)}
                    className="w-4 h-4 mt-0.5 sm:mt-0 rounded text-amber-600 focus:ring-amber-500 border-amber-300 cursor-pointer"
                  />
                  <label htmlFor="alignPOCheck" className="text-xs font-bold text-amber-950 cursor-pointer select-none">
                    Cerrar los saldos pendientes de las OCs seleccionadas
                    <span className="block text-[11px] text-amber-800 font-normal mt-0.5">
                      Usar si el proveedor no enviará el resto de ninguna de las OCs seleccionadas.
                    </span>
                  </label>
                </div>
                <span className={`text-[10px] font-black px-2.5 py-1 rounded-full border shrink-0 ${
                  receptionAlignPO ? 'bg-amber-100 text-amber-900 border-amber-300' : 'bg-slate-100 text-slate-500 border-slate-200'
                }`}>
                  {receptionAlignPO ? 'Alinea y Cierra OC' : 'Mantiene Saldo Pendiente'}
                </span>
              </div>
            )}

            {/* Switch / Checkbox de Canje por Scrap */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between p-3.5 bg-violet-50/70 border border-violet-200 rounded-2xl gap-3">
              <div className="flex items-start sm:items-center gap-3">
                <input
                  type="checkbox"
                  id="scrapExchangeCheck"
                  checked={receptionScrapExchange}
                  onChange={(e) => setReceptionScrapExchange(e.target.checked)}
                  className="w-4 h-4 mt-0.5 sm:mt-0 rounded text-violet-600 focus:ring-violet-500 border-violet-300 cursor-pointer"
                />
                <label htmlFor="scrapExchangeCheck" className="text-xs font-bold text-violet-950 cursor-pointer select-none">
                  Mercadería por canje / entrega de scrap (pendiente Nota de Crédito en Tesorería)
                  <span className="block text-[11px] text-violet-800 font-normal mt-0.5">
                    Cargá los artículos a su valor real. Tesorería / Administración verá un pendiente para emitir la Nota de Crédito e imputar el recupero de scrap en el EERR.
                  </span>
                </label>
              </div>
              <span className={`text-[10px] font-black px-2.5 py-1 rounded-full border shrink-0 ${
                receptionScrapExchange ? 'bg-violet-100 text-violet-900 border-violet-300' : 'bg-white text-slate-500 border-slate-200'
              }`}>
                {receptionScrapExchange ? 'Canje Scrap · Pendiente NC' : 'Compra Habitual'}
              </span>
            </div>

            <div className="border-t pt-4 space-y-4">
              <div className="flex justify-between items-center">
                <h4 className="text-xs font-black text-slate-800">Artículos Recibidos</h4>
                {receptionSupplierId && (
                  <Button
                    type="button"
                    onClick={() => {
                      // Allow adding custom item in-situ
                      const prodSelect = document.createElement("select");
                      prodSelect.className = "w-full p-2 border text-xs my-2 rounded-xl bg-white font-bold";
                      prodSelect.innerHTML = `<option value="">-- Seleccionar Producto del Catálogo --</option>` +
                        products.map(p => `<option value="${p.id}">${p.name} (${p.sku || ''})</option>`).join('');

                      const container = document.createElement("div");
                      container.className = "fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm";
                      
                      const inner = document.createElement("div");
                      inner.className = "bg-white p-6 rounded-2xl w-full max-w-md space-y-4 shadow-xl";
                      inner.innerHTML = `<h3 className="font-black text-sm text-slate-900">Agregar Ítem No Pedido (In-Situ)</h3>`;
                      inner.appendChild(prodSelect);
                      
                      const actions = document.createElement("div");
                      actions.className = "flex justify-end gap-2 border-t pt-3";
                      
                      const btnCancel = document.createElement("button");
                      btnCancel.className = "px-3 py-1.5 border rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-100";
                      btnCancel.textContent = "Cancelar";
                      btnCancel.onclick = () => document.body.removeChild(container);
                      
                      const btnAdd = document.createElement("button");
                      btnAdd.className = "px-4 py-1.5 bg-brand-600 text-white rounded-lg text-xs font-bold hover:bg-brand-700";
                      btnAdd.textContent = "Agregar";
                      btnAdd.onclick = () => {
                        const val = prodSelect.value;
                        if (val) {
                          const p = products.find(prod => prod.id === val);
                          if (p) {
                            const exists = receptionItems.some(i => i.productId === p.id);
                            if (exists) {
                              alert("El producto ya se encuentra en la recepción.");
                              return;
                            }
                            setReceptionItems([...receptionItems, {
                              poItemId: null,
                              productId: p.id,
                              productName: p.name,
                              sku: p.sku,
                              quantityOrdered: 0,
                              quantityReceivedPrior: 0,
                              quantityReceivedNew: 1,
                              unitCost: Number(p.price) || 0
                            }]);
                            document.body.removeChild(container);
                          }
                        }
                      };

                      actions.appendChild(btnCancel);
                      actions.appendChild(btnAdd);
                      inner.appendChild(actions);
                      container.appendChild(inner);
                      document.body.appendChild(container);
                    }}
                    className="py-1 px-2.5 rounded-lg text-[10px] font-black bg-slate-100 hover:bg-slate-200 text-slate-700 border"
                  >
                    <Plus className="w-3 h-3 mr-1" /> Agregar Ítem No Pedido (In-Situ)
                  </Button>
                )}
              </div>

              <SupplierReceiptItems
                items={receptionItems}
                onChange={setReceptionItems}
                formatPrice={formatPrice}
                supplierName={suppliers.find(s => s.id === receptionSupplierId)?.name || ''}
              />

              <div className="flex justify-between items-center bg-slate-50 p-4 rounded-2xl border border-slate-100 font-black">
                <span className="text-slate-600 text-xs">Monto Total de Remito:</span>
                <span className="text-slate-900 text-sm">
                  {formatPrice(receptionItems.reduce((acc, i) => acc + (i.quantityReceivedNew * i.unitCost), 0))}
                </span>
              </div>
            </div>

            </fieldset>
            <section className="space-y-2 rounded-xl border p-3 text-xs">
              <label className="block font-bold" htmlFor="receiptFiles">Comprobante / remito del proveedor</label>
              <button type="button" disabled={savingReception} onClick={() => document.getElementById("receiptFiles")?.click()} className={`inline-flex items-center gap-2 rounded-xl border border-brand-200 bg-brand-50 px-4 py-2.5 font-bold text-brand-700 hover:bg-brand-100 cursor-pointer ${savingReception ? 'opacity-50 pointer-events-none' : ''}`}>
                <Plus className="w-4 h-4" /> Adjuntar comprobante / remito
              </button>
              <input id="receiptFiles" aria-label="Adjuntar comprobante / remito" type="file" multiple disabled={savingReception} accept="image/jpeg,image/png,image/webp,image/gif,.pdf,.doc,.docx" className="hidden" onChange={e => {setReceptionFiles(Array.from(e.target.files || [])); e.target.value = '';}} />
              <p className="text-slate-500">Imágenes, PDF o Word; hasta 5 archivos de 10 MB.</p>
              {receptionFiles.map((file, index) => <div key={index} className="flex items-center justify-between gap-2">
                <span className="truncate">{file.name}</span>
                <button type="button" disabled={savingReception} aria-label={'Quitar ' + file.name} onClick={() => setReceptionFiles(receptionFiles.filter((_, i) => i !== index))} className="text-red-600"><X className="w-4 h-4" /></button>
              </div>)}
              {receptionRecorded && <p role="status" className="text-amber-700">Recepción y deuda guardadas. Reintentá los adjuntos o cerrá el formulario.</p>}
            </section>
            </div>
            <div className="flex shrink-0 justify-end gap-3 border-t px-5 py-3">
              <Button type="button" disabled={savingReception} onClick={handleCloseReception} className="bg-slate-100 text-slate-600 hover:bg-slate-200 py-2.5 px-4 rounded-xl">
                {receptionRecorded ? "Cerrar" : "Cancelar"}
              </Button>
              <Button type="submit" disabled={savingReception || receptionOrdersLoading} className="bg-brand-600 hover:bg-brand-700 py-2.5 px-6 rounded-xl text-white">
                <Check className="w-4 h-4 mr-1.5" /> {savingReception ? "Guardando…" : receptionRecorded ? "Reintentar adjuntos" : "Confirmar recepción y deuda"}
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* SUBTAB: PURCHASE CALCULATOR */}
      {activeSubTab === 'purchase_calculator' && (
        <div className="space-y-4">
          {/* Selector de Pestaña: Radar Global vs Simulador por Proveedor Individual */}
          {(() => {
            const actionableRadarCount = radarItems.filter(it => it.quantitySuggested > 0 || it.urgencyLevel === 'critical_shortage').length;
            const criticalRadarCount = radarItems.filter(it => it.urgencyLevel === 'critical_shortage').length;
            const selectedSupplierObj = suppliers.find(s => s.id === calcSupplierId);

            return (
              <div className="bg-white p-2 rounded-2xl border border-slate-200/80 shadow-sm grid grid-cols-1 md:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setAssistantViewMode('global_radar')}
                  className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-left transition-all cursor-pointer ${
                    assistantViewMode === 'global_radar'
                      ? 'bg-slate-900 text-white border-slate-900 shadow-md'
                      : 'bg-slate-50/70 hover:bg-slate-100 text-slate-700 border-slate-200/80'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        assistantViewMode === 'global_radar'
                          ? 'bg-brand-500/20 text-brand-300 border border-brand-400/30'
                          : 'bg-white text-brand-600 border border-slate-200'
                      }`}
                    >
                      <Sparkles className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-black text-xs sm:text-sm truncate">
                          1. Radar Global (Multiproveedor)
                        </span>
                      </div>
                      <p
                        className={`text-[11px] truncate ${
                          assistantViewMode === 'global_radar' ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        Panorama general de urgencias, pendientes de entrega y sugerencias agrupadas por proveedor
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {criticalRadarCount > 0 && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-500 text-white">
                        {criticalRadarCount} urg.
                      </span>
                    )}
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-black ${
                        assistantViewMode === 'global_radar'
                          ? 'bg-white/15 text-white'
                          : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {actionableRadarCount} sug.
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setAssistantViewMode('supplier_simulator')}
                  className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-left transition-all cursor-pointer ${
                    assistantViewMode === 'supplier_simulator'
                      ? 'bg-brand-600 text-white border-brand-600 shadow-md'
                      : 'bg-slate-50/70 hover:bg-slate-100 text-slate-700 border-slate-200/80'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        assistantViewMode === 'supplier_simulator'
                          ? 'bg-white/20 text-white border border-white/30'
                          : 'bg-white text-slate-700 border border-slate-200'
                      }`}
                    >
                      <Settings className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-black text-xs sm:text-sm truncate">
                          2. Simulador por Proveedor (Individual)
                        </span>
                      </div>
                      <p
                        className={`text-[11px] truncate ${
                          assistantViewMode === 'supplier_simulator' ? 'text-brand-100' : 'text-slate-500'
                        }`}
                      >
                        Ajustar días a cubrir, ventana 7/15/30d, presupuesto o escalonar entregas de un proveedor
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-black ${
                        assistantViewMode === 'supplier_simulator'
                          ? 'bg-white text-brand-700'
                          : selectedSupplierObj
                          ? 'bg-brand-50 text-brand-700 border border-brand-200'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {selectedSupplierObj ? selectedSupplierObj.name : 'Elegir proveedor'}
                    </span>
                  </div>
                </button>
              </div>
            );
          })()}

          {/* ================================================================= */}
          {/* MODULE 1: RADAR GLOBAL DE SUGERENCIAS DE COMPRA (MULTIPROVEEDOR) */}
          {/* ================================================================= */}
          {assistantViewMode === 'global_radar' && (() => {
            const excludedSet = new Set(radarConfig.excludedSupplierIds || []);
            const activeSuppliersCount = Math.max(0, suppliers.length - excludedSet.size);
            const actionableItems = radarItems.filter(it => it.quantitySuggested > 0 || it.urgencyLevel === 'critical_shortage');
            const criticalShortageItems = actionableItems.filter(it => it.urgencyLevel === 'critical_shortage');
            const belowRopItems = actionableItems.filter(it => it.urgencyLevel === 'below_rop');
            const scheduledItems = actionableItems.filter(it => it.urgencyLevel === 'scheduled_replenishment');

            // Build summary per supplier across actionable items (respecting urgency filter & search, before supplier filter)
            const baseFilteredItems = actionableItems.filter(it => {
              if (radarUrgencyFilter !== 'all_actionable' && it.urgencyLevel !== radarUrgencyFilter) return false;
              if (radarSearchTerm.trim()) {
                const q = radarSearchTerm.toLowerCase();
                const matchName = (it.name || '').toLowerCase().includes(q);
                const matchSku = (it.sku || '').toLowerCase().includes(q);
                const matchSup = (it.supplierName || '').toLowerCase().includes(q);
                if (!matchName && !matchSku && !matchSup) return false;
              }
              return true;
            });

            const supplierSummariesMap = new Map<
              string,
              {
                supplierId: string;
                supplierName: string;
                itemsCount: number;
                unitsCount: number;
                totalCost: number;
                hasCritical: boolean;
                maxPriority: number;
              }
            >();

            for (const it of baseFilteredItems) {
              const key = it.supplierId || '__UNASSIGNED__';
              const sName = it.supplierName || 'Sin proveedor asignado';
              const prev = supplierSummariesMap.get(key) || {
                supplierId: it.supplierId || '',
                supplierName: sName,
                itemsCount: 0,
                unitsCount: 0,
                totalCost: 0,
                hasCritical: false,
                maxPriority: 0,
              };
              prev.itemsCount += 1;
              prev.unitsCount += it.quantitySuggested || 0;
              prev.totalCost += it.subtotal || 0;
              if (it.urgencyLevel === 'critical_shortage') prev.hasCritical = true;
              if (it.priorityScore > prev.maxPriority) prev.maxPriority = it.priorityScore;
              supplierSummariesMap.set(key, prev);
            }

            const supplierSummaries = Array.from(supplierSummariesMap.values()).sort((a, b) => {
              if (a.hasCritical !== b.hasCritical) return a.hasCritical ? -1 : 1;
              if (b.maxPriority !== a.maxPriority) return b.maxPriority - a.maxPriority;
              return a.supplierName.localeCompare(b.supplierName, 'es');
            });

            const filteredRadarItems = baseFilteredItems.filter(it => {
              if (radarSelectedSupplierId !== 'ALL') {
                const key = it.supplierId || '__UNASSIGNED__';
                if (key !== radarSelectedSupplierId) return false;
              }
              return true;
            });

            const totalSuggestedCost = filteredRadarItems.reduce((acc, it) => acc + (it.subtotal || 0), 0);
            const totalSuggestedUnits = filteredRadarItems.reduce((acc, it) => acc + (it.quantitySuggested || 0), 0);
            const involvedSuppliersCount = new Set(filteredRadarItems.filter(i => i.quantitySuggested > 0 && i.supplierId).map(i => i.supplierId)).size;

            // Group items by supplier for grouped rendering
            const groupedBySupplier: Array<{
              key: string;
              supplierId: string;
              supplierName: string;
              items: ReplenishmentItemResult[];
              totalUnits: number;
              totalCost: number;
              hasCritical: boolean;
            }> = [];

            if (radarGroupBySupplier) {
              const map = new Map<string, ReplenishmentItemResult[]>();
              for (const it of filteredRadarItems) {
                const k = it.supplierId || '__UNASSIGNED__';
                if (!map.has(k)) map.set(k, []);
                map.get(k)!.push(it);
              }
              for (const [k, grpItems] of map.entries()) {
                grpItems.sort((a, b) => b.priorityScore - a.priorityScore || b.subtotal - a.subtotal);
                groupedBySupplier.push({
                  key: k,
                  supplierId: grpItems[0]?.supplierId || '',
                  supplierName: grpItems[0]?.supplierName || 'Sin proveedor asignado',
                  items: grpItems,
                  totalUnits: grpItems.reduce((acc, i) => acc + (i.quantitySuggested || 0), 0),
                  totalCost: grpItems.reduce((acc, i) => acc + (i.subtotal || 0), 0),
                  hasCritical: grpItems.some(i => i.urgencyLevel === 'critical_shortage'),
                });
              }
              groupedBySupplier.sort((a, b) => {
                if (a.hasCritical !== b.hasCritical) return a.hasCritical ? -1 : 1;
                return a.supplierName.localeCompare(b.supplierName, 'es');
              });
            }

            return (
              <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm overflow-hidden">
                {/* Compact Header bar */}
                <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 text-white px-4 py-3 sm:px-5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-brand-500/20 border border-brand-400/30 flex items-center justify-center shrink-0">
                      <Sparkles className="w-4 h-4 text-brand-300" />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-black text-white text-sm">
                        Radar Global de Sugerencias de Compra
                      </h3>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                        7/15/30d + Pendientes
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowRadarSupplierModal(true)}
                      className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[11px] font-black text-slate-100 flex items-center gap-1.5 transition-all cursor-pointer"
                      title="Elegir qué proveedores incluir en las sugerencias automáticas"
                    >
                      <Settings className="w-3.5 h-3.5 text-brand-400" />
                      <span>Proveedores ({activeSuppliersCount}/{suppliers.length})</span>
                    </button>

                    <button
                      type="button"
                      disabled={radarLoading}
                      onClick={() => void handleLoadGlobalRadar()}
                      className="px-3 py-1.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-[11px] font-black text-white flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${radarLoading ? 'animate-spin' : ''}`} />
                      {radarLoading ? 'Analizando...' : 'Actualizar'}
                    </button>

                    <button
                      type="button"
                      onClick={() => setIsRadarCollapsed(!isRadarCollapsed)}
                      className="p-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer"
                      title={isRadarCollapsed ? 'Expandir Radar' : 'Contraer Radar'}
                    >
                      <ChevronDown className={`w-4 h-4 transition-transform ${isRadarCollapsed ? '-rotate-90' : ''}`} />
                    </button>
                  </div>
                </div>

                {!isRadarCollapsed && (
                  <div className="p-4 sm:p-5 space-y-3.5">
                    {/* Quick parameters bar (with manual intermediate days input) */}
                    <div className="flex flex-wrap items-center justify-between gap-2.5 bg-slate-50 px-3.5 py-2.5 rounded-2xl border border-slate-200/70">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <div className="flex items-center gap-1.5 bg-white px-2.5 py-1 rounded-xl border border-slate-200">
                          <label className="text-[10px] font-black uppercase text-slate-500 tracking-wider">Cobertura Meta:</label>
                          <input
                            type="number"
                            min="1"
                            max="365"
                            value={radarTargetDaysInput}
                            onChange={e => {
                              const raw = e.target.value;
                              setRadarTargetDaysInput(raw);
                              const num = parseInt(raw, 10);
                              if (!Number.isNaN(num) && num >= 1 && num <= 365) {
                                handleApplyRadarTargetDays(num);
                              }
                            }}
                            onBlur={() => {
                              const num = parseInt(radarTargetDaysInput, 10);
                              handleApplyRadarTargetDays(Number.isNaN(num) ? (radarConfig.targetDays || 30) : num);
                            }}
                            onKeyDown={e => {
                              if (e.key === 'Enter') {
                                const num = parseInt(radarTargetDaysInput, 10);
                                handleApplyRadarTargetDays(Number.isNaN(num) ? (radarConfig.targetDays || 30) : num);
                              }
                            }}
                            className="w-14 px-1.5 py-0.5 rounded-lg border border-slate-200 bg-slate-50 font-black text-xs text-center text-slate-900 focus:border-brand-500 focus:bg-white outline-none"
                            title="Ingresá cualquier cantidad de días de cobertura (ej. 10, 12, 15, 20, 30)"
                          />
                          <span className="text-[11px] font-bold text-slate-500">días</span>
                          <div className="flex items-center gap-1 pl-1 border-l border-slate-200">
                            {[7, 15, 30].map(preset => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => handleApplyRadarTargetDays(preset)}
                                className={`px-1.5 py-0.5 rounded text-[10px] font-black cursor-pointer transition-colors ${
                                  Number(radarConfig.targetDays) === preset
                                    ? 'bg-brand-600 text-white'
                                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                }`}
                              >
                                {preset}d
                              </button>
                            ))}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            const nextCfg = { ...radarConfig, smoothOutliers: !radarConfig.smoothOutliers };
                            void handleSaveRadarConfig(nextCfg, false);
                          }}
                          className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-black flex items-center gap-1.5 transition-all cursor-pointer ${
                            radarConfig.smoothOutliers
                              ? 'bg-indigo-50 border-indigo-200 text-indigo-800'
                              : 'bg-amber-50 border-amber-300 text-amber-900'
                          }`}
                          title="Cuando está activo, si un producto tuvo un pedido aislado muy grande, atenúa el pico para no sobre-comprar"
                        >
                          <Scale className="w-3.5 h-3.5" />
                          {radarConfig.smoothOutliers ? 'Picos suavizados' : 'Picos al 100%'}
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            placeholder="Buscar producto o proveedor..."
                            value={radarSearchTerm}
                            onChange={e => setRadarSearchTerm(e.target.value)}
                            className="pl-7 pr-2.5 py-1 rounded-xl border border-slate-200 bg-white text-xs font-bold outline-none focus:border-brand-500 w-48"
                          />
                        </div>

                        <button
                          type="button"
                          onClick={() => setRadarGroupBySupplier(!radarGroupBySupplier)}
                          className={`px-2.5 py-1 rounded-xl border text-[11px] font-black transition-all cursor-pointer ${
                            radarGroupBySupplier
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {radarGroupBySupplier ? '📋 Agrupado por Proveedor' : '⚡ Lista por Urgencia'}
                        </button>
                      </div>
                    </div>

                    {/* Compact Urgency Filter & Total Bar */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setRadarUrgencyFilter(radarUrgencyFilter === 'critical_shortage' ? 'all_actionable' : 'critical_shortage')}
                        className={`text-left px-3 py-2.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-2 ${
                          radarUrgencyFilter === 'critical_shortage'
                            ? 'bg-rose-50 border-rose-400 ring-2 ring-rose-500/20'
                            : 'bg-rose-50/40 border-rose-200/80 hover:bg-rose-50'
                        }`}
                      >
                        <div>
                          <span className="text-[10px] font-black uppercase tracking-wider text-rose-700 block">
                            🔴 1. Urgentes / Pendientes
                          </span>
                          <span className="text-[11px] text-rose-800/80 font-bold">
                            {criticalShortageItems.reduce((a, b) => a + b.netShortageAfterTransit, 0)} u. faltantes
                          </span>
                        </div>
                        <span className="text-lg font-black text-rose-700 shrink-0">
                          {criticalShortageItems.length}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setRadarUrgencyFilter(radarUrgencyFilter === 'below_rop' ? 'all_actionable' : 'below_rop')}
                        className={`text-left px-3 py-2.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-2 ${
                          radarUrgencyFilter === 'below_rop'
                            ? 'bg-amber-50 border-amber-400 ring-2 ring-amber-500/20'
                            : 'bg-amber-50/40 border-amber-200/80 hover:bg-amber-50'
                        }`}
                      >
                        <div>
                          <span className="text-[10px] font-black uppercase tracking-wider text-amber-800 block">
                            🟠 2. Bajo Punto Pedido
                          </span>
                          <span className="text-[11px] text-amber-800/80 font-bold">
                            Pedir antes de quiebre
                          </span>
                        </div>
                        <span className="text-lg font-black text-amber-700 shrink-0">
                          {belowRopItems.length}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setRadarUrgencyFilter(radarUrgencyFilter === 'scheduled_replenishment' ? 'all_actionable' : 'scheduled_replenishment')}
                        className={`text-left px-3 py-2.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-2 ${
                          radarUrgencyFilter === 'scheduled_replenishment'
                            ? 'bg-brand-50 border-brand-400 ring-2 ring-brand-500/20'
                            : 'bg-slate-50/70 border-slate-200 hover:bg-slate-100/70'
                        }`}
                      >
                        <div>
                          <span className="text-[10px] font-black uppercase tracking-wider text-slate-600 block">
                            📈 3. Rotación ({radarConfig.targetDays}d)
                          </span>
                          <span className="text-[11px] text-slate-500 font-bold">
                            Reposición 7/15/30d
                          </span>
                        </div>
                        <span className="text-lg font-black text-slate-900 shrink-0">
                          {scheduledItems.length}
                        </span>
                      </button>

                      <div className="px-3 py-2 rounded-2xl bg-slate-900 text-white border border-slate-800 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[9px] font-black uppercase tracking-wider text-slate-400">
                              Total ({involvedSuppliersCount} prov.)
                            </span>
                            {radarUrgencyFilter !== 'all_actionable' && (
                              <button
                                type="button"
                                onClick={() => setRadarUrgencyFilter('all_actionable')}
                                className="text-[9px] font-black text-brand-300 hover:underline cursor-pointer"
                              >
                                Ver todos
                              </button>
                            )}
                          </div>
                          <p className="text-sm font-black text-emerald-400 truncate">
                            {formatPrice(totalSuggestedCost)} <span className="text-[11px] text-cyan-300">({totalSuggestedUnits}u)</span>
                          </p>
                        </div>
                        <Button
                          type="button"
                          disabled={radarGeneratingPO || totalSuggestedUnits <= 0}
                          onClick={() => void handleGeneratePOsFromRadar()}
                          className="bg-emerald-600 hover:bg-emerald-500 text-white font-black text-[11px] py-1.5 px-2.5 rounded-xl shrink-0 gap-1 cursor-pointer disabled:opacity-50"
                          title="Genera 1 Orden de Compra independiente por cada proveedor incluido"
                        >
                          {radarGeneratingPO ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Save className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {involvedSuppliersCount <= 1
                              ? 'Generar OC'
                              : `Generar ${involvedSuppliersCount} OCs (Separadas)`}
                          </span>
                        </Button>
                      </div>
                    </div>

                    {/* Interactive Supplier Pills Bar: click a supplier to filter / tweak parameters / generate its OC */}
                    {supplierSummaries.length > 0 && (
                      <div className="bg-slate-50/80 border border-slate-200/80 rounded-2xl p-2.5 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                          <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                            Proveedores con sugerencias (presioná uno para filtrar, tocar parámetros o generar su OC individual):
                          </span>
                          {radarSelectedSupplierId !== 'ALL' && (
                            <button
                              type="button"
                              onClick={() => setRadarSelectedSupplierId('ALL')}
                              className="text-[10px] font-black text-brand-600 hover:underline cursor-pointer"
                            >
                              Mostrar todos los proveedores ({supplierSummaries.length})
                            </button>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setRadarSelectedSupplierId('ALL')}
                            className={`px-2.5 py-1.5 rounded-xl text-xs font-black border transition-all cursor-pointer ${
                              radarSelectedSupplierId === 'ALL'
                                ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            Todos ({baseFilteredItems.length})
                          </button>

                          {supplierSummaries.map(sup => {
                            const key = sup.supplierId || '__UNASSIGNED__';
                            const isSelected = radarSelectedSupplierId === key;
                            return (
                              <div
                                key={key}
                                className={`inline-flex items-center rounded-xl border text-xs transition-all overflow-hidden ${
                                  isSelected
                                    ? 'bg-brand-600 text-white border-brand-600 shadow-xs'
                                    : sup.hasCritical
                                    ? 'bg-rose-50/70 text-slate-800 border-rose-200 hover:bg-rose-100/60'
                                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => setRadarSelectedSupplierId(isSelected ? 'ALL' : key)}
                                  className="px-2.5 py-1.5 font-black flex items-center gap-1.5 cursor-pointer"
                                  title="Filtrar listado por este proveedor"
                                >
                                  {sup.hasCritical && <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />}
                                  <span>{sup.supplierName}</span>
                                  <span className={`text-[10px] font-bold ${isSelected ? 'text-brand-100' : 'text-slate-400'}`}>
                                    ({sup.itemsCount} · {formatPrice(sup.totalCost)})
                                  </span>
                                </button>
                                {sup.supplierId && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenSupplierInSimulator(sup.supplierId, sup.supplierName)}
                                    className={`px-2 py-1.5 border-l text-[10px] font-black cursor-pointer transition-colors ${
                                      isSelected
                                        ? 'border-brand-500 bg-brand-700 hover:bg-brand-800 text-white'
                                        : 'border-slate-200 bg-slate-50 hover:bg-brand-50 text-brand-700'
                                    }`}
                                    title={`Tocar parámetros de ${sup.supplierName} (días, presupuesto, escalonamiento) y simular su OC`}
                                  >
                                    ⚙️ Parámetros
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Radar Table */}
                    {radarLoading ? (
                      <div className="py-10 text-center space-y-2">
                        <Loader2 className="w-6 h-6 animate-spin text-brand-600 mx-auto" />
                        <p className="text-xs font-bold text-slate-600">
                          Analizando ventas 7/15/30d, entregas pendientes y stock en tránsito...
                        </p>
                      </div>
                    ) : filteredRadarItems.length === 0 ? (
                      <div className="py-8 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-200 space-y-1">
                        <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto" />
                        <p className="text-xs font-black text-slate-800">
                          No se encontraron productos pendientes de pedir con los filtros actuales.
                        </p>
                      </div>
                    ) : (
                      <div className="border border-slate-200 rounded-2xl overflow-hidden">
                        <div className="overflow-x-auto max-h-[540px]">
                          <table className="w-full text-left text-xs border-collapse">
                            <thead className="sticky top-0 z-10 bg-slate-100 border-b text-slate-500 font-black uppercase tracking-wider text-[10px]">
                              <tr>
                                <th className="py-2.5 px-3">Producto</th>
                                <th className="py-2.5 px-3">Proveedor</th>
                                <th className="py-2.5 px-3 text-right">Ritmo 7/15/30d</th>
                                <th className="py-2.5 px-3 text-right">Stock / Pend.</th>
                                <th className="py-2.5 px-3 text-center">Límite Recibo</th>
                                <th className="py-2.5 px-3 text-right" style={{ width: '105px' }}>Pedir</th>
                                <th className="py-2.5 px-3 text-right">Subtotal</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 font-bold text-slate-700">
                              {(radarGroupBySupplier
                                ? groupedBySupplier
                                : [
                                    {
                                      key: '__ALL__',
                                      supplierId: '',
                                      supplierName: '',
                                      items: filteredRadarItems,
                                      totalUnits: totalSuggestedUnits,
                                      totalCost: totalSuggestedCost,
                                      hasCritical: false,
                                    },
                                  ]
                              ).map(group => (
                                <React.Fragment key={group.key}>
                                  {radarGroupBySupplier && (
                                    <tr className="bg-slate-100/90 border-y border-slate-200/90">
                                      <td colSpan={7} className="py-2 px-3">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                          <div className="flex items-center gap-2">
                                            <button
                                              type="button"
                                              onClick={() =>
                                                group.supplierId &&
                                                handleOpenSupplierInSimulator(group.supplierId, group.supplierName)
                                              }
                                              className="font-black text-slate-900 hover:text-brand-600 text-xs flex items-center gap-1.5 cursor-pointer"
                                              title="Presioná para cargar este proveedor en el Simulador y ajustar sus parámetros"
                                            >
                                              <span>🏭 {group.supplierName}</span>
                                            </button>
                                            <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-[10px] font-black text-slate-600">
                                              {group.items.length} prod. · {group.totalUnits} u. · {formatPrice(group.totalCost)}
                                            </span>
                                          </div>

                                          {group.supplierId && (
                                            <div className="flex items-center gap-1.5">
                                              <button
                                                type="button"
                                                onClick={() => handleOpenSupplierInSimulator(group.supplierId, group.supplierName)}
                                                className="px-2.5 py-1 rounded-lg bg-white hover:bg-brand-50 text-brand-700 border border-slate-300 text-[10px] font-black flex items-center gap-1 cursor-pointer transition-colors"
                                                title="Ajustar días a cubrir, ventana de ventas, presupuesto o escalonar entregas de este proveedor"
                                              >
                                                <Settings className="w-3 h-3" />
                                                <span>Tocar Parámetros / Simular</span>
                                              </button>

                                              <button
                                                type="button"
                                                disabled={radarGeneratingPO || group.totalUnits <= 0}
                                                onClick={() => void handleGeneratePOsFromRadar(group.supplierId)}
                                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-black flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-50"
                                                title={`Generar Orden de Compra individual únicamente para ${group.supplierName}`}
                                              >
                                                <Save className="w-3 h-3" />
                                                <span>Generar OC de {group.supplierName}</span>
                                              </button>
                                            </div>
                                          )}
                                        </div>
                                      </td>
                                    </tr>
                                  )}

                                  {group.items.map(item => {
                                    const isCritical = item.urgencyLevel === 'critical_shortage';
                                    const isRop = item.urgencyLevel === 'below_rop';
                                    return (
                                      <tr
                                        key={item.productId}
                                        className={`transition-colors ${
                                          isCritical
                                            ? 'bg-rose-50/25 hover:bg-rose-50/50'
                                            : isRop
                                            ? 'bg-amber-50/20 hover:bg-amber-50/40'
                                            : 'hover:bg-slate-50/70'
                                        }`}
                                      >
                                        <td className="py-2 px-3">
                                          <div className="flex items-center gap-2">
                                            <span
                                              className={`px-1.5 py-0.5 rounded text-[9px] font-black shrink-0 border ${
                                                isCritical
                                                  ? 'bg-rose-100 text-rose-800 border-rose-300'
                                                  : isRop
                                                  ? 'bg-amber-100 text-amber-800 border-amber-300'
                                                  : 'bg-brand-50 text-brand-700 border-brand-200'
                                              }`}
                                              title={item.urgencyReason}
                                            >
                                              {isCritical ? 'URGENTE' : isRop ? 'ROP' : 'ROTACIÓN'}
                                            </span>
                                            <div className="min-w-0">
                                              <p className="text-slate-900 font-black leading-tight truncate max-w-[280px]" title={item.name}>
                                                {item.name}
                                              </p>
                                              {item.netShortageAfterTransit > 0 && (
                                                <span className="text-[10px] text-rose-600 font-black">
                                                  Faltan {item.netShortageAfterTransit} u. p/ entregar
                                                </span>
                                              )}
                                            </div>
                                          </div>
                                        </td>

                                        <td className="py-2 px-3">
                                          <select
                                            value={item.supplierId || ''}
                                            onChange={e => handleChangeRadarItemSupplier(item.productId, e.target.value)}
                                            className="w-full max-w-[165px] px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-bold text-slate-800"
                                          >
                                            {!item.supplierId && <option value="">-- Sin prov. --</option>}
                                            {item.availableSuppliers.map(s => (
                                              <option key={s.supplierId} value={s.supplierId}>
                                                {s.supplierName} {s.isPrimary ? '★' : ''}
                                              </option>
                                            ))}
                                            {item.availableSuppliers.length === 0 &&
                                              suppliers.map(s => (
                                                <option key={s.id} value={s.id}>
                                                  {s.name}
                                                </option>
                                              ))}
                                          </select>
                                        </td>

                                        <td className="py-2 px-3 text-right">
                                          <div className="flex items-center justify-end gap-1.5">
                                            <span
                                              className={`px-1.5 py-0.5 rounded text-[9px] font-black ${
                                                item.trend === 'up'
                                                  ? 'bg-emerald-100 text-emerald-800'
                                                  : item.trend === 'down'
                                                  ? 'bg-amber-100 text-amber-800'
                                                  : item.trend === 'sporadic'
                                                  ? 'bg-purple-100 text-purple-800'
                                                  : 'bg-slate-100 text-slate-700'
                                              }`}
                                              title={item.windowReason}
                                            >
                                              {item.trend === 'up'
                                                ? `↑ ${item.suggestedWindowDays}d`
                                                : item.trend === 'down'
                                                ? `↓ ${item.suggestedWindowDays}d`
                                                : item.trend === 'sporadic'
                                                ? 'Espor.'
                                                : `${item.suggestedWindowDays}d`}
                                            </span>
                                            <span className="font-black text-slate-900">{item.vpdActive.toFixed(2)} u/d</span>
                                          </div>
                                          <div className="flex items-center justify-end gap-1.5 text-[10px] text-slate-400 font-normal">
                                            <span>
                                              {item.includeOutlierSpike ? item.qty7dRaw : item.qty7dSmoothed}/
                                              {item.includeOutlierSpike ? item.qty15dRaw : item.qty15dSmoothed}/
                                              {item.includeOutlierSpike ? item.qty30dRaw : item.qty30dSmoothed}u
                                            </span>
                                            {item.outlierInfo.hasSpike && (
                                              <button
                                                type="button"
                                                onClick={() => handleToggleRadarItemSpike(item.productId)}
                                                className={`px-1.5 py-0.2 rounded text-[9px] font-black cursor-pointer ${
                                                  item.includeOutlierSpike
                                                    ? 'bg-amber-100 text-amber-900'
                                                    : 'bg-indigo-50 text-indigo-700'
                                                }`}
                                                title={`${item.outlierInfo.reason} (Click para alternar)`}
                                              >
                                                {item.includeOutlierSpike ? '⚠️ Pico incl.' : '🛡️ Suavizado'}
                                              </button>
                                            )}
                                          </div>
                                        </td>

                                        <td className="py-2 px-3 text-right">
                                          <span className={`font-black ${item.stockAvailable <= 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                                            Disp: {item.stockAvailable}
                                          </span>
                                          <span className="text-[10px] text-slate-400 font-normal block">
                                            Fís:{item.stockPhysical} · Pend:{item.stockReserved}
                                            {item.transit > 0 ? ` · Tráns:${item.transit}` : ''}
                                          </span>
                                        </td>

                                        <td className="py-2 px-3 text-center">
                                          {item.daysUntilStockout <= 0 ? (
                                            <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-rose-100 text-rose-700 border border-rose-200">
                                              ¡Hoy!
                                            </span>
                                          ) : (
                                            <div>
                                              <span className={`font-black text-[11px] ${item.daysUntilStockout <= 7 ? 'text-amber-600' : 'text-slate-700'}`}>
                                                {item.tentativeDateStr}
                                              </span>
                                              <span className="text-[9px] text-slate-400 font-normal block">
                                                ({Math.round(item.dcaWithTransit)}d cob.)
                                              </span>
                                            </div>
                                          )}
                                        </td>

                                        <td className="py-2 px-3 text-right">
                                          <input
                                            type="number"
                                            min="0"
                                            value={item.quantitySuggested}
                                            onChange={e => {
                                              const val = Math.max(0, parseInt(e.target.value) || 0);
                                              setRadarItems(prev =>
                                                prev.map(r =>
                                                  r.productId === item.productId
                                                    ? { ...r, quantitySuggested: val, subtotal: val * r.unitCost }
                                                    : r
                                                )
                                              );
                                            }}
                                            className={`w-16 px-2 py-1 border rounded-lg text-right text-xs font-black ${
                                              item.quantitySuggested > 0
                                                ? 'border-emerald-500 text-emerald-700 bg-emerald-50/40'
                                                : 'border-slate-200'
                                            }`}
                                          />
                                        </td>

                                        <td className="py-2 px-3 text-right">
                                          <p className="text-slate-900 font-black">{formatPrice(item.subtotal)}</p>
                                          <span className={`text-[9px] font-normal block ${item.isEstimatedCost ? 'text-rose-600 font-bold' : 'text-slate-400'}`}>
                                            c/u {formatPrice(item.unitCost)}
                                          </span>
                                          {item.isEstimatedCost && (
                                            <span
                                              title="Este producto no tiene costo real cargado. Se está estimando como el 70% del precio de venta."
                                              className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[9px] font-bold"
                                            >
                                              {item.costSource === 'missing' ? 'Sin costo' : 'Costo est. (70%)'}
                                            </span>
                                          )}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </React.Fragment>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Modal para Preconfigurar Proveedores del Radar Global */}
          {showRadarSupplierModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
              <div className="bg-white rounded-3xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
                <div className="p-5 sm:p-6 border-b flex items-center justify-between bg-slate-50">
                  <div>
                    <h3 className="font-black text-slate-900 text-sm sm:text-base">
                      Preconfigurar Proveedores del Radar Global
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Marcá los proveedores que querés incluir en las sugerencias automáticas. Los desmarcados (ej. proveedores que se manejan de otra forma) quedarán excluidos y guardados.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowRadarSupplierModal(false)}
                    className="p-1.5 rounded-full hover:bg-slate-200 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="p-4 border-b bg-white flex flex-wrap items-center justify-between gap-2">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="Buscar proveedor..."
                      value={radarSupplierSearch}
                      onChange={e => setRadarSupplierSearch(e.target.value)}
                      className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold outline-none focus:border-brand-500"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setRadarConfig(prev => ({ ...prev, excludedSupplierIds: [] }))}
                      className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-black cursor-pointer"
                    >
                      Incluir Todos
                    </button>
                    <button
                      type="button"
                      onClick={() => setRadarConfig(prev => ({ ...prev, excludedSupplierIds: suppliers.map(s => s.id) }))}
                      className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-xs font-black cursor-pointer"
                    >
                      Desmarcar Todos
                    </button>
                  </div>
                </div>

                <div className="p-4 overflow-y-auto flex-1 divide-y divide-slate-100">
                  {suppliers
                    .filter(s => s.name.toLowerCase().includes(radarSupplierSearch.toLowerCase()))
                    .map(sup => {
                      const isIncluded = !(radarConfig.excludedSupplierIds || []).includes(sup.id);
                      const linkedCount = relations.filter(r => r.supplier_id === sup.id).length;
                      return (
                        <label
                          key={sup.id}
                          className="flex items-center justify-between py-2.5 px-3 rounded-xl hover:bg-slate-50 cursor-pointer select-none"
                        >
                          <div className="flex items-center gap-3">
                            <input
                              type="checkbox"
                              checked={isIncluded}
                              onChange={e => {
                                const checked = e.target.checked;
                                setRadarConfig(prev => {
                                  const curr = new Set(prev.excludedSupplierIds || []);
                                  if (checked) curr.delete(sup.id);
                                  else curr.add(sup.id);
                                  return { ...prev, excludedSupplierIds: Array.from(curr) };
                                });
                              }}
                              className="w-4 h-4 rounded text-brand-600 focus:ring-brand-500 border-slate-300"
                            />
                            <div>
                              <p className={`text-xs font-black ${isIncluded ? 'text-slate-900' : 'text-slate-400 line-through'}`}>
                                {sup.name}
                              </p>
                              <p className="text-[10px] text-slate-400">
                                Plazo entrega: {sup.delivery_time_days || 5}d · Stock seg.: {sup.safety_stock_days || 7}d · {linkedCount} prod. vinculados
                              </p>
                            </div>
                          </div>
                          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black border ${
                            isIncluded
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-slate-100 text-slate-500 border-slate-200'
                          }`}>
                            {isIncluded ? 'Incluido' : 'Excluido'}
                          </span>
                        </label>
                      );
                    })}
                </div>

                <div className="p-4 border-t bg-slate-50 flex items-center justify-between gap-3">
                  <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={radarConfig.includeUnassignedUrgent ?? true}
                      onChange={e => setRadarConfig(prev => ({ ...prev, includeUnassignedUrgent: e.target.checked }))}
                      className="w-4 h-4 rounded text-brand-600 border-slate-300"
                    />
                    Incluir también productos con faltante urgente aún sin proveedor asignado
                  </label>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      onClick={() => setShowRadarSupplierModal(false)}
                      className="bg-slate-200 hover:bg-slate-300 text-slate-700 py-2 px-4 rounded-xl text-xs font-black"
                    >
                      Cancelar
                    </Button>
                    <Button
                      type="button"
                      disabled={savingRadarConfig}
                      onClick={() => void handleSaveRadarConfig(radarConfig, true)}
                      className="bg-brand-600 hover:bg-brand-700 text-white py-2 px-5 rounded-xl text-xs font-black gap-1.5"
                    >
                      {savingRadarConfig ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                      Guardar Preconfiguración
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ================================================================= */}
          {/* MODULE 2: SIMULADOR / CALCULADOR DETALLADO POR PROVEEDOR          */}
          {/* ================================================================= */}
          {assistantViewMode === 'supplier_simulator' && (
            <div className="space-y-5">
              {/* Controls Card */}
              <div id="simulador-proveedor-section" className="bg-white p-5 rounded-3xl border border-slate-200/60 shadow-sm space-y-5 scroll-mt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-black text-slate-900 text-sm">Simulador y Parámetros por Proveedor (Individual)</h3>
                    <p className="text-xs text-slate-400">Ajustá días a cubrir, ventana de historial (7/15/30d), presupuesto o entregas escalonadas para generar la Orden de Compra de un proveedor específico.</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setAssistantViewMode('global_radar')}
                      className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span>Volver al Radar Global</span>
                    </button>
                    <span className="px-3 py-1 rounded-full bg-brand-50 text-brand-700 border border-brand-200 text-[10px] font-black uppercase tracking-wider">
                      Modo Inteligente 7 / 15 / 30 días
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap gap-4 items-end">
                  <div className="flex-1 min-w-[220px] space-y-1 relative">
                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Proveedor Individual *</label>
                    <div className="relative">
                      <input
                        type="text"
                        placeholder="Buscar y elegir un proveedor..."
                        value={calcSupplierSearchText}
                        onFocus={() => setIsCalcSupplierDropdownOpen(true)}
                        onChange={e => {
                          setCalcSupplierSearchText(e.target.value);
                          setIsCalcSupplierDropdownOpen(true);
                          if (e.target.value === "") {
                            setCalcSupplierId("");
                            setCalcResults([]);
                            setCalcWindowSummary(null);
                          }
                        }}
                        className="w-full px-4 py-2.5 pr-8 rounded-xl border border-slate-200 bg-slate-50 font-bold text-xs outline-none focus:border-brand-500 focus:bg-white transition-all shadow-sm"
                      />
                      {calcSupplierSearchText && (
                        <button
                          type="button"
                          onClick={() => {
                            setCalcSupplierSearchText("");
                            setCalcSupplierId("");
                            setCalcResults([]);
                            setCalcWindowSummary(null);
                            setIsCalcSupplierDropdownOpen(false);
                          }}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {isCalcSupplierDropdownOpen && (
                      <>
                        <div 
                          className="fixed inset-0 z-20" 
                          onClick={() => setIsCalcSupplierDropdownOpen(false)} 
                        />
                        <div className="absolute left-0 right-0 mt-1 max-h-60 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-xl z-30 py-1 divide-y divide-slate-50">
                          {suppliers
                            .filter(s => s.name.toLowerCase().includes(calcSupplierSearchText.toLowerCase()))
                            .map(s => (
                              <button
                                key={s.id}
                                type="button"
                                onClick={() => {
                                  setCalcSupplierId(s.id);
                                  setCalcSupplierSearchText(s.name);
                                  setCalcResults([]);
                                  setCalcWindowSummary(null);
                                  setIsCalcSupplierDropdownOpen(false);
                                }}
                                className={`w-full text-left px-3.5 py-2 text-xs font-semibold transition-colors ${
                                  calcSupplierId === s.id ? "bg-brand-50 text-brand-600 font-black" : "hover:bg-slate-50 text-slate-700 hover:text-brand-600"
                                }`}
                              >
                                {s.name}
                              </button>
                            ))}
                          {suppliers.filter(s => s.name.toLowerCase().includes(calcSupplierSearchText.toLowerCase())).length === 0 && (
                            <div className="px-3.5 py-3 text-xs text-slate-400 italic text-center">
                              No se encontraron proveedores
                            </div>
                          )}
                        </div>
                      </>
                    )}
                  </div>

              <div className="w-36 space-y-1">
                <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Días a Cubrir (Stock Target)</label>
                <input
                  type="number"
                  min="1"
                  value={calcDaysToCover}
                  onChange={e => setCalcDaysToCover(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border bg-slate-50 font-bold text-xs"
                />
              </div>

              <div className="w-56 space-y-1">
                <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Tipo Historial Venta</label>
                <select
                  value={calcHistoryType}
                  onChange={e => setCalcHistoryType(e.target.value as HistoryWindowMode)}
                  className="w-full px-3.5 py-2.5 rounded-xl border bg-slate-50 font-bold text-xs"
                >
                  <option value="auto">⚡ Automático Inteligente (7/15/30d)</option>
                  <option value="days">Días Recientes (Manual)</option>
                  <option value="range">Rango de Fechas</option>
                </select>
              </div>

              {calcHistoryType === 'days' && (
                <div className="w-36 space-y-1">
                  <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Días a Analizar</label>
                  <input
                    type="number"
                    min="1"
                    value={calcHistoryPeriod}
                    onChange={e => setCalcHistoryPeriod(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-xl border bg-slate-50 font-bold text-xs"
                  />
                </div>
              )}

              {calcHistoryType === 'range' && (
                <>
                  <div className="w-36 space-y-1">
                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Desde</label>
                    <ErpDateInput
                      type="date"
                      value={calcStartDate}
                      onChange={e => setCalcStartDate(e.target.value)}
                      className="w-full px-4 py-2.5 rounded-xl border bg-slate-50 font-bold text-xs"
                    />
                  </div>
                  <div className="w-36 space-y-1">
                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Hasta</label>
                    <ErpDateInput
                      type="date"
                      value={calcEndDate}
                      onChange={e => setCalcEndDate(e.target.value)}
                      className="w-full px-4 py-2.5 rounded-xl border bg-slate-50 font-bold text-xs"
                    />
                  </div>
                </>
              )}

              <div className="w-52 space-y-1">
                <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Pedidos Grandes / Picos</label>
                <select
                  value={calcSmoothOutliers ? 'smooth' : 'raw'}
                  onChange={e => handleToggleAllCalcSpikes(e.target.value === 'smooth')}
                  className="w-full px-3.5 py-2.5 rounded-xl border bg-slate-50 font-bold text-xs"
                >
                  <option value="smooth">🛡️ Suavizar picos atípicos (Rec.)</option>
                  <option value="raw">Incluir picos completos (100%)</option>
                </select>
              </div>

              <div className="w-44 space-y-1">
                <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Estacionalidad</label>
                <select
                  value={calcSeasonality}
                  onChange={e => setCalcSeasonality(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border bg-slate-50 font-bold text-xs"
                >
                  <option value="0.5">0.5x (Invierno / Muy Baja)</option>
                  <option value="0.8">0.8x (Baja demanda)</option>
                  <option value="1.0">1.0x (Normal / Sin ajuste)</option>
                  <option value="1.2">1.2x (Alta demanda)</option>
                  <option value="1.5">1.5x (Temporada Alta)</option>
                  <option value="2.0">2.0x (Pico estacional)</option>
                </select>
              </div>

              <div className="w-44 space-y-1">
                <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Presupuesto Límite ($ Opcional)</label>
                <input
                  type="number"
                  placeholder="Ej. 500000"
                  value={calcBudget}
                  onChange={e => setCalcBudget(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border bg-slate-50 font-bold text-xs"
                />
              </div>

              <div className="w-44 space-y-1">
                <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Máximo Unidades (Opcional)</label>
                <input
                  type="number"
                  placeholder="Ej. 20"
                  min="1"
                  value={calcMaxUnits}
                  onChange={e => setCalcMaxUnits(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border bg-slate-50 font-bold text-xs"
                />
              </div>

              <div className="w-56 space-y-1">
                <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">
                  Margen Entrega al Cliente (Lun a Sáb)
                </label>
                <select
                  value={calcDeliveryGraceDays}
                  onChange={e => setCalcDeliveryGraceDays(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border bg-slate-50 font-bold text-xs"
                >
                  <option value="0">0 días (Entrega Inmediata)</option>
                  <option value="1">1 día hábil</option>
                  <option value="2">2 días hábiles (Recomendado 1-3d)</option>
                  <option value="3">3 días hábiles (Máximo)</option>
                </select>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-3 border-t pt-4">
              <Button
                type="button"
                disabled={syncingCosts || calcLoading}
                onClick={handleSyncCostsFromSheet}
                className="bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 py-2.5 px-4 rounded-xl font-bold text-xs shadow-sm cursor-pointer transition-all flex items-center justify-center gap-1.5"
                title="Descargar la planilla BDCosto de Google Sheets y actualizar los costos sin IVA de todos los productos"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingCosts ? 'animate-spin' : ''}`} />
                {syncingCosts ? "Sincronizando Costos..." : "Sincronizar Costos (Planilla BDCosto)"}
              </Button>

              <Button
                disabled={calcLoading}
                onClick={() => void handleCalculateReplenishment()}
                className="bg-brand-600 hover:bg-brand-700 py-2.5 px-6 rounded-xl text-white font-black text-xs shadow-sm cursor-pointer"
              >
                {calcLoading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Calculando...
                  </>
                ) : (
                  <>
                    <TrendingUp className="w-3.5 h-3.5 mr-1.5" /> Calcular Reabastecimiento
                  </>
                )}
              </Button>
            </div>
          </div>

          {/* Results section */}
          {calcResults.length > 0 && (
            <div className="space-y-4">
              {/* Smart Window Diagnostic & 1-Click Switcher Banner */}
              {calcWindowSummary && (
                <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="space-y-1 max-w-3xl">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border ${
                          calcWindowSummary.trend === 'up' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                          calcWindowSummary.trend === 'down' ? 'bg-amber-50 text-amber-800 border-amber-200' :
                          'bg-brand-50 text-brand-700 border-brand-200'
                        }`}>
                          Diagnóstico de Ventana (7 / 15 / 30 días)
                        </span>
                        <h4 className="font-black text-slate-900 text-xs sm:text-sm">
                          {calcWindowSummary.recommendationTitle}
                        </h4>
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        {calcWindowSummary.recommendationDetail}
                      </p>
                    </div>

                    {/* Quick 1-click window switcher */}
                    <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1.5 rounded-2xl border border-slate-200">
                      <button
                        type="button"
                        onClick={() => handleQuickSwitchCalcWindow('auto')}
                        className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                          calcHistoryType === 'auto'
                            ? 'bg-slate-900 text-white shadow-sm'
                            : 'text-slate-600 hover:bg-white'
                        }`}
                      >
                        ⚡ Auto Ponderado
                      </button>
                      {([7, 15, 30] as const).map(d => {
                        const isRecommended = calcWindowSummary.recommendedDays === d;
                        const isSelected = calcHistoryType === 'days' && Number(calcHistoryPeriod) === d;
                        return (
                          <button
                            key={d}
                            type="button"
                            onClick={() => handleQuickSwitchCalcWindow('days', d)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1 ${
                              isSelected
                                ? 'bg-brand-600 text-white shadow-sm'
                                : 'text-slate-700 hover:bg-white'
                            }`}
                          >
                            <span>Usar {d}d</span>
                            {isRecommended && (
                              <span className={`px-1.5 py-0.2 rounded text-[9px] ${
                                isSelected ? 'bg-white/20 text-white' : 'bg-emerald-100 text-emerald-800'
                              }`}>
                                Sugerido
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 7d vs 15d vs 30d + Outliers bar */}
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100 text-xs">
                    <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/60 flex items-center justify-between">
                      <div>
                        <span className="text-[10px] font-black uppercase text-slate-400 block">Últimos 7 Días</span>
                        <span className="font-black text-slate-900 text-sm">{calcWindowSummary.vpd7dTotal.toFixed(2)} u/día</span>
                      </div>
                      <span className="text-xs font-bold text-slate-500">{calcWindowSummary.qty7d} u. vendidas</span>
                    </div>
                    <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/60 flex items-center justify-between">
                      <div>
                        <span className="text-[10px] font-black uppercase text-slate-400 block">Últimos 15 Días</span>
                        <span className="font-black text-slate-900 text-sm">{calcWindowSummary.vpd15dTotal.toFixed(2)} u/día</span>
                      </div>
                      <span className="text-xs font-bold text-slate-500">{calcWindowSummary.qty15d} u. vendidas</span>
                    </div>
                    <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/60 flex items-center justify-between">
                      <div>
                        <span className="text-[10px] font-black uppercase text-slate-400 block">Últimos 30 Días</span>
                        <span className="font-black text-slate-900 text-sm">{calcWindowSummary.vpd30dTotal.toFixed(2)} u/día</span>
                      </div>
                      <span className="text-xs font-bold text-slate-500">{calcWindowSummary.qty30d} u. vendidas</span>
                    </div>
                    <div className="p-3 rounded-2xl bg-indigo-50/60 border border-indigo-200/70 flex items-center justify-between">
                      <div>
                        <span className="text-[10px] font-black uppercase text-indigo-700 block">Filtro Pedidos Grandes</span>
                        <span className="font-black text-indigo-950 text-xs">
                          {calcWindowSummary.outliersDetectedCount > 0
                            ? `${calcWindowSummary.outliersDetectedCount} prod. con pico (${calcWindowSummary.outliersExcessUnits} u. extra)`
                            : 'Sin picos atípicos detectados'}
                        </span>
                      </div>
                      {calcWindowSummary.outliersDetectedCount > 0 && (
                        <button
                          type="button"
                          onClick={() => handleToggleAllCalcSpikes(!calcSmoothOutliers)}
                          className="px-2.5 py-1 rounded-xl bg-white border border-indigo-200 text-[10px] font-black text-indigo-700 hover:bg-indigo-100 cursor-pointer shrink-0"
                        >
                          {calcSmoothOutliers ? 'Incluir todos' : 'Suavizar todos'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Unimported orders real-time integration notice */}
              {unimportedStats && unimportedStats.ordersCount > 0 && (
                <div className="bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-200 text-amber-900 px-5 py-3 rounded-3xl text-xs flex flex-wrap items-center justify-between gap-3 shadow-sm">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-amber-500/10 border border-amber-300 flex items-center justify-center shrink-0">
                      <Sparkles className="w-4 h-4 text-amber-700" />
                    </div>
                    <div>
                      <p className="font-bold text-slate-900">
                        Integración en tiempo real de planillas de vendedores
                      </p>
                      <p className="text-[11px] text-amber-800">
                        Se detectaron <strong>{unimportedStats.ordersCount} pedidos</strong> no importados aún en el sistema ({unimportedStats.reservedUnits} un. reservadas sumadas a reservas y {unimportedStats.salesUnits} un. sumadas a ventas para el cálculo de VPD y cobertura).
                      </p>
                    </div>
                  </div>
                  <span className="px-3 py-1 rounded-full text-[10px] font-black tracking-wider uppercase bg-amber-200/60 text-amber-900 border border-amber-300">
                    Demanda al día
                  </span>
                </div>
              )}

              {/* Summary Stats Panel */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 bg-slate-900 text-white p-6 rounded-3xl border border-slate-800 shadow-md">
                <div className="space-y-1 border-r border-slate-800 pr-4">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Costo Total Estimado</span>
                  <p className="text-2xl font-black text-emerald-400">{formatPrice(calcTotalCost)}</p>
                  <p className="text-[10px] text-slate-400">Basado en costos vigentes del proveedor</p>
                </div>
                <div className="space-y-1 border-r border-slate-800 px-4">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Total Unidades a Pedir</span>
                  <p className="text-2xl font-black text-cyan-400">
                    {calcResults.reduce((acc, it) => acc + (it.quantitySuggested || 0), 0)} u.
                  </p>
                  <p className="text-[10px] text-slate-400">
                    {calcMaxUnits ? `Máximo configurado: ${calcMaxUnits} u.` : 'Suma total calculada'}
                  </p>
                </div>
                <div className="space-y-1 border-r border-slate-800 px-4">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Fecha Límite Recepción (Nueva OC)</span>
                  <p className={`text-xl font-black ${calcTargetDeliveryDate.includes('Hoy') ? 'text-rose-400' : 'text-amber-400'}`}>
                    {calcTargetDeliveryDate || 'Sin urgencia'}
                  </p>
                  <p className="text-[10px] text-slate-400">Para recibir antes de agotar stock actual + tránsito</p>
                </div>
                <div className="space-y-1 border-r border-slate-800 px-4">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Cobertura Promedio</span>
                  <p className="text-2xl font-black text-brand-400">{Math.round(calcAverageCoverage)} días</p>
                  <p className="text-[10px] text-slate-400">Meta configurada: {calcDaysToCover} días</p>
                </div>
                <div className="space-y-2 pl-4 flex flex-col justify-center">
                  <div className="flex flex-col gap-2">
                    <Button
                      onClick={() => void handleGeneratePOFromCalc()}
                      className="bg-emerald-600 hover:bg-emerald-700 text-xs font-black text-white py-2 px-4 rounded-xl flex-1 justify-center gap-1.5 shadow-sm cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {calcSupplierId && calcSupplierId !== "ALL"
                        ? `Generar OC (${calcSupplierSearchText || 'Proveedor'})`
                        : "Generar OCs (Separadas)"}
                    </Button>
                    <Button
                      onClick={() => setShowStaggeredModal(true)}
                      className="bg-slate-800 hover:bg-slate-700 text-xs font-black text-white py-2 px-4 rounded-xl border border-slate-700 justify-center gap-1.5 cursor-pointer"
                    >
                      <Layers className="w-3.5 h-3.5" /> Escalonar
                    </Button>
                  </div>
                </div>
              </div>

              {/* Table Grid */}
              <div className="bg-white border rounded-3xl overflow-hidden shadow-sm">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b text-slate-400 font-bold uppercase tracking-wider">
                        <th className="p-4">SKU / Producto</th>
                        <th className="p-4 text-center">Clase ABC</th>
                        <th className="p-4 text-right">VPD Inteligente & Ventanas</th>
                        <th className="p-4 text-right">Stock Disp.</th>
                        <th className="p-4 text-right">En Tránsito</th>
                        <th className="p-4 text-right">Cobertura Act.</th>
                        <th className="p-4 text-center">Fecha Límite Recibo (Nueva OC)</th>
                        <th className="p-4 text-right" style={{ width: '120px' }}>Cant. Sugerida</th>
                        <th className="p-4 text-right">Costo Unit.</th>
                        <th className="p-4 text-right">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-bold text-slate-700">
                      {calcResults.map((item, idx) => {
                        const hasStockoutAlert = item.stockPhysical <= item.stockReserved;
                        const isUnderSafety = item.dca < 7;
                        return (
                          <tr key={item.productId} className="hover:bg-slate-50/50 transition-colors">
                            <td className="p-4">
                              <p className="text-slate-900">{item.name}</p>
                              {item.sku && item.sku !== item.name && !item.sku.endsWith('_OLD') && !item.sku.startsWith('AUTO-') && (
                                <span className="text-[10px] text-slate-400 font-mono block">{item.sku}</span>
                              )}
                              {calcSupplierId === 'ALL' && item.supplierName && (
                                <span className="text-[10px] text-brand-600 font-bold block mt-0.5">{item.supplierName}</span>
                              )}
                            </td>
                            <td className="p-4 text-center">
                              <span className={`px-2 py-0.5 rounded-full text-[9px] font-black ${
                                item.abcClass === 'A' ? 'bg-rose-50 text-rose-700 border border-rose-200' :
                                item.abcClass === 'B' ? 'bg-amber-50 text-amber-700 border border-amber-200' :
                                'bg-slate-50 text-slate-700 border border-slate-200'
                              }`}>
                                Clase {item.abcClass}
                              </span>
                            </td>
                            <td className="p-4 text-right">
                              <div className="space-y-1">
                                <div className="flex items-center justify-end gap-1.5">
                                  <span className={`px-1.5 py-0.5 rounded text-[9px] font-black ${
                                    item.trend === 'up' ? 'bg-emerald-100 text-emerald-800' :
                                    item.trend === 'down' ? 'bg-amber-100 text-amber-800' :
                                    item.trend === 'sporadic' ? 'bg-purple-100 text-purple-800' :
                                    'bg-slate-100 text-slate-700'
                                  }`} title={item.windowReason}>
                                    {item.trend === 'up' ? `↑ Sug. ${item.suggestedWindowDays}d` :
                                     item.trend === 'down' ? `↓ Sug. ${item.suggestedWindowDays}d` :
                                     item.trend === 'sporadic' ? 'Esporádico (30d)' :
                                     `→ Sug. ${item.suggestedWindowDays}d`}
                                  </span>
                                  <span className="font-black text-slate-900">{item.vpdActive.toFixed(2)} u/día</span>
                                </div>
                                <p className="text-[10px] text-slate-400 font-normal">
                                  7d: {item.includeOutlierSpike ? item.qty7dRaw : item.qty7dSmoothed}u · 15d: {item.includeOutlierSpike ? item.qty15dRaw : item.qty15dSmoothed}u · 30d: {item.includeOutlierSpike ? item.qty30dRaw : item.qty30dSmoothed}u
                                </p>
                                {item.outlierInfo.hasSpike && (
                                  <div className="flex items-center justify-end gap-1.5">
                                    <span
                                      className={`px-2 py-0.5 rounded-lg text-[9px] font-black border ${
                                        item.includeOutlierSpike
                                          ? 'bg-amber-100 text-amber-900 border-amber-300'
                                          : 'bg-indigo-50 text-indigo-800 border-indigo-200'
                                      }`}
                                      title={item.outlierInfo.reason}
                                    >
                                      {item.includeOutlierSpike
                                        ? `⚠️ Pico incluido (${item.outlierInfo.maxOrderQty}u en 1 ped.)`
                                        : `🛡️ Pico suavizado (-${item.outlierInfo.excessUnits30d}u de ped. ${item.outlierInfo.maxOrderQty}u)`}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => handleToggleCalcItemSpike(item.productId)}
                                      className="text-[10px] font-black text-brand-600 hover:underline cursor-pointer"
                                    >
                                      {item.includeOutlierSpike ? 'Suavizar' : 'Incluir pico'}
                                    </button>
                                  </div>
                                )}
                              </div>
                            </td>
                            <td className="p-4 text-right">
                              <p className="text-slate-900">{item.stockAvailable}</p>
                              <span className="text-[10px] text-slate-400 font-normal block">Fís: {item.stockPhysical}</span>
                              {item.stockReserved > 0 && (
                                <span className={`text-[10px] font-bold block ${item.backorder > 0 ? 'text-rose-600' : 'text-red-500'}`}>
                                  Res: {item.stockReserved} {item.backorder > 0 ? `(Faltan ${item.backorder})` : ''}
                                </span>
                              )}
                              {item.unimportedReserved > 0 && (
                                <span className="text-[9px] text-amber-700 font-semibold block">+{item.unimportedReserved} de planillas</span>
                              )}
                            </td>
                            <td className="p-4 text-right font-normal text-slate-400">{item.transit}</td>
                            <td className="p-4 text-right">
                              {item.vpdActive === 0 ? (
                                <span className="text-slate-400 font-normal">Sin ventas</span>
                              ) : (
                                <span className={`font-black ${
                                  hasStockoutAlert ? 'text-red-600' :
                                  isUnderSafety ? 'text-amber-600' : 'text-slate-900'
                                }`}>
                                  {Math.round(item.dca)} días
                                </span>
                              )}
                            </td>
                            <td className="p-4 text-center">
                              {item.daysUntilStockout <= 0 ? (
                                <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-rose-50 text-rose-700 border border-rose-200">
                                  ¡Hoy! (Sin stock)
                                </span>
                              ) : item.daysUntilStockout < 7 ? (
                                <div>
                                  <span className="font-black text-amber-600 text-[11px]">{item.tentativeDateStr}</span>
                                  <span className="text-[10px] font-normal text-slate-400 block">(en {item.daysUntilStockout}d con tránsito)</span>
                                </div>
                              ) : item.daysUntilStockout < 365 ? (
                                <div>
                                  <span className="font-bold text-slate-700 text-[11px]">{item.tentativeDateStr}</span>
                                  <span className="text-[10px] font-normal text-slate-400 block">(en {item.daysUntilStockout}d con tránsito)</span>
                                </div>
                              ) : (
                                <span className="text-slate-400 font-normal">+1 año</span>
                              )}
                            </td>
                            <td className="p-4 text-right">
                              <input
                                type="number"
                                min="0"
                                value={item.quantitySuggested}
                                onChange={e => {
                                  const val = Math.max(0, parseInt(e.target.value) || 0);
                                  const updated = [...calcResults];
                                  updated[idx].quantitySuggested = val;
                                  updated[idx].subtotal = val * updated[idx].unitCost;
                                  setCalcResults(updated);

                                  let totalCost = 0;
                                  let coverageSum = 0;
                                  let coverageCount = 0;
                                  updated.forEach(it => {
                                    totalCost += it.subtotal;
                                    const fc = it.vpdActive > 0 ? Math.max(0, ((it.stockAvailable + it.transit + it.quantitySuggested) / it.vpdActive)) : 999;
                                    if (fc < 999) {
                                      coverageSum += fc;
                                      coverageCount++;
                                    }
                                  });
                                  setCalcTotalCost(totalCost);
                                  setCalcAverageCoverage(coverageCount > 0 ? (coverageSum / coverageCount) : (Number(calcDaysToCover) || 30));
                                }}
                                className={`w-20 px-2 py-1 border rounded-lg text-right text-xs font-black ${
                                  item.quantitySuggested > 0 ? 'border-emerald-500 text-emerald-700 bg-emerald-50/30' : 'border-slate-200'
                                }`}
                              />
                            </td>
                            <td className="p-4 text-right font-normal">
                              <span className={item.isEstimatedCost ? 'text-rose-600 font-bold' : ''}>
                                {formatPrice(item.unitCost)}
                              </span>
                              {item.isEstimatedCost && (
                                <span
                                  title="Este producto no tiene costo real cargado. Se está estimando como el 70% del precio de venta."
                                  className="block mt-0.5 text-[9px] font-bold text-rose-700"
                                >
                                  {item.costSource === 'missing' ? 'Sin costo real' : 'Estimado (70% precio)'}
                                </span>
                              )}
                            </td>
                            <td className="p-4 text-right text-slate-900">{formatPrice(item.subtotal)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* Staggered delivery options modal */}
          {showStaggeredModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
              <div className="bg-white p-6 rounded-3xl w-full max-w-md space-y-6 shadow-2xl animate-in zoom-in-95 duration-150">
                <div className="flex justify-between items-center border-b pb-4">
                  <h3 className="font-black text-sm text-slate-900">Configurar Entregas Escalonadas</h3>
                  <button onClick={() => setShowStaggeredModal(false)} className="p-1 hover:bg-slate-100 rounded-full text-slate-400 hover:text-slate-600 transition-colors">
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="space-y-4">
                  <div className="space-y-1">
                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Cantidad de Entregas (Nro de OCs)</label>
                    <input
                      type="number"
                      min="2"
                      max="12"
                      value={staggeredDeliveriesCount}
                      onChange={e => setStaggeredDeliveriesCount(e.target.value)}
                      className="w-full px-4 py-2.5 rounded-xl border bg-slate-50 font-bold text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Frecuencia entre Entregas (Días)</label>
                    <input
                      type="number"
                      min="1"
                      value={staggeredInterval}
                      onChange={e => setStaggeredInterval(e.target.value)}
                      className="w-full px-4 py-2.5 rounded-xl border bg-slate-50 font-bold text-xs"
                    />
                  </div>

                  <p className="text-[10px] text-slate-400 leading-relaxed font-bold">
                    * El pedido sugerido total se dividirá proporcionalmente en la cantidad de entregas seleccionadas. Cada una generará una Orden de Compra independiente con su respectiva fecha estimada de entrega programada en el futuro.
                  </p>
                </div>

                <div className="flex justify-end gap-2 border-t pt-4">
                  <Button onClick={() => setShowStaggeredModal(false)} className="bg-slate-100 text-slate-600 hover:bg-slate-200 py-2 px-4 rounded-xl text-xs font-black">
                    Cancelar
                  </Button>
                  <Button onClick={handleGenerateStaggeredPOs} className="bg-brand-600 hover:bg-brand-700 py-2 px-5 rounded-xl text-white text-xs font-black">
                    Confirmar Pedido Escalonado
                  </Button>
                </div>
              </div>
            </div>
          )}
            </div>
          )}
        </div>
      )}

      {/* SUBTAB: IMPORTER */}
      {/* SUBTAB 1: PROVEEDORES */}
      {activeSubTab === 'suppliers' && (
        <div className="space-y-4">
          <div className="flex flex-wrap justify-between items-center bg-white p-4 rounded-xl border border-slate-200/60 shadow-sm gap-3">
            <div>
              <h3 className="font-black text-slate-900 text-sm">Directorio de Proveedores</h3>
              <p className="text-xs text-slate-400">Registrá los proveedores con sus tasas de descuentos base y vinculaciones automáticas de productos.</p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                onClick={handleSyncSuppliersAndCatalog}
                disabled={syncingSuppliers}
                className="rounded-xl gap-1.5 py-2 px-3 text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm"
              >
                {syncingSuppliers ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                Sincronizar Proveedores y Vínculos
              </Button>
              <Button onClick={() => setIsSupplierFormOpen(true)} className="rounded-xl gap-1.5 py-2 px-3 text-xs font-black">
                <Plus className="w-3.5 h-3.5" /> Nuevo Proveedor
              </Button>
            </div>
          </div>


          {isSupplierFormOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-150 overflow-y-auto">
              <form data-shortcut-submit onSubmit={handleSaveSupplier} className="bg-white rounded-3xl w-full max-w-4xl shadow-2xl p-6 my-8 space-y-6">
                <div className="flex justify-between items-center border-b pb-4">
                  <div>
                    <h3 className="text-xl font-black text-slate-900">
                      {editingSupplier ? `Editar Proveedor: ${editingSupplier.name}` : "Registrar Proveedor"}
                    </h3>
                    <p className="text-xs text-slate-400">Completá la información comercial, logística y financiera del proveedor.</p>
                  </div>
                  <button type="button" onClick={closeSupplierForm} className="p-1 hover:bg-slate-100 rounded-full">
                    <X className="w-5 h-5 text-slate-500" />
                  </button>
                </div>

                <div className="max-h-[70vh] overflow-y-auto pr-1 space-y-6 text-xs">
                  {/* SECCIÓN 1: GENERAL */}
                  <div className="space-y-3">
                    <h4 className="text-xs font-black text-brand-600 uppercase tracking-wider border-b pb-1">1. Información General</h4>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div className="space-y-1.5">
                        <label className="text-[9px] font-black uppercase tracking-wider text-slate-400">Nombre de Fantasía *</label>
                        <input type="text" required value={newSupplierName} onChange={e => setNewSupplierName(e.target.value)} placeholder="Ej. Fábrica Rotoplast" className="w-full px-3 py-2 rounded-xl border bg-slate-50 font-bold text-xs" />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[9px] font-black uppercase tracking-wider text-slate-400">Unidad de Negocio *</label>
                        <select value={newSupplierBusinessUnit} onChange={e => setNewSupplierBusinessUnit(e.target.value)} className="w-full px-3 py-2 rounded-xl border bg-slate-50 font-bold text-xs">
                          <option value="Zono">Zono</option>
                          <option value="Aquafort">Aquafort</option>
                        </select>
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[9px] font-black uppercase tracking-wider text-slate-400">Razón Social</label>
                        <input type="text" value={newSupplierLegal} onChange={e => setNewSupplierLegal(e.target.value)} placeholder="Ej. Rotoplast S.A." className="w-full px-3 py-2 rounded-xl border bg-slate-50 font-bold text-xs" />
                      </div>
                      <div className="space-y-1.5 md:col-span-2">
                        <label className="text-[9px] font-black uppercase tracking-wider text-slate-400">CUIT (sin guiones)</label>
                        <input type="text" value={newSupplierCuit} onChange={e => setNewSupplierCuit(e.target.value)} placeholder="Ej. 30707880380" className="w-full px-3 py-2 rounded-xl border bg-slate-50 font-bold text-xs" />
                      </div>
                    </div>
                  </div>

                  {/* SECCIÓN 2: CONTACTO Y LOGÍSTICA */}
                  <div className="space-y-3">
                    <h4 className="text-xs font-black text-brand-600 uppercase tracking-wider border-b pb-1">2. Contacto y Ubicación</h4>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div className="space-y-1.5">
                        <label className="text-[9px] font-black uppercase tracking-wider text-slate-400">Contactos</label>
                        <input type="text" value={newSupplierContacts} onChange={e => setNewSupplierContacts(e.target.value)} placeholder="Ej. Carlos / Mariana" className="w-full px-3 py-2 rounded-xl border bg-slate-50 font-bold text-xs" />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[9px] font-black uppercase tracking-wider text-slate-400">Teléfono</label>
                        <input type="text" value={newSupplierPhone} onChange={e => setNewSupplierPhone(e.target.value)} placeholder="Ej. 11-3442-1234" className="w-full px-3 py-2 rounded-xl border bg-slate-50 font-bold text-xs" />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[9px] font-black uppercase tracking-wider text-slate-400">Dirección</label>
                        <input type="text" value={newSupplierAddress} onChange={e => setNewSupplierAddress(e.target.value)} placeholder="Ej. Av. Mitre 1234" className="w-full px-3 py-2 rounded-xl border bg-slate-50 font-bold text-xs" />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[9px] font-black uppercase tracking-wider text-slate-400">Localidad</label>
                        <input type="text" value={newSupplierLocality} onChange={e => setNewSupplierLocality(e.target.value)} placeholder="Ej. San Martín" className="w-full px-3 py-2 rounded-xl border bg-slate-50 font-bold text-xs" />
                      </div>
                      <div className="space-y-1.5 md:col-span-2">
                        <label className="text-[9px] font-black uppercase tracking-wider text-slate-400">Enlace Google Maps (Ubicación GPS)</label>
                        <input type="text" value={newSupplierGpsLocation} onChange={e => setNewSupplierGpsLocation(e.target.value)} placeholder="Ej. https://maps.google.com/..." className="w-full px-3 py-2 rounded-xl border bg-slate-50 font-bold text-xs" />
                      </div>
                    </div>
                  </div>

                  {/* SECCIÓN 3: CONDICIONES COMERCIALES */}
                  <div className="space-y-3">
                    <h4 className="text-xs font-black text-brand-600 uppercase tracking-wider border-b pb-1">3. Condiciones Comerciales y Coeficientes</h4>
                    <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                      <div className="space-y-1.5">
                        <label className="text-[9px] font-black uppercase tracking-wider text-slate-400">Descuento 1 (%)</label>
                        <input type="number" step="any" value={newSupplierDiscount1} onChange={e => setNewSupplierDiscount1(e.target.value)} className="w-full px-3 py-2 rounded-xl border bg-slate-50 font-bold text-xs text-right" />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[9px] font-black uppercase tracking-wider text-slate-400">Descuento 2 (%)</label>
                        <input type="number" step="any" value={newSupplierDiscount2} onChange={e => setNewSupplierDiscount2(e.target.value)} className="w-full px-3 py-2 rounded-xl border bg-slate-50 font-bold text-xs text-right" />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[9px] font-black uppercase tracking-wider text-slate-400">Recargos (%)</label>
                        <input type="number" step="any" value={newSupplierSurcharges} onChange={e => setNewSupplierSurcharges(e.target.value)} className="w-full px-3 py-2 rounded-xl border bg-slate-50 font-bold text-xs text-right" />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[9px] font-black uppercase tracking-wider text-slate-400">Dto Contado (%)</label>
                        <input type="number" step="any" value={newSupplierDiscountCash} onChange={e => setNewSupplierDiscountCash(e.target.value)} className="w-full px-3 py-2 rounded-xl border bg-slate-50 font-bold text-xs text-right" />
                      </div>
                      <div className="space-y-1.5 col-span-2 md:col-span-1">
                        <label className="text-[9px] font-black uppercase tracking-wider text-slate-400">Coef. Bonificación</label>
                        <input type="number" step="any" value={newSupplierBonusCoef} onChange={e => setNewSupplierBonusCoef(e.target.value)} className="w-full px-3 py-2 rounded-xl border bg-slate-50 font-bold text-xs text-right" />
                      </div>
                      <div className="space-y-1.5 col-span-2">
                        <label className="text-[9px] font-black uppercase tracking-wider text-slate-400">Plazo de entrega (Texto)</label>
                        <input type="text" value={newSupplierDeliveryText} onChange={e => setNewSupplierDeliveryText(e.target.value)} placeholder="Ej. De 5 a 10 días" className="w-full px-3 py-2 rounded-xl border bg-slate-50 font-bold text-xs" />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[9px] font-black uppercase tracking-wider text-slate-400">Demora (días enteros)</label>
                        <input type="number" value={newSupplierDelivery} onChange={e => setNewSupplierDelivery(Number(e.target.value))} className="w-full px-3 py-2 rounded-xl border bg-slate-50 font-bold text-xs text-right" />
                      </div>
                      <div className="space-y-1.5 col-span-2">
                        <label className="text-[9px] font-black uppercase tracking-wider text-slate-400">Productos Principales</label>
                        <input type="text" value={newSupplierMainProducts} onChange={e => setNewSupplierMainProducts(e.target.value)} placeholder="Ej. Tanques de agua y filtros" className="w-full px-3 py-2 rounded-xl border bg-slate-50 font-bold text-xs" />
                      </div>
                    </div>
                  </div>

                  {/* SECCIÓN 4: DATOS BANCARIOS */}
                  <div className="space-y-3">
                    <h4 className="text-xs font-black text-brand-600 uppercase tracking-wider border-b pb-1">4. Datos Bancarios</h4>
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                      <div className="space-y-1.5">
                        <label className="text-[9px] font-black uppercase tracking-wider text-slate-400">Banco</label>
                        <input type="text" placeholder="Ej. Galicia" value={newSupplierBankName} onChange={e => setNewSupplierBankName(e.target.value)} className="w-full px-3 py-2 rounded-xl border bg-slate-50 font-bold text-xs" />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[9px] font-black uppercase tracking-wider text-slate-400">Nro de Cuenta</label>
                        <input type="text" placeholder="Nro de Cuenta" value={newSupplierAccount} onChange={e => setNewSupplierAccount(e.target.value)} className="w-full px-3 py-2 rounded-xl border bg-slate-50 font-bold text-xs" />
                      </div>
                      <div className="space-y-1.5 md:col-span-2">
                        <label className="text-[9px] font-black uppercase tracking-wider text-slate-400">CBU / CVU</label>
                        <input type="text" placeholder="22 dígitos" value={newSupplierCbu} onChange={e => setNewSupplierCbu(e.target.value)} className="w-full px-3 py-2 rounded-xl border bg-slate-50 font-bold text-xs" />
                      </div>
                      <div className="space-y-1.5 md:col-span-4">
                        <label className="text-[9px] font-black uppercase tracking-wider text-slate-400">Alias CBU / CVU</label>
                        <input type="text" placeholder="Alias de la cuenta" value={newSupplierAlias} onChange={e => setNewSupplierAlias(e.target.value)} className="w-full px-3 py-2 rounded-xl border bg-slate-50 font-bold text-xs" />
                      </div>
                    </div>
                  </div>

                  {/* SECCIÓN 5: OBSERVACIONES */}
                  <div className="space-y-3">
                    <h4 className="text-xs font-black text-brand-600 uppercase tracking-wider border-b pb-1">5. Notas y Observaciones</h4>
                    <div className="space-y-1.5">
                      <label className="text-[9px] font-black uppercase tracking-wider text-slate-400">Notas Internas</label>
                      <textarea value={newSupplierNotes} onChange={e => setNewSupplierNotes(e.target.value)} rows={3} placeholder="Condiciones comerciales especiales, horarios de retiro, contactos secundarios..." className="w-full px-3 py-2 rounded-xl border bg-slate-50 font-bold text-xs" />
                    </div>
                  </div>
                </div>

                <div className="border-t pt-4 flex justify-end gap-3">
                  <button type="button" onClick={closeSupplierForm} className="px-5 py-2.5 text-xs font-bold text-slate-500 hover:bg-slate-100 rounded-xl">Cancelar</button>
                  <Button type="submit" className="px-6 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider">Guardar Proveedor</Button>
                </div>
              </form>
            </div>
          )}

          <div className="bg-white rounded-2xl border border-slate-200/60 shadow-sm overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-100 text-[10px] font-black text-slate-400 uppercase tracking-wider">
                  <th className="py-3 px-4">Unidad</th>
                  <th className="py-3 px-4">Proveedor / Razón Social</th>
                  <th className="py-3 px-4">Contacto</th>
                  <th className="py-3 px-4">Ubicación</th>
                  <th className="py-3 px-4">Descuentos y Coeficientes</th>
                  <th className="py-3 px-4">Tiempos y Productos</th>
                  <th className="py-3 px-4">Observaciones</th>
                  <th className="py-3 px-4 text-center">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-bold text-slate-700">
                {suppliers.map(sup => (
                  <tr key={sup.id} className="hover:bg-slate-50/50 transition-colors">
                    {/* Unidad */}
                    <td className="py-3 px-4">
                      <span className={`inline-block text-[9px] font-black uppercase px-2 py-0.5 rounded-full ${
                        sup.business_unit === 'Aquafort' 
                          ? 'bg-blue-50 text-blue-600 border border-blue-100' 
                          : 'bg-emerald-50 text-emerald-600 border border-emerald-100'
                      }`}>
                        {sup.business_unit || 'Zono'}
                      </span>
                    </td>
                    {/* Proveedor / Razón Social */}
                    <td className="py-3 px-4 space-y-0.5">
                      <div className="font-black text-slate-900 text-sm">{sup.name}</div>
                      {sup.legal_name && <div className="text-slate-400 font-bold">{sup.legal_name}</div>}
                      {sup.cuit && <div className="text-[10px] text-slate-400">CUIT: {sup.cuit}</div>}
                    </td>
                    {/* Contacto */}
                    <td className="py-3 px-4 space-y-0.5">
                      {sup.contacts && <div className="text-slate-800">{sup.contacts}</div>}
                      {sup.phone && <div className="text-slate-400 font-medium text-[11px]">{sup.phone}</div>}
                    </td>
                    {/* Ubicación */}
                    <td className="py-3 px-4 space-y-0.5">
                      {sup.address && <div className="text-slate-800">{sup.address}</div>}
                      {sup.locality && <div className="text-slate-400 font-bold text-[10px]">{sup.locality}</div>}
                      {sup.gps_location && (
                        <a 
                          href={sup.gps_location} 
                          target="_blank" 
                          rel="noopener noreferrer" 
                          className="inline-flex items-center gap-0.5 text-[10px] text-brand-600 hover:underline"
                        >
                          📍 Ver GPS
                        </a>
                      )}
                    </td>
                    {/* Costos y Descuentos */}
                    <td className="py-3 px-4 space-y-1 text-[11px]">
                      {sup.bank_details?.bank_name && (
                        <div className="text-slate-600 mb-1 font-black">
                          🏦 {sup.bank_details.bank_name}
                          {sup.bank_details.cbu && <span className="block text-[9px] font-bold text-slate-400 font-mono">CBU: {sup.bank_details.cbu}</span>}
                        </div>
                      )}
                      <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 border-t pt-1 border-slate-100 text-[10px] text-slate-500 font-medium">
                        <div>Dto Lista: <span className="font-bold text-slate-700">{sup.discount_1 || 0}%</span></div>
                        {(sup.discount_2 || 0) > 0 && <div>Dto 2: <span className="font-bold text-slate-700">{sup.discount_2}%</span></div>}
                        {(sup.surcharges || 0) > 0 && <div>Recargos: <span className="font-bold text-red-600">{sup.surcharges}%</span></div>}
                        {(sup.discount_cash || 0) > 0 && <div>Contado: <span className="font-bold text-emerald-600">{sup.discount_cash}%</span></div>}
                        <div>Bonif Coef: <span className="font-bold text-slate-900">{sup.bonus_coef || 1.0}</span></div>
                      </div>
                    </td>
                    {/* Tiempos y Productos */}
                    <td className="py-3 px-4 space-y-0.5">
                      {sup.delivery_time_text ? (
                        <div className="text-slate-800 font-black">{sup.delivery_time_text}</div>
                      ) : (
                        sup.delivery_time_days > 0 && <div className="text-slate-800 font-black">{sup.delivery_time_days} días</div>
                      )}
                      {sup.main_products && (
                        <div className="text-[10px] text-slate-400 font-bold max-w-[150px] truncate" title={sup.main_products}>
                          📦 {sup.main_products}
                        </div>
                      )}
                    </td>
                    {/* Observaciones */}
                    <td className="py-3 px-4">
                      {sup.notes && (
                        <div className="text-[10px] text-slate-400 font-semibold max-w-[200px] line-clamp-3 leading-relaxed" title={sup.notes}>
                          {sup.notes}
                        </div>
                      )}
                    </td>
                    {/* Acciones */}
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-center gap-1.5">
                        <button 
                          onClick={() => startEditSupplier(sup)} 
                          className="p-1.5 text-slate-400 hover:text-brand-600 hover:bg-brand-50 rounded-lg transition-colors cursor-pointer"
                          title="Editar Proveedor"
                          type="button"
                        >
                          <Settings className="w-4 h-4" />
                        </button>
                        <button 
                          onClick={() => handleDeleteSupplier(sup.id)} 
                          className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                          title="Eliminar Proveedor"
                          type="button"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUBTAB 2: LISTAS DE PRECIOS */}
      {activeSubTab === 'pricelists' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 flex justify-between items-center bg-white p-4 rounded-xl border border-slate-200/60 shadow-sm">
              <div>
                <h3 className="font-black text-slate-900 text-sm">Carga de Listas de Costos</h3>
                <p className="text-xs text-slate-400">Cargá masivamente los costos base de fábrica pegando listados CSV/TSV.</p>
              </div>
              <Button onClick={() => setIsPricelistFormOpen(true)} className="rounded-xl gap-1.5 py-2 px-3 text-xs font-black">
                <FileText className="w-3.5 h-3.5" /> Importar Lista
              </Button>
            </div>
            
            {/* USD Exchange Rate Setting Card */}
            <div className="bg-white p-4 rounded-xl border border-slate-200/60 shadow-sm flex flex-col justify-between">
              <div className="flex justify-between items-center">
                <div>
                  <h4 className="font-black text-slate-800 text-[10px] uppercase tracking-wider">Cotización USD</h4>
                  <p className="text-[9px] text-slate-400">Utilizado para convertir listas de costos en USD a ARS.</p>
                </div>
                <span className="text-slate-800 font-mono font-black text-xs bg-slate-100 px-2 py-0.5 rounded-lg border border-slate-200/40">
                  $ {usdExchangeRate}
                </span>
              </div>
              
              <div className="mt-2.5 flex gap-2">
                <input 
                  type="number" 
                  value={tempUsdRate}
                  onChange={e => setTempUsdRate(e.target.value)}
                  placeholder="Cotización"
                  className="px-2.5 py-1.5 rounded-lg border text-xs font-bold w-full bg-slate-50 focus:bg-white outline-none text-slate-800"
                />
                <button
                  type="button"
                  disabled={isUpdatingUsdRate}
                  onClick={async () => {
                    const rate = Number(tempUsdRate);
                    if (isNaN(rate) || rate <= 0) {
                      alert("Ingresá un tipo de cambio válido.");
                      return;
                    }
                    setIsUpdatingUsdRate(true);
                    try {
                      const { error } = await supabase
                        .from('site_settings')
                        .upsert({ id: 'usd_exchange_rate', value: rate.toString(), updated_at: new Date().toISOString() });
                      if (error) throw error;
                      setUsdExchangeRate(rate);
                      alert("Cotización de dólar actualizada correctamente.");
                      loadAllData(true);
                    } catch (err) {
                      alert("Error al actualizar cotización: " + (err as any).message);
                    } finally {
                      setIsUpdatingUsdRate(false);
                    }
                  }}
                  className="bg-brand-600 hover:bg-brand-700 text-white rounded-lg px-2.5 py-1.5 text-xs font-black transition-all flex items-center gap-1 shrink-0"
                >
                  {isUpdatingUsdRate ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Actualizar"}
                </button>
              </div>
            </div>
          </div>

          {isPricelistFormOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-150 max-h-[95vh] overflow-y-auto">
              <form data-shortcut-submit onSubmit={handleImportPriceList} className="bg-white rounded-3xl w-full max-w-2xl shadow-2xl p-6 space-y-6">
                <div className="flex justify-between items-center border-b pb-4">
                  <div>
                    <h3 className="text-xl font-black text-slate-900">Importar Lista de Costos</h3>
                    <p className="text-xs text-slate-500 font-medium">Asociá un Excel pegando los datos ordenados en columnas.</p>
                  </div>
                  <button type="button" onClick={() => setIsPricelistFormOpen(false)} className="p-1 hover:bg-slate-100 rounded-full">
                    <X className="w-5 h-5 text-slate-500" />
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                  <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase tracking-wider text-slate-400">Proveedor *</label>
                    <select
                      required
                      value={selectedSupplierId}
                      onChange={e => setSelectedSupplierId(e.target.value)}
                      className="w-full px-4 py-3 rounded-xl border bg-slate-50 font-bold text-sm text-slate-800"
                    >
                      <option value="">-- Seleccionar --</option>
                      {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </div>
                  <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase tracking-wider text-slate-400">Identificador/Nro de Lista *</label>
                    <input type="text" required placeholder="Ej. L-ROTO-0526" value={newPlNumber} onChange={e => setNewPlNumber(e.target.value)} className="w-full px-4 py-3 rounded-xl border bg-slate-50 font-bold text-sm text-slate-800" />
                  </div>
                  <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase tracking-wider text-slate-400">Moneda *</label>
                    <select
                      required
                      value={newPlCurrency}
                      onChange={e => setNewPlCurrency(e.target.value as any)}
                      className="w-full px-4 py-3 rounded-xl border bg-slate-50 font-bold text-sm text-slate-800"
                    >
                      <option value="ARS">Pesos (ARS)</option>
                      <option value="USD">Dólares (USD)</option>
                    </select>
                  </div>
                  <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase tracking-wider text-slate-400">Fecha de Vigencia</label>
                    <DatePickerDDMMYYYY
                      value={newPlDate}
                      onChange={setNewPlDate}
                      required
                      className="text-sm"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2 p-3 bg-blue-50 text-blue-800 text-xs rounded-xl font-medium border border-blue-100">
                  <HelpCircle className="w-4 h-4 text-blue-600 shrink-0" />
                  <p>
                    Copiá columnas de tu Excel y pegalas abajo. El formato esperado es: 
                    <span className="font-bold font-mono bg-blue-100 px-1 py-0.5 rounded mx-1">SKU , COSTO_LISTA , DTO(opcional) , TIPO_DTO(percentage/fixed) , IVA_PCT(opcional)</span>. 
                    El primer renglón se ignora si contiene títulos de columna.
                  </p>
                </div>

                <div className="space-y-2">
                  <label className="text-[10px] font-black uppercase tracking-wider text-slate-400">Datos del Listado (Pegar aquí)</label>
                  <textarea
                    rows={8}
                    required
                    value={plRawText}
                    onChange={e => setPlRawText(e.target.value)}
                    placeholder="TANQ-500,12000,5,percentage,21&#10;TANQ-1000,24000,10,percentage,21"
                    className="w-full px-4 py-3 rounded-xl border bg-slate-50 font-mono text-xs focus:ring-2 focus:ring-brand-500/20 outline-none"
                  />
                </div>

                <div className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    id="makeActive"
                    checked={newPlActive}
                    onChange={e => setNewPlActive(e.target.checked)}
                    className="rounded text-brand-600 focus:ring-brand-500 cursor-pointer w-4 h-4"
                  />
                  <label htmlFor="makeActive" className="text-xs font-bold text-slate-700 cursor-pointer">Fijar inmediatamente como lista de costos activa para el cálculo de precios.</label>
                </div>

                <div className="border-t pt-4 flex justify-end gap-3">
                  <button type="button" onClick={() => setIsPricelistFormOpen(false)} className="px-5 py-2.5 text-sm font-bold text-slate-500 hover:bg-slate-100 rounded-xl">Cancelar</button>
                  <Button type="submit" disabled={submittingPl} className="px-6 py-2.5 rounded-xl font-bold flex items-center gap-2">
                    {submittingPl ? <Loader2 className="w-4 h-4 animate-spin" /> : <ListPlus className="w-4 h-4" />}
                    {submittingPl ? "Cargando..." : "Importar Artículos"}
                  </Button>
                </div>
              </form>
            </div>
          )}

          <div className="bg-white rounded-xl border border-slate-200/60 shadow-sm overflow-hidden">
            <table className="w-full text-left">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-100">
                  <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400">Proveedor</th>
                  <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400">Identificador</th>
                  <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400">Moneda</th>
                  <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400">Fecha Carga</th>
                  <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400">Estado</th>
                  <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400 text-center">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pricelists.map(pl => {
                  const supplier = suppliers.find(s => s.id === pl.supplier_id);
                  const plCurrency = (pl as any).currency || 'ARS';
                  return (
                    <tr key={pl.id} className="hover:bg-slate-50/40 transition-colors">
                      <td className="px-4 py-2 font-bold text-slate-800 text-xs">{supplier?.name || "Desconocido"}</td>
                      <td className="px-4 py-2 font-bold text-xs text-slate-600">{pl.list_number}</td>
                      <td className="px-4 py-2">
                        <span className={`px-2 py-0.5 rounded text-[9px] font-black ${
                          plCurrency === 'USD' ? 'text-amber-700 bg-amber-50 border border-amber-100' : 'text-blue-700 bg-blue-50 border border-blue-100'
                        }`}>
                          {plCurrency}
                        </span>
                      </td>
                      <td className="px-4 py-2 text-[11px] font-bold text-slate-400">{formatDateDDMMYYYY(pl.created_at)}</td>
                      <td className="px-4 py-2">
                        <span className={`px-2 py-0.5 rounded text-[8px] font-black uppercase tracking-wider ${
                          pl.is_active ? 'text-emerald-700 bg-emerald-50 border border-emerald-100' : 'text-slate-400 bg-slate-50'
                        }`}>
                          {pl.is_active ? 'ACTIVA (Uso Costos)' : 'Histórica'}
                        </span>
                      </td>
                      <td className="px-4 py-2 text-center">
                        <div className="flex items-center justify-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleViewPriceListItems(pl)}
                            className="p-1.5 hover:bg-slate-100 text-slate-500 hover:text-brand-600 rounded-lg transition-colors cursor-pointer"
                            title="Ver Contenido"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          {!pl.is_active && (
                            <button
                              type="button"
                              onClick={() => handleTogglePriceList(pl.id, pl.supplier_id)}
                              className="px-2.5 py-1 bg-brand-50 text-brand-700 border border-brand-100 rounded-lg text-[10px] font-black uppercase tracking-wider hover:bg-brand-600 hover:text-white transition-all cursor-pointer"
                            >
                              Activar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {pricelists.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-6 py-8 text-center text-slate-500 font-medium">No se importaron listas de precios aún.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUBTAB 3: PRECIOS Y FÓRMULAS */}
      {activeSubTab === 'relations' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-xl border border-slate-200/60 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="font-black text-slate-900 text-sm">Márgenes y Fórmulas</h3>
              <p className="text-xs text-slate-400">Configurá si un producto tiene precio manual o dinámico (Costo + Margen).</p>
            </div>
            
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 w-3.5 h-3.5" />
              <input
                type="text"
                placeholder="Buscar por artículo o SKU..."
                value={searchRelationTerm}
                onChange={e => setSearchRelationTerm(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 text-xs rounded-xl border outline-none bg-slate-50 focus:ring-2 focus:ring-brand-500/10 font-bold"
              />
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200/60 shadow-sm overflow-hidden">
            <table className="w-full text-left">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-100">
                  <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400">Producto</th>
                  <th className="px-3 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400">Fórmula</th>
                  <th className="px-3 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400">Proveedor Principal</th>
                  <th className="px-3 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400">Margen Min. (%)</th>
                  <th className="px-3 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400">Margen May. (%)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredProducts.map(p => {
                  const rel = primaryRelationByProductId.get(p.id);
                  const hasAlert = alertProductIds.has(p.id);
                  
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/40 transition-colors">
                      <td className="px-4 py-1.5">
                        <div className="font-bold text-slate-800 text-xs leading-snug flex items-center">
                          {p.name}
                          {hasAlert && (
                            <span 
                              onClick={() => navigateSubTab('alerts')}
                              className="inline-flex items-center text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded text-[8px] font-black uppercase tracking-wider gap-0.5 border border-amber-200 animate-pulse ml-2 cursor-pointer hover:bg-amber-100" 
                              title="Discrepancia de costo pendiente de resolución en Compras"
                            >
                              ⚠️ Alerta Costo
                            </span>
                          )}
                        </div>
                        <div className="text-[9px] font-black text-slate-400 uppercase tracking-wider">{p.sku || "SIN SKU"}</div>
                      </td>
                      <td className="px-3 py-1.5">
                        <select
                          value={p.fixed_price ? "fixed" : "dynamic"}
                          onChange={e => handleTogglePriceFormula(p.id, e.target.value === "fixed")}
                          className={`px-2 py-1 rounded-lg text-[10px] font-black border outline-none ${
                            p.fixed_price ? 'bg-slate-50 text-slate-500 border-slate-200' : 'bg-brand-50 text-brand-700 border-brand-100'
                          }`}
                        >
                          <option value="fixed">Fijo (Manual)</option>
                          <option value="dynamic">Dinámico (Costo+%)</option>
                        </select>
                      </td>
                      <td className="px-3 py-1.5">
                        <select
                          value={rel?.supplier_id || ""}
                          onChange={e => handleRelationChange(p.id, e.target.value, true)}
                          className="px-2 py-1 rounded-lg text-[10px] font-bold border border-slate-200 bg-white outline-none"
                        >
                          <option value="">-- Sin Vincular --</option>
                          {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                        </select>
                      </td>
                      <td className="px-3 py-1.5">
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            value={p.markup_percentage || 0}
                            onChange={e => handleUpdateMarkup(p.id, 'retail', Number(e.target.value))}
                            disabled={p.fixed_price}
                            className="w-12 px-1.5 py-0.5 text-xs font-bold border border-slate-200 rounded text-right focus:ring-1 focus:ring-brand-500/10 disabled:bg-slate-50"
                          />
                          <span className="text-[10px] font-bold text-slate-400">%</span>
                        </div>
                      </td>
                      <td className="px-3 py-1.5">
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            value={p.markup_wholesale_percentage || 0}
                            onChange={e => handleUpdateMarkup(p.id, 'wholesale', Number(e.target.value))}
                            disabled={p.fixed_price}
                            className="w-12 px-1.5 py-0.5 text-xs font-bold border border-slate-200 rounded text-right focus:ring-1 focus:ring-brand-500/10 disabled:bg-slate-50"
                          />
                          <span className="text-[10px] font-bold text-slate-400">%</span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUBTAB 5: HISTORIAL DE COMPRAS */}
      {activeSubTab === 'purchases_history' && (
        <div className="space-y-4 animate-in fade-in duration-150">
          {/* FILTERS PANEL */}
          <div className="bg-slate-50 p-4 rounded-xl border border-slate-200/60 grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="space-y-1 relative">
              <label className="text-[10px] font-black uppercase text-slate-400">Proveedor</label>
              <div className="relative">
                <input
                  type="text"
                  placeholder="Buscar proveedor..."
                  value={supplierSearchText}
                  onFocus={() => setIsSupplierDropdownOpen(true)}
                  onChange={e => {
                    setSupplierSearchText(e.target.value);
                    setIsSupplierDropdownOpen(true);
                    if (e.target.value === "") {
                      setFilterSupplierId("");
                      setHistoryPage(1);
                    }
                  }}
                  className="w-full px-3 py-2 pr-8 rounded-lg border border-slate-200 bg-white font-bold text-xs outline-none focus:border-brand-500"
                />
                {supplierSearchText && (
                  <button
                    type="button"
                    onClick={() => {
                      setSupplierSearchText("");
                      setFilterSupplierId("");
                      setHistoryPage(1);
                      setIsSupplierDropdownOpen(false);
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {isSupplierDropdownOpen && (
                <>
                  <div 
                    className="fixed inset-0 z-10" 
                    onClick={() => setIsSupplierDropdownOpen(false)} 
                  />
                  <div className="absolute left-0 right-0 mt-1 max-h-60 overflow-y-auto bg-white border border-slate-200 rounded-lg shadow-lg z-20 py-1 divide-y divide-slate-50">
                    {suppliers
                      .filter(s => s.name.toLowerCase().includes(supplierSearchText.toLowerCase()))
                      .map(s => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => {
                            setFilterSupplierId(s.id);
                            setSupplierSearchText(s.name);
                            setIsSupplierDropdownOpen(false);
                            setHistoryPage(1);
                          }}
                          className="w-full text-left px-3 py-2 text-xs font-semibold hover:bg-slate-50 text-slate-700 hover:text-brand-600 transition-colors"
                        >
                          {s.name}
                        </button>
                      ))}
                    {suppliers.filter(s => s.name.toLowerCase().includes(supplierSearchText.toLowerCase())).length === 0 && (
                      <div className="px-3 py-2 text-xs text-slate-400 italic">
                        No se encontraron proveedores
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
            
            <div className="space-y-1">
              <label className="text-[10px] font-black uppercase text-slate-400">Tipo de Documento</label>
              <select
                value={filterDocumentType}
                onChange={e => { setFilterDocumentType(e.target.value); setHistoryPage(1); }}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-bold text-xs outline-none focus:border-brand-500"
              >
                <option value="">Todos los tipos</option>
                <option value="Factura">Facturas (FC A)</option>
                <option value="Nota de Crédito">Notas de Crédito (NC)</option>
                <option value="Remito">Remitos / Boletas</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-black uppercase text-slate-400">Nro Factura / Boleta</label>
              <input
                type="text"
                placeholder="Buscar por número..."
                value={searchInvoiceNumber}
                onChange={e => { setSearchInvoiceNumber(e.target.value); setHistoryPage(1); }}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-bold text-xs outline-none focus:border-brand-500"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-black uppercase text-slate-400">OC Asociada</label>
              <input
                type="text"
                placeholder="Buscar por OC..."
                value={searchOC}
                onChange={e => { setSearchOC(e.target.value); setHistoryPage(1); }}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-bold text-xs outline-none focus:border-brand-500"
              />
            </div>
          </div>

          {(() => {
            const filtered = purchases.filter(p => {
              if (filterSupplierId && p.supplier_id !== filterSupplierId) return false;
              if (filterDocumentType && p.document_type !== filterDocumentType) return false;
              if (searchInvoiceNumber) {
                const normInvoiceDb = p.invoice_number.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
                const normSearch = searchInvoiceNumber.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
                if (!normInvoiceDb.includes(normSearch)) return false;
              }
              if (searchOC) {
                const ocCode = p.purchase_orders?.oc_code || '';
                if (!ocCode.toLowerCase().includes(searchOC.toLowerCase())) return false;
              }
              return true;
            });

            const totalCount = filtered.length;
            const limit = 30;
            const totalPages = Math.ceil(totalCount / limit) || 1;
            const startIndex = (historyPage - 1) * limit;
            const paginated = filtered.slice(startIndex, startIndex + limit);

            return (
              <>
                <div className="bg-white rounded-xl border border-slate-200/60 shadow-sm overflow-hidden">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-100">
                        <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400">Proveedor</th>
                        <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400">Tipo</th>
                        <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400">Nro Factura</th>
                        <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400">OC Asociada</th>
                        <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400">Fecha</th>
                        <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400">Monto Total</th>
                        <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400">Monto Pagado</th>
                        <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400">Estado</th>
                        <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400 text-center">Acciones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {paginated.map(p => (
                        <tr key={p.id} className="hover:bg-slate-50/40 transition-colors">
                          <td className="px-4 py-3 font-bold text-slate-800 text-xs">{p.supplier?.name || "Desconocido"}</td>
                          <td className="px-4 py-3">
                            <span className={`px-2 py-0.5 rounded text-[8px] font-black uppercase tracking-wider ${
                              p.document_type === 'Nota de Crédito' ? 'text-rose-700 bg-rose-50 border border-rose-100' :
                              p.document_type === 'Remito' ? 'text-cyan-700 bg-cyan-50 border border-cyan-100' :
                              'text-blue-700 bg-blue-50 border border-blue-100'
                            }`}>
                              {p.document_type || 'Factura'}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-mono text-xs text-slate-600 font-bold">{p.invoice_number}</div>
                            {p.cost_centers && (
                              <div className="text-[10px] text-brand-600 font-extrabold mt-0.5">
                                [{p.cost_centers.code}]
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-500 font-semibold font-mono">
                            {p.purchase_orders?.oc_code || <span className="text-slate-300">S/D</span>}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-500 font-semibold">
                            {formatDateDDMMYYYY(p.purchase_date)}
                          </td>
                          <td className="px-4 py-3 font-black text-xs text-slate-900">
                            {formatPrice(p.total_amount)} <span className="text-[10px] text-slate-400">{p.currency}</span>
                          </td>
                          <td className="px-4 py-3 font-bold text-xs text-emerald-600">
                            {formatPrice(p.paid_amount)} <span className="text-[10px] text-slate-400">{p.currency}</span>
                          </td>
                          <td className="px-4 py-3">
                            <span className={`px-2 py-0.5 rounded text-[8px] font-black uppercase tracking-wider ${
                              p.status === 'Pagado' ? 'text-emerald-700 bg-emerald-50 border border-emerald-100' :
                              p.status === 'Parcial' ? 'text-amber-700 bg-amber-50 border border-amber-100' :
                              p.status === 'Anulado' ? 'text-red-700 bg-red-50 border border-red-100' :
                              'text-slate-500 bg-slate-50 border border-slate-100'
                            }`}>
                              {p.status}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-center space-x-1.5 whitespace-nowrap">
                            <button
                              onClick={() => handleViewPurchaseDetails(p)}
                              className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all inline-flex items-center gap-1"
                            >
                              <Eye className="w-3 h-3" /> Ver
                            </button>
                            <button
                              onClick={() => handleOpenEditPurchase(p)}
                              className="px-2 py-1 bg-brand-50 hover:bg-brand-100 text-brand-700 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all inline-flex items-center gap-1"
                            >
                              <Edit className="w-3 h-3" /> Editar
                            </button>
                          </td>
                        </tr>
                      ))}
                      {paginated.length === 0 && (
                        <tr>
                          <td colSpan={9} className="px-6 py-8 text-center text-slate-500 font-medium">
                            No se encontraron facturas o boletas para los filtros seleccionados.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {/* PAGINATION CONTROLS */}
                {totalPages > 1 && (
                  <div className="flex justify-between items-center bg-slate-50 px-4 py-3 rounded-xl border border-slate-200/60 text-xs">
                    <div className="text-slate-500 font-bold">
                      Mostrando {startIndex + 1} - {Math.min(startIndex + limit, totalCount)} de {totalCount} comprobantes
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => setHistoryPage(prev => Math.max(1, prev - 1))}
                        disabled={historyPage === 1}
                        className="px-3 py-1 bg-white border rounded-lg font-bold hover:bg-slate-50 disabled:opacity-50 disabled:hover:bg-white text-slate-700"
                      >
                        Anterior
                      </button>
                      <span className="px-3 text-slate-600 font-black">
                        Pág {historyPage} de {totalPages}
                      </span>
                      <button
                        onClick={() => setHistoryPage(prev => Math.min(totalPages, prev + 1))}
                        disabled={historyPage === totalPages}
                        className="px-3 py-1 bg-white border rounded-lg font-bold hover:bg-slate-50 disabled:opacity-50 disabled:hover:bg-white text-slate-700"
                      >
                        Siguiente
                      </button>
                    </div>
                  </div>
                )}
              </>
            );
          })()}
        </div>
      )}

      {/* SUBTAB 6: ALERTAS DE COSTOS */}
      {activeSubTab === 'alerts' && (
        <div className="space-y-4 animate-in fade-in duration-150">
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex gap-3 text-amber-900">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <h4 className="font-black text-sm">Discrepancias de Costos Detectadas</h4>
              <p className="text-xs text-amber-800/90 font-semibold mt-1">
                Las compras se comparan con los costos calculados de materiales / compra usados en Resultado diario de entregas. 
                El margen usa ese mismo costo calculado, sin gastos de fabricación. Revisá el cálculo o ignorá la alerta si es un cambio temporal.
              </p>
            </div>
          </div>

          {costAlertsError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{costAlertsError} Los costos y márgenes quedan pendientes hasta poder leer el cálculo.</p>}

          {/* COST ALERTS FILTERS PANEL */}
          <div className="bg-slate-50 p-4 rounded-xl border border-slate-200/60 grid grid-cols-1 md:grid-cols-4 gap-3">
            {/* Searchable Supplier Filter */}
            <div className="space-y-1 relative">
              <label className="text-[10px] font-black uppercase text-slate-400">Proveedor</label>
              <div className="relative">
                <input
                  type="text"
                  placeholder="Filtrar por proveedor..."
                  value={alertSupplierSearchText}
                  onFocus={() => setIsAlertSupplierDropdownOpen(true)}
                  onChange={e => {
                    setAlertSupplierSearchText(e.target.value);
                    setIsAlertSupplierDropdownOpen(true);
                    if (e.target.value === "") {
                      setAlertFilterSupplierId("");
                    }
                  }}
                  className="w-full px-3 py-2 pr-8 rounded-lg border border-slate-200 bg-white font-bold text-xs outline-none focus:border-brand-500"
                />
                {alertSupplierSearchText && (
                  <button
                    type="button"
                    onClick={() => {
                      setAlertSupplierSearchText("");
                      setAlertFilterSupplierId("");
                      setIsAlertSupplierDropdownOpen(false);
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {isAlertSupplierDropdownOpen && (
                <>
                  <div 
                    className="fixed inset-0 z-10" 
                    onClick={() => setIsAlertSupplierDropdownOpen(false)} 
                  />
                  <div className="absolute left-0 right-0 mt-1 max-h-60 overflow-y-auto bg-white border border-slate-200 rounded-lg shadow-lg z-20 py-1 divide-y divide-slate-50">
                    {suppliers
                      .filter(s => s.name.toLowerCase().includes(alertSupplierSearchText.toLowerCase()))
                      .map(s => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => {
                            setAlertFilterSupplierId(s.id);
                            setAlertSupplierSearchText(s.name);
                            setIsAlertSupplierDropdownOpen(false);
                          }}
                          className="w-full text-left px-3 py-2 text-xs font-semibold hover:bg-slate-50 text-slate-700 hover:text-brand-600 transition-colors"
                        >
                          {s.name}
                        </button>
                      ))}
                    {suppliers.filter(s => s.name.toLowerCase().includes(alertSupplierSearchText.toLowerCase())).length === 0 && (
                      <div className="px-3 py-2 text-xs text-slate-400 italic">
                        No se encontraron proveedores
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>

            {/* Product Filter */}
            <div className="space-y-1">
              <label className="text-[10px] font-black uppercase text-slate-400">Buscar Producto</label>
              <input
                type="text"
                placeholder="Nombre o SKU..."
                value={alertSearchQuery}
                onChange={e => setAlertSearchQuery(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-bold text-xs outline-none focus:border-brand-500"
              />
            </div>

            {/* Variation Direction Filter */}
            <div className="space-y-1">
              <label className="text-[10px] font-black uppercase text-slate-400">Variación</label>
              <select
                value={alertVariationFilter}
                onChange={e => setAlertVariationFilter(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-bold text-xs outline-none focus:border-brand-500"
              >
                <option value="all">Todas las variaciones</option>
                <option value="increase">Solo aumentos (+)</option>
                <option value="decrease">Solo disminuciones (-)</option>
              </select>
            </div>

            {/* Sorting Filter */}
            <div className="space-y-1">
              <label className="text-[10px] font-black uppercase text-slate-400">Ordenar por</label>
              <select
                value={alertSortBy}
                onChange={e => setAlertSortBy(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-bold text-xs outline-none focus:border-brand-500"
              >
                <option value="margin_loss">Margen / Pérdida (Peor primero)</option>
                <option value="variation_pct">Variación % (Mayor primero)</option>
                <option value="variation_amount">Variación $ (Monto mayor)</option>
                <option value="date">Fecha (Más reciente)</option>
              </select>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200/60 shadow-sm overflow-hidden">
            <table className="w-full text-left">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-100">
                  <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400">Producto</th>
                  <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400">Origen Alerta</th>
                  <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400 text-right">Costo Calculado</th>
                  <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400 text-right">Costo Factura</th>
                  <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400 text-center">Variación</th>
                  <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400 text-right">Precio Venta</th>
                  <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400 text-right">Resolución Rápida</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {uniqueAlerts.map(alt => {
                  const diffPct = alt.catalog_cost == null ? null : alt.catalog_cost > 0 
                    ? ((alt.purchase_cost - alt.catalog_cost) / alt.catalog_cost) * 100 
                    : 100;
                  
                  return (
                    <tr key={alt.id} className="hover:bg-slate-50/40 transition-colors">
                      <td className="px-4 py-3">
                        <div className="font-bold text-slate-800 text-xs leading-snug">{alt.product?.name || "Producto sin nombre"}</div>
                        <div className="text-[10px] font-mono text-slate-400 font-bold uppercase tracking-wider mt-0.5">{alt.product?.sku || "SIN SKU"}</div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500 font-medium">
                        <div className="font-bold text-slate-700">Factura {alt.purchase?.invoice_number}</div>
                        <div className="text-[10px] text-slate-400 font-semibold">{alt.purchase?.supplier?.name}</div>
                      </td>
                      <td className="px-4 py-3 font-bold text-xs text-slate-500 text-right">
                        {alt.catalog_cost == null ? "Sin costo calculado" : formatPrice(alt.catalog_cost)}
                      </td>
                      <td className="px-4 py-3 font-black text-xs text-slate-900 text-right">
                        {formatPrice(alt.purchase_cost)}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span className={`px-2 py-0.5 rounded text-[9px] font-black ${
                          diffPct != null && diffPct > 0 ? 'text-rose-700 bg-rose-50' : 'text-emerald-700 bg-emerald-50'
                        }`}>
                          {diffPct == null ? 'S/D' : `${diffPct > 0 ? '+' : ''}${diffPct.toFixed(1)}%`}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="font-bold text-xs text-brand-600">
                          {alt.product?.price ? formatPrice(alt.product.price) : "S/D"}
                        </div>
                        {(() => {
                          const price = alt.product?.price || 0;
                          const cost = alt.catalog_cost;
                          if (price <= 0 || cost == null) return null;
                          const profit = price - cost;
                          const marginPct = (profit / price) * 100;
                          
                          if (profit < 0) {
                            return (
                              <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 text-[9px] font-black uppercase tracking-wider animate-pulse">
                                Pérdida ({marginPct.toFixed(0)}%)
                              </span>
                            );
                          } else if (marginPct < 15) {
                            return (
                              <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 text-[9px] font-black uppercase tracking-wider">
                                Poca ({marginPct.toFixed(0)}%)
                              </span>
                            );
                          } else {
                            return (
                              <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[9px] font-black uppercase tracking-wider">
                                Ok ({marginPct.toFixed(0)}%)
                              </span>
                            );
                          }
                        })()}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <Link
                            href="/admin/costos"
                            className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-black uppercase tracking-wider transition-all inline-flex items-center gap-1 shadow-sm"
                          >
                            <Eye className="w-3 h-3" /> Ver cálculo
                          </Link>
                          <button
                            onClick={() => handleResolveAlert(alt, 'Ignorada')}
                            className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-500 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all inline-flex items-center gap-1"
                          >
                            <X className="w-3 h-3" /> Ignorar
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {uniqueAlerts.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-6 py-8 text-center text-slate-500 font-medium">
                      No hay alertas de compras pendientes.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUBTAB 7: PEDIDOS EN ESPERA */}
      {activeSubTab === 'hold_orders' && (
        <div className="space-y-4 animate-in fade-in duration-150">
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex gap-3 text-amber-900">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <h4 className="font-black text-sm">Pedidos en Espera de Stock</h4>
              <p className="text-xs text-amber-800/90 font-semibold mt-1">
                A continuación se listan los pedidos que fueron cargados con estado "En Espera" debido a falta de stock de algún producto. 
                Utilizá este reporte para priorizar las compras de los productos que están bloqueando entregas a clientes.
              </p>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200/60 shadow-sm overflow-hidden">
            <table className="w-full text-left">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-100">
                  <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400">Pedido / Cliente</th>
                  <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400">Fecha Pedido</th>
                  <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400">Producto Faltante</th>
                  <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400">Motivo / Notas</th>
                  <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400 text-right">Monto Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-bold text-slate-700">
                {holdOrders.map(order => (
                  <tr key={order.id} className="hover:bg-slate-50/40 transition-colors">
                    <td className="px-4 py-3">
                      <div className="font-black text-slate-900 text-xs">{order.customer_name}</div>
                      <div className="text-[10px] text-slate-400 font-bold tracking-wider mt-0.5">
                        CÓDIGO: {order.legacy_code || order.id.substring(0, 8)}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500 font-semibold">
                      {order.order_date ? formatDateDDMMYYYY(order.order_date) : 'S/D'}
                    </td>
                    <td className="px-4 py-3">
                      {order.hold_product ? (
                        <div>
                          <span className="inline-flex items-center px-2 py-0.5 bg-rose-50 border border-rose-200 text-rose-700 rounded text-[9.5px] font-black uppercase">
                            {order.hold_product.name}
                          </span>
                          {order.hold_product.sku && (
                            <div className="text-[8.5px] font-mono text-slate-400 font-bold uppercase mt-0.5">
                              SKU: {order.hold_product.sku}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400 italic text-[11px] font-semibold">Sin producto específico</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-650 font-medium">
                      {order.hold_reason || "-"}
                    </td>
                    <td className="px-4 py-3 text-right font-black text-xs text-slate-900">
                      {formatPrice(order.total_amount)}
                    </td>
                  </tr>
                ))}
                {holdOrders.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-6 py-8 text-center text-slate-500 font-medium">
                      No hay pedidos en espera de stock en este momento.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {/* SUBTAB 8: RECLAMOS Y CAMBIOS (EVALUACIÓN DE COMPRAS) */}
      {activeSubTab === 'claims_exchanges' && (
        <div className="space-y-4 animate-in fade-in duration-150">
          <div className="flex justify-between items-center bg-white p-4 rounded-xl border border-slate-200/60 shadow-sm">
            <div>
              <h3 className="font-black text-slate-900 text-sm">Evaluación de Reclamos y Cambios</h3>
              <p className="text-xs text-slate-400">Bandeja de reclamos y cambios de producto reportados por los vendedores.</p>
            </div>
            {/* Search filter */}
            <div className="relative w-64">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
              <input
                type="text"
                placeholder="Buscar por cliente..."
                value={searchClaimTerm}
                onChange={e => setSearchClaimTerm(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-slate-200 focus:ring-2 focus:ring-brand-500/10 bg-slate-50 font-bold text-xs"
              />
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200/60 shadow-sm overflow-hidden">
            <table className="w-full text-left">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-100">
                  <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400">Fecha</th>
                  <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400">Cliente / Pedido</th>
                  <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400">Operación</th>
                  <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400">Estado</th>
                  <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400 text-right">Diferencia</th>
                  <th className="px-4 py-2.5 text-[9px] font-black uppercase tracking-wider text-slate-400 text-center">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-bold text-slate-700 text-xs">
                {claims
                  .filter(c => !searchClaimTerm || c.orders?.customer_name?.toLowerCase().includes(searchClaimTerm.toLowerCase()))
                  .map(claim => (
                    <tr key={claim.id} className="hover:bg-slate-50/40 transition-colors">
                      <td className="px-4 py-3 text-slate-500 font-semibold whitespace-nowrap">
                        {formatDateDDMMYYYY(claim.created_at)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-black text-slate-900">{claim.orders?.customer_name || 'Cliente Desconocido'}</div>
                        <div className="text-[9.5px] text-slate-400 font-bold tracking-wider mt-0.5">
                          PEDIDO ORIGINAL: {claim.orders?.legacy_code || claim.order_id?.substring(0,8)}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-block px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase ${
                          claim.type === 'devolucion' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 
                          claim.type === 'cambio' ? 'bg-blue-50 text-blue-700 border border-blue-200' : 
                          claim.type === 'despacho' ? 'bg-purple-50 text-purple-700 border border-purple-200' :
                          'bg-amber-50 text-amber-700 border border-amber-200'
                        }`}>
                          {claim.type === 'devolucion' ? 'Devolución' : 
                           claim.type === 'cambio' ? 'Cambio' : 
                           claim.type === 'despacho' ? 'Error Despacho' : 'Garantía'}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-block px-2 py-0.5 rounded-full text-[9px] font-black uppercase ${
                          claim.status === 'Abierto' || claim.status === 'Pendiente' ? 'bg-amber-50 text-amber-700 border border-amber-200' :
                          claim.status === 'Resuelto' || claim.status === 'Completado' || claim.status === 'Aprobado' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
                          'bg-red-50 text-red-700 border border-red-200'
                        }`}>
                          {claim.status === 'Pendiente' ? 'Abierto' : 
                           claim.status === 'Completado' || claim.status === 'Aprobado' ? 'Resuelto' : 
                           claim.status || 'Abierto'}
                        </span>
                      </td>
                      <td className={`px-4 py-3 text-right font-black ${
                        claim.difference_amount === 0 ? 'text-slate-800' : 
                        claim.difference_amount > 0 ? 'text-amber-600' : 'text-emerald-600'
                      }`}>
                        {formatPrice(claim.difference_amount)}
                      </td>
                      <td className="px-4 py-3 text-center whitespace-nowrap">
                        <Button 
                          onClick={() => handleViewClaimDetail(claim)} 
                          variant="secondary"
                          size="sm"
                          className="rounded-lg font-black uppercase tracking-wider text-[10px]"
                        >
                          {claim.status === 'Abierto' || claim.status === 'Pendiente' ? 'Evaluar' : 'Ver Detalle'}
                        </Button>
                      </td>
                    </tr>
                  ))}
                {claims.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-6 py-8 text-center text-slate-500 font-medium">
                      No se encontraron reclamos registrados en el sistema.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}


      {/* MODAL DETALLES DE COMPRA */}
      {selectedPurchase && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl w-full max-w-2xl shadow-2xl p-6 space-y-6">
            <div className="flex justify-between items-center border-b pb-4">
              <div>
                <h3 className="text-lg font-black text-slate-900">
                  Comprobante: {selectedPurchase.invoice_number}
                </h3>
                <p className="text-xs text-slate-400 font-semibold mt-0.5">
                  Proveedor: {selectedPurchase.supplier?.name} | Fecha: {formatDateDDMMYYYY(selectedPurchase.purchase_date)}
                </p>
              </div>
              <button 
                type="button" 
                onClick={() => setSelectedPurchase(null)} 
                className="p-1 hover:bg-slate-100 rounded-full"
              >
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>

            {/* Pestañas dentro del detalle */}
            <div className="flex gap-2 border-b pb-1 border-slate-100">
              <button 
                onClick={() => setDetailTab('items')}
                className={`px-4 py-2 text-xs font-black uppercase tracking-wider border-b-2 transition-all ${
                  detailTab === 'items' 
                    ? 'border-brand-600 text-brand-600' 
                    : 'border-transparent text-slate-400 hover:text-slate-600'
                }`}
              >
                Artículos Recibidos
              </button>
              <button 
                onClick={() => setDetailTab('payments')}
                className={`px-4 py-2 text-xs font-black uppercase tracking-wider border-b-2 transition-all ${
                  detailTab === 'payments' 
                    ? 'border-brand-600 text-brand-600' 
                    : 'border-transparent text-slate-400 hover:text-slate-600'
                }`}
              >
                Pagos y Conciliación
              </button>
            </div>

            {detailTab === 'items' && (
              <div className="space-y-4">
                <h4 className="text-xs font-black text-slate-600 uppercase tracking-widest">
                  Artículos del comprobante
                </h4>

                <div className="border border-slate-100 rounded-xl overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-100 font-bold text-slate-400">
                        <th className="px-4 py-2">Producto</th>
                        <th className="px-4 py-2 text-right">Cantidad</th>
                        <th className="px-4 py-2 text-right">Costo Unitario</th>
                        <th className="px-4 py-2 text-right">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {loadingDetail ? (
                        <tr>
                          <td colSpan={4} className="py-8 text-center">
                            <Loader2 className="w-6 h-6 animate-spin mx-auto text-brand-300" />
                          </td>
                        </tr>
                      ) : purchaseItemsDetail.map(item => (
                        <tr key={item.id} className="hover:bg-slate-50/50">
                          <td className="px-4 py-2.5">
                            <div className="font-bold text-slate-800">{item.product?.name || item.product_name || "Artículo sin catálogo"}</div>
                            <div className="text-[10px] font-mono text-slate-400 font-semibold uppercase">{item.product?.sku}</div>
                          </td>
                          <td className="px-4 py-2.5 text-right font-bold text-slate-700">{item.quantity_received ?? item.quantity}</td>
                          <td className="px-4 py-2.5 text-right font-bold text-slate-600">{formatPrice(item.unit_cost)}</td>
                          <td className="px-4 py-2.5 text-right font-black text-slate-900">
                            {formatPrice((item.quantity_received ?? item.quantity) * item.unit_cost)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex justify-between items-center bg-slate-50 p-4 rounded-xl border border-slate-100">
                  <div className="text-xs font-bold text-slate-500">
                    Estado de pago: <span className="font-black text-slate-800 uppercase text-[10px]">{selectedPurchase.status}</span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] font-black text-slate-400 uppercase block">Total Comprobante</span>
                    <span className="text-xl font-black text-slate-900">
                      {formatPrice(selectedPurchase.total_amount)} {selectedPurchase.currency}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {detailTab === 'payments' && (
              <div className="space-y-6">
                <div className="text-xs rounded-xl bg-slate-50 p-3 text-slate-600">Los pagos se registran e imputan desde <a href="/admin/finanzas?tab=flow" className="text-brand-600 underline font-bold">Finanzas → Movimientos</a>. Esta vista conserva el historial.</div>
                {/* Balance summary cards */}
                <div className="grid grid-cols-3 gap-3">
                  <div className="bg-slate-50 border border-slate-200/60 p-3 rounded-xl">
                    <span className="text-[9px] font-black text-slate-400 uppercase">Total Factura</span>
                    <div className="text-xs font-black text-slate-850 mt-0.5">{formatPrice(selectedPurchase.total_amount)} {selectedPurchase.currency}</div>
                  </div>
                  <div className="bg-emerald-50/50 border border-emerald-105 p-3 rounded-xl">
                    <span className="text-[9px] font-black text-emerald-600 uppercase">Monto Pagado</span>
                    <div className="text-xs font-black text-emerald-700 mt-0.5">{formatPrice(selectedPurchase.paid_amount)} {selectedPurchase.currency}</div>
                  </div>
                  <div className="bg-amber-50/50 border border-amber-105 p-3 rounded-xl">
                    <span className="text-[9px] font-black text-amber-600 uppercase">Saldo Restante</span>
                    <div className="text-xs font-black text-amber-700 mt-0.5">
                      {formatPrice(Math.max(0, selectedPurchase.total_amount - selectedPurchase.paid_amount))} {selectedPurchase.currency}
                    </div>
                  </div>
                </div>

                {/* Associated payments table */}
                <div className="space-y-2">
                  <h4 className="text-xs font-black text-slate-600 uppercase tracking-widest">Pagos Realizados</h4>
                  {purchasePaymentsError && <p role="alert" className="text-xs text-red-700">{purchasePaymentsError}</p>}
                  {loadingPayments ? (
                    <div className="py-6 text-center">
                      <Loader2 className="w-5 h-5 animate-spin mx-auto text-brand-500" />
                    </div>
                  ) : associatedPayments.length === 0 ? (
                    <p className="text-xs text-slate-400 italic py-2">No hay pagos registrados para esta compra.</p>
                  ) : (
                    <div className="border border-slate-100 rounded-xl overflow-hidden max-h-36 overflow-y-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-100 font-bold text-slate-400">
                            <th className="px-3 py-1.5">Fecha</th><th className="px-3 py-1.5">Código del pago</th>
                            <th className="px-3 py-1.5">Monto</th>
                            <th className="px-3 py-1.5">Medio</th>
                            <th className="px-3 py-1.5">Detalles</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {associatedPayments.map(pay => (
                            <tr key={pay.id} className="hover:bg-slate-50/30">
                              <td className="px-3 py-2 text-slate-500">
                                {formatDateDDMMYYYY(pay.created_at)}
                              </td><td className="px-3 py-2 font-mono text-xs">{pay.href?<a href={pay.href} className="text-brand-700 underline">{pay.code}</a>:pay.code}</td>
                              <td className="px-3 py-2 font-black text-slate-850">
                                <span className={pay.reversed_at?'line-through text-slate-400':''}>{formatPrice(pay.amount)} {pay.currency}</span>
                                {pay.reversed_at && <span className="ml-1 text-xs text-red-600">Anulado</span>}
                              </td>
                              <td className="px-3 py-2 font-medium text-slate-600">
                                {pay.payment_methods?.name || "Efectivo"}
                              </td>
                              <td className="px-3 py-2 text-slate-500 truncate max-w-[120px]" title={pay.notes}>
                                {pay.notes}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

              </div>
            )}

            <div className="border-t pt-4 flex justify-end">
              <button 
                type="button" 
                onClick={() => setSelectedPurchase(null)} 
                className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-black uppercase tracking-widest rounded-xl transition-all shadow-sm"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
      {/* MODAL EVALUACIÓN DE RECLAMO / CAMBIO */}
      {selectedClaim && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-150 overflow-y-auto">
          <div className="bg-white rounded-3xl w-full max-w-2xl shadow-2xl p-6 my-8 space-y-6">
            <div className="flex justify-between items-center border-b pb-4">
              <div>
                <span className="text-[9px] font-black text-brand-600 uppercase tracking-widest bg-brand-50 border border-brand-100 px-2 py-0.5 rounded-full">
                  Postventa ERP • Estado: {selectedClaim.status === 'Pendiente' ? 'Abierto' : selectedClaim.status || 'Abierto'}
                </span>
                <h3 className="text-xl font-black text-slate-900 mt-2">
                  Evaluar Reclamo / Cambio
                </h3>
                <p className="text-xs text-slate-400 font-semibold mt-0.5">
                  Cliente: {selectedClaim.orders?.customer_name} | Pedido Original: {selectedClaim.orders?.legacy_code || selectedClaim.order_id?.substring(0,8)}
                </p>
              </div>
              <button 
                type="button" 
                onClick={() => setSelectedClaim(null)} 
                className="p-1 hover:bg-slate-100 rounded-full"
              >
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>

            {loadingClaimDetail ? (
              <div className="flex justify-center py-8"><Loader2 className="animate-spin text-brand-600 w-8 h-8" /></div>
            ) : (
              <div className="space-y-6">
                 {/* Reason & Comments */}
                <div className="bg-slate-50 border border-slate-100 p-4 rounded-2xl space-y-4 text-xs">
                  <div>
                    <span className="block text-[9px] font-black text-slate-400 uppercase tracking-widest">Motivo reportado por Vendedor</span>
                    <span className="text-slate-800 font-bold">{selectedClaim.reason || 'Sin motivo específico'}</span>
                  </div>
                  {selectedClaim.specifications && (
                    <div className="border-t border-slate-200/60 pt-2">
                      <span className="block text-[9px] font-black text-slate-400 uppercase tracking-widest">Especificación del Reclamo</span>
                      <span className="text-slate-800 font-bold">{selectedClaim.specifications}</span>
                    </div>
                  )}
                  {selectedClaim.problem_explanation && (
                    <div className="border-t border-slate-200/60 pt-2">
                      <span className="block text-[9px] font-black text-slate-400 uppercase tracking-widest">Explicación del Problema</span>
                      <p className="text-slate-650 font-medium whitespace-pre-wrap">{selectedClaim.problem_explanation}</p>
                    </div>
                  )}
                  {selectedClaim.notes && (
                    <div className="border-t border-slate-200/60 pt-2">
                      <span className="block text-[9px] font-black text-slate-400 uppercase tracking-widest">Aclaraciones adicionales</span>
                      <p className="text-slate-650 font-medium whitespace-pre-wrap">{selectedClaim.notes}</p>
                    </div>
                  )}
                  {selectedClaim.whaticket_link && (
                    <div className="border-t border-slate-200/60 pt-2">
                      <span className="block text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1.5">Conversación / Whaticket</span>
                      <a 
                        href={selectedClaim.whaticket_link} 
                        target="_blank" 
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 hover:text-emerald-800 transition-colors font-bold text-[10px] uppercase tracking-wider border border-emerald-200/50"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        Abrir Conversación Whaticket
                      </a>
                    </div>
                  )}
                  {selectedClaim.attachments && Array.isArray(selectedClaim.attachments) && selectedClaim.attachments.length > 0 && (
                    <div className="border-t border-slate-200/60 pt-2">
                      <span className="block text-[9px] font-black text-slate-400 uppercase tracking-widest mb-2">Fotos o Documentos Adjuntos</span>
                      <div className="grid grid-cols-4 gap-2">
                        {selectedClaim.attachments.map((url: string, i: number) => {
                          const isImg = url.match(/\.(jpeg|jpg|gif|png|webp)/i);
                          return (
                            <a 
                              key={i} 
                              href={url} 
                              target="_blank" 
                              rel="noopener noreferrer" 
                              className="relative group rounded-lg overflow-hidden border border-slate-200 bg-white h-12 flex items-center justify-center hover:shadow-sm transition-all"
                            >
                              {isImg ? (
                                <img src={url} alt={`adjunto-${i}`} className="w-full h-full object-cover" />
                              ) : (
                                <span className="text-[8px] text-slate-500 font-bold uppercase truncate px-1">Ver Doc #{i+1}</span>
                              )}
                            </a>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Contact and Salesperson Information */}
                <div className="bg-slate-50 border border-slate-200/60 p-4 rounded-2xl space-y-3 text-xs">
                  <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                    <h4 className="text-[10px] font-black uppercase text-slate-500 tracking-wider">
                      Datos de Contacto y Vendedor
                    </h4>
                    {selectedClaim.orders?.sellers?.full_name && (
                      <span className="text-[10px] bg-slate-200/80 text-slate-700 font-bold px-2 py-0.5 rounded">
                        Vendedor: {selectedClaim.orders.sellers.full_name}
                      </span>
                    )}
                  </div>
                  
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-slate-700">
                    <div>
                      <span className="block text-[9px] font-black text-slate-400 uppercase tracking-widest">Teléfono Principal</span>
                      {selectedClaim.orders?.clients?.phone_primary ? (
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="font-extrabold text-slate-900">{selectedClaim.orders.clients.phone_primary}</span>
                          <a 
                            href={`https://wa.me/${selectedClaim.orders.clients.phone_primary.replace(/[^0-9]/g, "")}`}
                            target="_blank" 
                            rel="noopener noreferrer"
                            className="text-emerald-600 hover:text-emerald-700 transition-colors font-bold text-[10px] uppercase underline flex items-center gap-0.5"
                          >
                            WhatsApp
                          </a>
                        </div>
                      ) : (
                        <span className="text-slate-400 italic">No registrado</span>
                      )}
                    </div>

                    <div>
                      <span className="block text-[9px] font-black text-slate-400 uppercase tracking-widest">Teléfono Secundario</span>
                      <span className="font-bold text-slate-800">
                        {selectedClaim.orders?.clients?.phone_secondary || <span className="text-slate-400 italic">No registrado</span>}
                      </span>
                    </div>

                    <div className="md:col-span-2">
                      <span className="block text-[9px] font-black text-slate-400 uppercase tracking-widest">Dirección de Entrega / Facturación</span>
                      <p className="font-medium text-slate-800 mt-0.5 font-bold">
                        {selectedClaim.orders?.address} {selectedClaim.orders?.locality ? `, ${selectedClaim.orders.locality}` : ""}
                        {selectedClaim.orders?.clients?.billing_address && (
                          <span className="block text-[10px] text-slate-400 font-normal mt-0.5 font-medium">
                            Facturación: {selectedClaim.orders.clients.billing_address}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Resolution Message / Client Response */}
                <div className="bg-slate-50 border border-slate-200 p-4 rounded-2xl space-y-2">
                  <span className="block text-[10px] font-black text-slate-500 uppercase tracking-wider">
                    Mensaje de Resolución / Respuesta al Cliente
                  </span>
                  
                  {selectedClaim.status === 'Abierto' || selectedClaim.status === 'Pendiente' ? (
                    <div className="space-y-2">
                      <textarea
                        value={resolutionMessage}
                        onChange={(e) => setResolutionMessage(e.target.value)}
                        placeholder="Escriba la respuesta o resolución oficial que recibirá el cliente (ej: Reclamo aprobado, se coordinó entrega de cambio)..."
                        className="w-full min-h-[90px] p-3 text-xs font-bold border border-slate-200 rounded-xl focus:ring-4 focus:ring-brand-500/10 bg-white"
                      />
                      <div className="flex gap-2 justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            setResolutionMessage(
                              `Estimado cliente, su reclamo por el pedido #${selectedClaim.orders?.legacy_code || selectedClaim.order_id?.substring(0,8)} ha sido APROBADO. Nos contactaremos a la brevedad para coordinar la entrega.`
                            );
                          }}
                          className="px-2.5 py-1 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg text-[9px] font-black uppercase text-slate-600 tracking-wider transition-colors"
                        >
                          Cargar Plantilla Aprobado
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setResolutionMessage(
                              `Estimado cliente, lamentamos informarle que su reclamo por el pedido #${selectedClaim.orders?.legacy_code || selectedClaim.order_id?.substring(0,8)} ha sido RECHAZADO por el siguiente motivo: `
                            );
                          }}
                          className="px-2.5 py-1 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg text-[9px] font-black uppercase text-slate-600 tracking-wider transition-colors"
                        >
                          Cargar Plantilla Rechazado
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="bg-white p-3 rounded-xl border border-slate-150 text-xs text-slate-700 font-bold whitespace-pre-wrap">
                      {selectedClaim.resolution_message || <span className="text-slate-400 italic">No se registró un mensaje de resolución.</span>}
                    </div>
                  )}
                </div>

                {/* Return Items */}
                {claimReturnItems.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Productos que el cliente Devuelve</h4>
                    <div className="border border-slate-100 rounded-2xl divide-y divide-slate-50 overflow-hidden bg-white text-xs">
                      {claimReturnItems.map(item => (
                        <div key={item.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 font-bold">
                          <div>
                            <span className="block text-slate-800">{item.products?.name}</span>
                            <span className="block text-[10px] text-slate-400 font-bold">
                              SKU: {item.products?.sku || 'N/A'} • Cantidad: {item.quantity} un.
                            </span>
                          </div>
                          
                          <div className="flex items-center gap-2">
                            <span className="text-[9px] font-black text-slate-400 uppercase">Destino Físico:</span>
                            <select
                              value={item.restock_action}
                              disabled={selectedClaim.status !== 'Abierto' && selectedClaim.status !== 'Pendiente'}
                              onChange={async (e) => {
                                const val = e.target.value;
                                setClaimReturnItems(claimReturnItems.map(ri => ri.id === item.id ? { ...ri, restock_action: val } : ri));
                                await supabase.from("return_items").update({ restock_action: val }).eq("id", item.id);
                              }}
                              className="px-2 py-1 bg-slate-50 border border-slate-100 rounded-lg text-xs font-bold"
                            >
                              <option value="reingreso_stock">Reingreso a Stock</option>
                              <option value="descarte_defectuoso">Descarte por Defectuoso (Merma)</option>
                            </select>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Search / Add Products for Change */}
                {(selectedClaim.status === 'Abierto' || selectedClaim.status === 'Pendiente') && (
                  <div className="space-y-2">
                    <h4 className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Buscar y Agregar Productos de Cambio</h4>
                    <div className="relative">
                      <div className="relative z-10">
                        <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                        <input
                          type="text"
                          placeholder="Buscar producto por nombre o SKU..."
                          value={exchangeSearchQuery}
                          onFocus={() => setShowProductDropdown(true)}
                          onChange={(e) => {
                            setExchangeSearchQuery(e.target.value);
                            setShowProductDropdown(true);
                          }}
                          className="w-full pl-11 pr-10 py-2.5 rounded-xl border border-slate-100 focus:ring-4 focus:ring-brand-500/10 bg-slate-50 font-bold text-xs"
                        />
                        {exchangeSearchQuery && (
                          <button
                            type="button"
                            onClick={() => {
                                setExchangeSearchQuery("");
                                setShowProductDropdown(false);
                            }}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-650"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        )}
                      </div>

                      {showProductDropdown && (
                        <>
                          <div 
                            className="fixed inset-0 z-0 cursor-default" 
                            onClick={() => setShowProductDropdown(false)} 
                          />
                          <div className="absolute z-20 w-full mt-1.5 bg-white border border-slate-200 rounded-2xl shadow-xl max-h-48 overflow-y-auto divide-y divide-slate-100 animate-in fade-in slide-in-from-top-1 duration-150">
                            {products
                              .filter(p => 
                                !exchangeSearchQuery ||
                                p.name.toLowerCase().includes(exchangeSearchQuery.toLowerCase()) ||
                                (p.sku && p.sku.toLowerCase().includes(exchangeSearchQuery.toLowerCase()))
                              )
                              .slice(0, 50)
                              .map(p => (
                                <button
                                  key={p.id}
                                  type="button"
                                  onClick={() => {
                                    handleAddClaimExchangeItem(p);
                                    setExchangeSearchQuery("");
                                    setShowProductDropdown(false);
                                  }}
                                  className="w-full flex items-center justify-between p-3 text-left hover:bg-slate-50 transition-colors cursor-pointer"
                                >
                                  <div>
                                    <span className="block font-black text-slate-800 text-xs">{p.name}</span>
                                    <span className="block text-[10px] text-slate-400 font-bold uppercase mt-0.5">
                                      SKU: {p.sku || 'N/A'}
                                    </span>
                                  </div>
                                  <span className="font-black text-brand-600 text-xs shrink-0 pl-3">
                                    {formatPrice(p.price || 0)}
                                  </span>
                                </button>
                              ))}
                            {products.filter(p => 
                              !exchangeSearchQuery ||
                              p.name.toLowerCase().includes(exchangeSearchQuery.toLowerCase()) ||
                              (p.sku && p.sku.toLowerCase().includes(exchangeSearchQuery.toLowerCase()))
                            ).length === 0 && (
                              <div className="p-4 text-center text-slate-400 text-xs font-semibold">
                                No se encontraron productos.
                              </div>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {/* Exchange Items */}
                {claimExchangeItems.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Productos que se entregan a Cambio</h4>
                    <div className="border border-slate-100 rounded-2xl divide-y divide-slate-50 overflow-hidden bg-white text-xs">
                      {claimExchangeItems.map(item => {
                        const isPending = selectedClaim.status === 'Abierto' || selectedClaim.status === 'Pendiente';
                        return (
                          <div key={item.id} className="p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-4 font-bold">
                            <div className="flex-1">
                              <span className="block text-slate-800">{item.products?.name}</span>
                              <span className="block text-[10px] text-slate-400 font-bold">
                                SKU: {item.products?.sku || 'N/A'}
                              </span>
                            </div>
                            
                            {isPending ? (
                              <div className="flex items-center gap-4">
                                <div className="flex items-center gap-1">
                                  <span className="text-[9px] font-black text-slate-400 uppercase">Cant:</span>
                                  <input
                                    type="number"
                                    value={item.quantity}
                                    onChange={(e) => handleUpdateClaimExchangeQty(item.id, parseInt(e.target.value) || 1)}
                                    className="w-14 px-2 py-1 rounded-lg border border-slate-100 font-black text-xs text-center"
                                  />
                                </div>
                                <div className="flex items-center gap-1">
                                  <span className="text-[9px] font-black text-slate-400 uppercase">Precio:</span>
                                  <input
                                    type="number"
                                    value={item.unit_price}
                                    onChange={(e) => handleUpdateClaimExchangePrice(item.id, parseFloat(e.target.value) || 0)}
                                    className="w-20 px-2 py-1 rounded-lg border border-slate-100 font-black text-xs text-center text-brand-600"
                                  />
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveClaimExchangeItem(item.id)}
                                  className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            ) : (
                              <div className="text-right">
                                <span className="block text-slate-800">{item.quantity} un.</span>
                                <span className="block text-[10px] text-slate-400 font-bold">{formatPrice(item.unit_price)} c/u</span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Rejection Reason display */}
                {selectedClaim.status === 'Rechazado' && selectedClaim.rejection_reason && (
                  <div className="p-4 bg-red-50 border border-red-150 rounded-2xl space-y-1.5 text-xs text-red-700 font-bold">
                    <span className="block text-[10px] uppercase text-red-500 tracking-wider">Motivo de Rechazo:</span>
                    <p className="font-extrabold">{selectedClaim.rejection_reason}</p>
                  </div>
                )}

                {/* Accounting settlement */}
                {(selectedClaim.status === 'Abierto' || selectedClaim.status === 'Pendiente') && (
                  <div className="p-4 bg-slate-50 border border-slate-100 rounded-2xl space-y-4 text-xs font-bold">
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500 uppercase text-[10px] tracking-wider">Monto de Liquidación Final:</span>
                      <span className={`text-sm font-black ${
                        calculatedDifferenceAmount === 0 ? 'text-slate-800' :
                        calculatedDifferenceAmount > 0 ? 'text-amber-600' : 'text-emerald-600'
                      }`}>
                        {calculatedDifferenceAmount === 0 ? '$0,00' : 
                         calculatedDifferenceAmount > 0 ? `Cliente paga diferencia de: ${formatPrice(calculatedDifferenceAmount)}` : 
                         `Reembolso a favor de cliente: ${formatPrice(Math.abs(calculatedDifferenceAmount))}`}
                      </span>
                    </div>

                    {calculatedDifferenceAmount !== 0 && (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-slate-200/60">
                        <div className="space-y-1.5">
                          <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Método de Imputación</label>
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => setEvalSettlementMethod('caja')}
                              className={`px-3 py-2 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all border ${
                                evalSettlementMethod === 'caja' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-500 border-slate-150 hover:bg-slate-50'
                              }`}
                            >
                              Efectivo / Caja
                            </button>
                            <button
                              type="button"
                              disabled={!selectedClaim.orders?.client_id}
                              onClick={() => setEvalSettlementMethod('cuenta_corriente')}
                              className={`px-3 py-2 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all border ${
                                evalSettlementMethod === 'cuenta_corriente' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-500 border-slate-150 hover:bg-slate-50 disabled:opacity-30'
                              }`}
                              title={!selectedClaim.orders?.client_id ? "El pedido no tiene cliente registrado para Cuenta Corriente" : ""}
                            >
                              Cta. Corriente
                            </button>
                          </div>
                        </div>

                        {evalSettlementMethod === 'caja' && (
                          <div className="space-y-1.5">
                            <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Medio de Pago</label>
                            <select
                              value={evalPaymentMethodId}
                              onChange={(e) => setEvalPaymentMethodId(e.target.value)}
                              className="w-full px-3 py-2 bg-white border border-slate-150 rounded-xl text-xs font-bold text-slate-700"
                            >
                              {paymentMethods.map(pm => (
                                <option key={pm.id} value={pm.id}>{pm.name}</option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Actions */}
                <div className="flex flex-col sm:flex-row gap-3 pt-4 border-t justify-end">
                  <Button 
                    type="button"
                    onClick={() => setSelectedClaim(null)} 
                    variant="outline"
                    className="rounded-xl px-5 py-2.5 font-bold text-xs uppercase"
                  >
                    Cerrar
                  </Button>
                  
                  {(selectedClaim.status === 'Abierto' || selectedClaim.status === 'Pendiente') && (
                    <>
                      <Button 
                        type="button"
                        onClick={() => handleRejectClaim(selectedClaim.id)} 
                        variant="secondary"
                        disabled={evaluatingClaimId !== null}
                        className="rounded-xl px-5 py-2.5 font-bold text-xs uppercase text-red-600 bg-red-50 hover:bg-red-100 hover:text-red-700"
                      >
                        {evaluatingClaimId === selectedClaim.id ? <Loader2 className="animate-spin w-4 h-4" /> : "Rechazar Reclamo"}
                      </Button>
                      <Button 
                        type="button"
                        onClick={() => handleApproveClaim(selectedClaim)} 
                        disabled={evaluatingClaimId !== null}
                        className="rounded-xl px-6 py-2.5 font-black text-xs uppercase tracking-widest gap-1.5"
                      >
                        {evaluatingClaimId === selectedClaim.id ? <Loader2 className="animate-spin w-4 h-4" /> : (
                          <>
                            <CheckCircle2 className="w-4 h-4" /> Aprobar Reclamo / Cambio
                          </>
                        )}
                      </Button>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB: RECETAS (BOM) */}
      {activeSubTab === 'boms' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left panel: List of manufactured/assembled products */}
          <div className="lg:col-span-1 bg-white p-6 rounded-2xl border border-slate-200/60 shadow-sm space-y-4">
            <div className="flex justify-between items-center mb-1">
              <h3 className="font-black text-slate-900 text-sm">Productos</h3>
            </div>
            
            {/* Filter buttons */}
            <div className="flex bg-slate-100 p-0.5 rounded-xl border border-slate-200/40">
              <button
                type="button"
                onClick={() => setBomFilterType('production')}
                className={`flex-1 py-1 text-[10px] font-black uppercase tracking-wider rounded-lg transition-all ${
                  bomFilterType === 'production' ? 'bg-white text-brand-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Fabricados
              </button>
              <button
                type="button"
                onClick={() => setBomFilterType('comprado')}
                className={`flex-1 py-1 text-[10px] font-black uppercase tracking-wider rounded-lg transition-all ${
                  bomFilterType === 'comprado' ? 'bg-white text-brand-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Comprados
              </button>
              <button
                type="button"
                onClick={() => setBomFilterType('all')}
                className={`flex-1 py-1 text-[10px] font-black uppercase tracking-wider rounded-lg transition-all ${
                  bomFilterType === 'all' ? 'bg-white text-brand-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Todos
              </button>
            </div>
            
            <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
              {products
                .filter(p => {
                  if (p.is_generic) return false;
                  if (bomFilterType === 'production') return p.production_type === 'fabricado' || p.production_type === 'ensamblado';
                  if (bomFilterType === 'comprado') return p.production_type === 'comprado';
                  return true;
                })
                .map(p => (
                  <button
                    key={p.id}
                    onClick={() => {
                      setSelectedBomProductId(p.id);
                      fetchBom(p.id);
                    }}
                    className={`w-full text-left p-3.5 rounded-xl border transition-all flex items-center justify-between ${
                      selectedBomProductId === p.id 
                        ? 'border-brand-500 bg-brand-50/40 shadow-sm' 
                        : 'border-slate-100 hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0 flex-1 mr-2">
                      <span className="text-[8px] font-black text-brand-600 uppercase tracking-wider block mb-0.5">
                        {p.production_type === 'fabricado' ? 'Fabricado' : p.production_type === 'ensamblado' ? 'Ensamblado' : 'Comprado'}
                      </span>
                      <span className="text-[11px] font-bold text-slate-800 block truncate">{p.name}</span>
                      <span className="text-[9px] text-slate-400 font-mono">{p.sku || 'SIN SKU'}</span>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <span className="text-xs font-black text-slate-700 block">
                        {formatPrice(p.cost_price || 0)}
                      </span>
                      <span className="text-[9px] text-slate-400 font-semibold block">Costo unitario</span>
                    </div>
                  </button>
                ))}
              {products.filter(p => {
                if (p.is_generic) return false;
                if (bomFilterType === 'production') return p.production_type === 'fabricado' || p.production_type === 'ensamblado';
                if (bomFilterType === 'comprado') return p.production_type === 'comprado';
                return true;
              }).length === 0 && (
                <div className="p-8 text-center text-slate-400 text-xs font-semibold">
                  No hay productos para el filtro seleccionado.
                </div>
              )}
            </div>
          </div>

          {/* Right panel: BOM Details and Editor */}
          <div className="lg:col-span-2 space-y-6">
            {selectedBomProductId ? (
              <>
                {/* Cost Summary Card */}
                <div className="bg-white p-6 rounded-2xl border border-slate-200/60 shadow-sm">
                  <div className="flex justify-between items-start mb-6">
                    <div>
                      <span className="text-[9px] font-black text-brand-600 uppercase tracking-widest block">Desglose de Costos</span>
                      <h2 className="text-lg font-black text-slate-900 tracking-tight">
                        {products.find(p => p.id === selectedBomProductId)?.name}
                      </h2>
                      <span className="text-xs font-bold text-slate-400">SKU: {products.find(p => p.id === selectedBomProductId)?.sku || '-'}</span>
                    </div>
                    
                    <div className="text-right">
                      <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest block">Precio de Venta</span>
                      <span className="text-base font-black text-slate-900">
                        {formatPrice(products.find(p => p.id === selectedBomProductId)?.price || 0)}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-4 gap-4 p-4 bg-slate-50 rounded-2xl border border-slate-100 shadow-inner">
                    <div className="space-y-1">
                      <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">Costo Componentes</span>
                      <span className="text-sm font-bold text-slate-700 block font-mono">
                        {formatPrice(
                          bomComponents.reduce((sum, item) => 
                            sum + ((item.component?.cost_price || 0) * item.quantity * (1 + (item.waste_percentage || 0) / 100))
                          , 0)
                        )}
                      </span>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">Mano de Obra</span>
                      <span className="text-sm font-bold text-slate-700 block font-mono">
                        {formatPrice(parseFloat(bomLaborCost) || 0)}
                      </span>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">Gastos Overhead</span>
                      <span className="text-sm font-bold text-slate-700 block font-mono">
                        {formatPrice(parseFloat(bomOverheadCost) || 0)}
                      </span>
                    </div>
                    <div className="space-y-1 border-t md:border-t-0 md:border-l border-slate-200 pt-2 md:pt-0 md:pl-4">
                      {isBomProductComprado ? (
                        <>
                          <span className="text-[9px] font-black text-brand-600 uppercase tracking-wider block">Costo Fab. Simulado</span>
                          <span className="text-base font-black text-brand-600 block font-mono" title="Costo de producción estimado">
                            {formatPrice(bomSimulatedCost)}
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="text-[9px] font-black text-brand-600 uppercase tracking-wider block">Costo Unitario Total</span>
                          <span className="text-base font-black text-brand-600 block font-mono">
                            {formatPrice(currentBomProduct?.cost_price || 0)}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {isBomProductComprado && currentBomProduct && (
                    <div className="mt-4 p-4 rounded-xl border border-slate-100 bg-slate-50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 shadow-inner">
                      <div className="flex items-center gap-3">
                        <div className={`p-2.5 rounded-xl ${
                          bomSimulatedCost < (currentBomProduct.cost_price || 0) ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-200/60 text-slate-600'
                        }`}>
                          <Scale className="w-5 h-5" />
                        </div>
                        <div>
                          <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 block">Análisis de Conveniencia (Make vs. Buy)</span>
                          <span className="text-xs font-bold text-slate-800 block">
                            Costo de Compra Actual: <span className="font-mono">{formatPrice(currentBomProduct.cost_price || 0)}</span>
                          </span>
                          <span className="text-[10px] font-semibold text-slate-500 block">
                            {bomSimulatedCost < (currentBomProduct.cost_price || 0) ? (
                              <span className="text-emerald-600 font-black">
                                ¡Conviene fabricar! Ahorro unitario de {formatPrice((currentBomProduct.cost_price || 0) - bomSimulatedCost)} ({(((currentBomProduct.cost_price || 0) - bomSimulatedCost) / (currentBomProduct.cost_price || 1) * 100).toFixed(1)}%)
                              </span>
                            ) : (
                              <span className="text-slate-500 font-bold">
                                Conviene comprar. Fabricarlo internamente costaría {formatPrice(bomSimulatedCost - (currentBomProduct.cost_price || 0))} más.
                              </span>
                            )}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handlePromoteToFabricado(currentBomProduct.id)}
                        className="sm:self-center px-3 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-xl text-[10px] font-black uppercase tracking-wider transition-colors shadow-sm cursor-pointer"
                      >
                        Cambiar a Fabricado
                      </button>
                    </div>
                  )}

                  {/* Edit Direct Costs (Mano de Obra, Overhead) */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-6 pt-6 border-t border-slate-100 items-end">
                    <div className="space-y-1">
                      <label className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">Costo Mano de Obra (ARS)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
                        value={bomLaborCost}
                        onChange={e => setBomLaborCost(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">Gastos Indirectos / Overhead (ARS)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
                        value={bomOverheadCost}
                        onChange={e => setBomOverheadCost(e.target.value)}
                      />
                    </div>
                    <div>
                      <Button
                        type="button"
                        onClick={handleSaveBomCosts}
                        disabled={savingBomCosts}
                        className="w-full h-9 rounded-xl font-bold text-xs uppercase"
                      >
                        {savingBomCosts ? <Loader2 className="animate-spin w-4 h-4 mx-auto" /> : "Guardar Costos"}
                      </Button>
                    </div>
                  </div>
                </div>

                {/* Recipe Editor Card */}
                <div className="bg-white p-6 rounded-2xl border border-slate-200/60 shadow-sm space-y-6">
                  <h3 className="font-black text-slate-900 text-sm">Componentes de la Receta (BOM)</h3>
                  
                  {/* Form to add component */}
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 p-4 bg-slate-50 rounded-2xl border border-slate-100">
                    <div className="sm:col-span-2 space-y-1 relative" onClick={e => e.stopPropagation()}>
                      <label className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">Buscar Componente / Insumo</label>
                      <input
                        type="text"
                        placeholder="Seleccionar un componente..."
                        value={componentSearchQuery}
                        onChange={e => {
                          setComponentSearchQuery(e.target.value);
                          setShowComponentSearchDropdown(true);
                        }}
                        onFocus={() => {
                          setShowComponentSearchDropdown(true);
                          setComponentSearchQuery("");
                        }}
                        onBlur={() => {
                          setTimeout(() => {
                            setShowComponentSearchDropdown(false);
                            const matched = products.find(p => p.id === selectedComponentId);
                            if (matched) {
                              setComponentSearchQuery((matched.sku ? `[${matched.sku}] ` : '') + matched.name);
                            } else {
                              setComponentSearchQuery("");
                            }
                          }, 200);
                        }}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/10 transition-all cursor-pointer pr-8"
                      />
                      <Search className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />

                      {showComponentSearchDropdown && (
                        <div className="absolute left-0 right-0 mt-1 max-h-60 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-lg z-50 py-1">
                          {(() => {
                            const query = componentSearchQuery.toLowerCase().trim();
                            const filtered = products.filter(p => {
                              // Must not be the parent product itself
                              if (p.id === selectedBomProductId) return false;
                              // Must be an insumo
                              const isInsumo = p.is_insumo || p.category === 'Insumos' || p.category === 'Materia Prima';
                              if (!isInsumo) return false;

                              const nameMatch = p.name.toLowerCase().includes(query);
                              const skuMatch = p.sku ? p.sku.toLowerCase().includes(query) : false;
                              return nameMatch || skuMatch;
                            });

                            if (filtered.length === 0) {
                              return (
                                <div className="px-4 py-2 text-xs text-slate-500 italic">
                                  No se encontraron insumos
                                </div>
                              );
                            }

                            return filtered.map(p => (
                              <button
                                key={p.id}
                                type="button"
                                onMouseDown={() => {
                                  setSelectedComponentId(p.id);
                                  setComponentSearchQuery((p.sku ? `[${p.sku}] ` : '') + p.name);
                                  setShowComponentSearchDropdown(false);
                                }}
                                className={`w-full px-4 py-2.5 text-left text-xs font-bold transition-all block border-b border-slate-50 last:border-0 ${
                                  selectedComponentId === p.id
                                    ? 'bg-brand-50 text-brand-700 font-black'
                                    : 'text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                <div className="flex justify-between items-center">
                                  <div className="flex flex-col">
                                    <span className="leading-tight">{p.name}</span>
                                    {p.sku && (
                                      <span className="text-[9px] text-slate-400 font-mono mt-0.5">SKU: {p.sku}</span>
                                    )}
                                  </div>
                                  <span className="text-[9px] text-slate-500 font-mono flex-shrink-0 ml-2">
                                    Costo: {formatPrice(p.cost_price || 0)}
                                  </span>
                                </div>
                              </button>
                            ));
                          })()}
                        </div>
                      )}
                    </div>

                    <div className="space-y-1">
                      <label className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">Cant. Requerida</label>
                      <input
                        type="number"
                        step="0.001"
                        min="0.001"
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
                        value={bomComponentQuantity}
                        onChange={e => setBomComponentQuantity(e.target.value)}
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">% Merma / Desperdicio</label>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
                        value={bomComponentWaste}
                        onChange={e => setBomComponentWaste(e.target.value)}
                      />
                    </div>

                    <div className="sm:col-span-4 flex justify-end">
                      <Button
                        type="button"
                        onClick={handleAddBomComponent}
                        className="rounded-xl px-5 py-2.5 font-bold text-xs uppercase"
                      >
                        Agregar Componente
                      </Button>
                    </div>
                  </div>

                  {/* List of current components */}
                  <div className="overflow-x-auto">
                    {loadingBom ? (
                      <div className="flex justify-center p-8">
                        <Loader2 className="animate-spin text-brand-600 w-6 h-6" />
                      </div>
                    ) : (
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-100">
                            <th className="py-3 text-[9px] font-black text-slate-400 uppercase tracking-widest">SKU</th>
                            <th className="py-3 text-[9px] font-black text-slate-400 uppercase tracking-widest">Componente</th>
                            <th className="py-3 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Cant. Necesaria</th>
                            <th className="py-3 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Merma</th>
                            <th className="py-3 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Costo Unit. Componente</th>
                            <th className="py-3 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Costo Total</th>
                            <th className="py-3 text-[9px] font-black text-slate-400 uppercase tracking-widest text-center">Acciones</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                          {bomComponents.map(item => {
                            const unitCost = item.component?.cost_price || 0;
                            const totalQty = item.quantity * (1 + (item.waste_percentage || 0) / 100);
                            const totalCost = unitCost * totalQty;

                            return (
                              <tr key={item.id} className="text-xs hover:bg-slate-50/50 transition-colors">
                                <td className="py-3.5 font-mono text-[10px] text-slate-500">{item.component?.sku || '-'}</td>
                                <td className="py-3.5 font-bold text-slate-700">{item.component?.name || 'Producto no encontrado'}</td>
                                <td className="py-3.5 text-right font-semibold text-slate-700">{item.quantity}</td>
                                <td className="py-3.5 text-right font-semibold text-slate-500">{item.waste_percentage}%</td>
                                <td className="py-3.5 text-right font-mono text-slate-600">{formatPrice(unitCost)}</td>
                                <td className="py-3.5 text-right font-bold text-brand-600">{formatPrice(totalCost)}</td>
                                <td className="py-3.5 text-center">
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteBomComponent(item.id)}
                                    className="p-1.5 hover:bg-red-50 text-red-500 rounded-lg transition-colors"
                                    title="Eliminar de receta"
                                  >
                                    <Trash2 className="w-4 h-4 mx-auto" />
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                          {bomComponents.length === 0 && (
                            <tr>
                              <td colSpan={8} className="py-8 text-center text-slate-400 text-xs">
                                Esta receta está vacía. Sumá componentes arriba para comenzar.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              </>
            ) : (
              <div className="bg-white p-12 rounded-2xl border border-slate-200/60 shadow-sm text-center text-slate-400 text-xs">
                Seleccioná un producto de producción de la izquierda para ver su receta.
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB: ORDENES DE PRODUCCION */}
      {activeSubTab === 'production' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Form and stock check panel */}
          <div className="lg:col-span-2 bg-white p-6 rounded-2xl border border-slate-200/60 shadow-sm space-y-6">
            <h3 className="font-black text-slate-900 text-sm">Registrar Nueva Producción / Armado</h3>
            
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2 space-y-1">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Producto a Fabricar / Ensamblar</label>
                <select
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
                  value={prodProductId}
                  onChange={e => {
                    setProdProductId(e.target.value);
                    loadProductionBom(e.target.value);
                  }}
                >
                  <option value="">Seleccionar un producto terminado...</option>
                  {products
                    .filter(p => p.production_type === 'fabricado' || p.production_type === 'ensamblado')
                    .map(p => (
                      <option key={p.id} value={p.id}>
                        {p.sku ? `[${p.sku}] ` : ''}{p.name}
                      </option>
                    ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Cantidad a Producir</label>
                <input
                  type="number"
                  step="1"
                  min="1"
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
                  value={prodQuantity}
                  onChange={e => setProdQuantity(e.target.value)}
                />
              </div>

              <div className="sm:col-span-3 space-y-1">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Notas de Producción / Observaciones</label>
                <textarea
                  placeholder="Ej: Lote de producción nº 104, usando pigmentos alternativos..."
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium h-20 resize-none"
                  value={prodNotes}
                  onChange={e => setProdNotes(e.target.value)}
                />
              </div>
            </div>

            {prodProductId && prodComponents.length > 0 && (
              <div className="space-y-4 pt-4 border-t border-slate-100">
                <div className="flex justify-between items-center">
                  <h4 className="font-black text-slate-900 text-xs">Simulación y Swaps de Insumos</h4>
                  <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider text-right">
                    Selecciona qué variante/color del stock real deseas consumir.
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-150">
                        <th className="py-2 text-[9px] font-black text-slate-400 uppercase tracking-widest">Insumo Receta</th>
                        <th className="py-2 text-[9px] font-black text-slate-400 uppercase tracking-widest">Uso</th>
                        <th className="py-2 text-[9px] font-black text-slate-400 uppercase tracking-widest">Swapear por Variante / Color / Proveedor</th>
                        <th className="py-2 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Cant. Unitaria</th>
                        <th className="py-2 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Total Consumido</th>
                        <th className="py-2 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Stock Físico</th>
                        <th className="py-2 text-[9px] font-black text-slate-400 uppercase tracking-widest text-center">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-50">
                      {prodComponents.map((comp, idx) => {
                        const variantProduct = products.find(p => p.id === comp.selected_variant_id);
                        const stock = variantProduct?.stock_physical || 0;
                        const qtyToProduce = parseFloat(prodQuantity) || 0;
                        const totalNeeded = comp.quantity_to_consume * qtyToProduce;
                        const isStockSufficient = stock >= totalNeeded;

                        return (
                          <tr key={comp.bom_id} className="text-xs hover:bg-slate-50/50">
                            <td className="py-3">
                              <span className="text-[10px] font-bold text-slate-700 block">{comp.default_name}</span>
                              <span className="text-[8px] font-mono text-slate-400 block">{comp.default_sku}</span>
                            </td>
                            <td className="py-3">
                              <span className="text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                {productUseLabel(products.find(p => p.id === comp.product_id)?.insumo_use)}
                              </span>
                            </td>
                            <td className="py-3">
                              <select
                                className="px-2 py-1 bg-white border border-slate-200 rounded-lg text-[10px] font-bold text-slate-700 w-full max-w-[200px]"
                                value={comp.selected_variant_id}
                                onChange={e => {
                                  const updated = [...prodComponents];
                                  updated[idx] = { ...updated[idx], selected_variant_id: e.target.value };
                                  setProdComponents(updated);
                                }}
                              >
                                {comp.variants.map((v: any) => (
                                  <option key={v.id} value={v.id}>
                                    {v.variant_type && v.variant_type !== 'estandar' ? `${v.name} (${v.variant_type})` : v.name}
                                    {v.brand ? ` - ${v.brand}` : ''} (Stock: {v.stock_physical || 0})
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="py-3 text-right font-semibold text-slate-600">{comp.quantity_to_consume}</td>
                            <td className="py-3 text-right font-bold text-slate-800">{totalNeeded}</td>
                            <td className="py-3 text-right font-semibold text-slate-600">{stock}</td>
                            <td className="py-3 text-center">
                              {isStockSufficient ? (
                                <span className="inline-block bg-emerald-50 text-emerald-600 text-[9px] font-black px-2 py-0.5 rounded shadow-sm">OK</span>
                              ) : (
                                <span className="inline-block bg-red-50 text-red-500 text-[9px] font-black px-2 py-0.5 rounded shadow-sm animate-pulse">STOCK INSUFICIENTE</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="flex justify-end gap-3 pt-6 border-t border-slate-100">
                  <Button
                    type="button"
                    data-shortcut-submit onClick={handleRegisterProduction}
                    disabled={isRegisteringProduction || prodComponents.some(comp => {
                      const variantProduct = products.find(p => p.id === comp.selected_variant_id);
                      return (variantProduct?.stock_physical || 0) < (comp.quantity_to_consume * (parseFloat(prodQuantity) || 0));
                    })}
                    className="rounded-xl px-6 py-3 font-black text-xs uppercase tracking-widest flex items-center gap-1.5"
                  >
                    {isRegisteringProduction ? <Loader2 className="animate-spin w-4 h-4" /> : (
                      <>
                        <Check className="w-4 h-4" /> Finalizar y Cargar Stock
                      </>
                    )}
                  </Button>
                </div>
              </div>
            )}

            {prodProductId && prodComponents.length === 0 && (
              <div className="p-8 text-center text-slate-400 text-xs border border-slate-100 rounded-xl bg-slate-50/50">
                ⚠️ Este producto no tiene una receta (BOM) configurada. Creala en la pestaña "Recetas (BOM)" antes de poder producirlo.
              </div>
            )}
          </div>

          {/* Right panel: Informational text about stock impact */}
          <div className="lg:col-span-1 space-y-6">
            <div className="bg-white p-6 rounded-2xl border border-slate-200/60 shadow-sm space-y-4">
              <h4 className="font-black text-slate-900 text-sm">💡 Reglas de Impacto de Stock</h4>
              <p className="text-xs text-slate-500 leading-relaxed">
                Cuando registras una orden de producción, el sistema ejecuta de forma automática:
              </p>
              <ul className="text-xs text-slate-500 space-y-3 list-disc pl-4">
                <li>
                  <strong className="text-slate-700">Consumo de Insumos:</strong> Se descuentan del inventario las materias primas especificadas en la tabla de simulación (tipo <code className="bg-slate-100 px-1 py-0.5 rounded font-mono text-[10px]">Produccion Consumo</code>).
                </li>
                <li>
                  <strong className="text-slate-700">Ingreso de Producto:</strong> Se suman al stock físico y actual la cantidad fabricada/ensamblada del producto final (tipo <code className="bg-slate-100 px-1 py-0.5 rounded font-mono text-[10px]">Produccion Ingreso</code>).
                </li>
                <li>
                  <strong className="text-slate-700">Historial y Auditoría:</strong> Queda registrada una orden en la base de datos vinculando el usuario responsable, fecha y consumos exactos.
                </li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB: INSUMOS */}
      {activeSubTab === 'insumos' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row justify-between items-center bg-white p-4 rounded-xl border border-slate-200/60 shadow-sm gap-4">
            <div className="min-w-0 flex-1">
              <h3 className="font-black text-slate-900 text-sm">Inventario de Insumos y Materias Primas</h3>
              <p className="text-[10px] text-slate-400 font-semibold">
                Control y visualización de stock físico, costos de fábrica y uso exclusivo de insumos.
              </p>
            </div>
            
            <div className="flex gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:flex-initial">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Buscar insumo..."
                  className="pl-9 pr-4 py-2 border border-slate-200 rounded-xl text-xs font-semibold focus:ring-4 focus:ring-brand-500/10 outline-none w-full sm:w-64 bg-slate-50"
                  value={insumosSearchQuery}
                  onChange={e => setInsumosSearchQuery(e.target.value)}
                />
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/60 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-150 bg-slate-50/50">
                    <th className="py-3 px-6 text-[9px] font-black text-slate-400 uppercase tracking-widest">SKU</th>
                    <th className="py-3 px-6 text-[9px] font-black text-slate-400 uppercase tracking-widest">Insumo / Nombre</th>
                    <th className="py-3 px-6 text-[9px] font-black text-slate-400 uppercase tracking-widest">Categoría</th>
                    <th className="py-3 px-6 text-[9px] font-black text-slate-400 uppercase tracking-widest">Uso Autorizado</th>
                    <th className="py-3 px-6 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Stock Físico</th>
                    <th className="py-3 px-6 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Costo Unitario</th>
                    <th className="py-3 px-6 text-[9px] font-black text-slate-400 uppercase tracking-widest text-center">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {products
                    .filter(p => p.is_insumo || p.category === 'Insumos' || p.category === 'Materia Prima')
                    .filter(p => 
                      p.name.toLowerCase().includes(insumosSearchQuery.toLowerCase()) || 
                      (p.sku && p.sku.toLowerCase().includes(insumosSearchQuery.toLowerCase()))
                    )
                    .map(p => (
                      <tr key={p.id} className="text-xs hover:bg-slate-50/40">
                        <td className="py-4 px-6 font-mono text-[10px] text-slate-500 font-bold">{p.sku || '-'}</td>
                        <td className="py-4 px-6">
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-slate-800">{p.name}</span>
                            {p.is_generic && (
                              <span className="bg-brand-100 text-brand-700 text-[8px] font-black px-1.5 py-0.5 rounded shadow-sm">
                                GENÉRICO
                              </span>
                            )}
                          </div>
                          {p.brand && <span className="text-[10px] text-slate-400 font-semibold block">{p.brand}</span>}
                          {p.is_generic && p.mapped_real_product_id && (
                            <span className="text-[9px] text-brand-600 font-bold block mt-0.5">
                              🔗 Mapeado a: {products.find(x => x.id === p.mapped_real_product_id)?.name || 'Insumo no encontrado'}
                            </span>
                          )}
                        </td>
                        <td className="py-4 px-6 text-slate-500 font-semibold">{p.category}</td>
                        <td className="py-4 px-6">
                          <span className="inline-block bg-slate-100 text-slate-600 text-[9px] font-black uppercase px-2 py-0.5 rounded">
                            {productUseLabel(p.insumo_use)}
                          </span>
                        </td>
                        <td className={`py-4 px-6 text-right font-black ${
                          (!p.is_generic && (p.stock_physical || 0) <= 5) ? 'text-red-500 font-black' : 'text-slate-800'
                        }`}>
                          {p.is_generic ? (
                            <span className="text-slate-400 font-semibold" title="Stock del insumo real mapeado">
                              {products.find(x => x.id === p.mapped_real_product_id)?.stock_physical || 0} (Mapeado)
                            </span>
                          ) : (
                            p.stock_physical || 0
                          )}
                        </td>
                        <td className="py-4 px-6 text-right font-mono text-slate-600 font-bold">
                          {formatPrice(p.cost_price || 0)}
                        </td>
                        <td className="py-4 px-6 text-center">
                          {isPurchaseAdmin ? (
                            p.is_generic ? (
                              <button
                                onClick={() => {
                                  setSelectedGenericToMap(p);
                                  setNewMappedRealProductId(p.mapped_real_product_id || "");
                                }}
                                className="inline-flex items-center px-3 py-1.5 border border-slate-200 rounded-lg hover:border-brand-500 hover:text-brand-600 font-bold text-[10px] uppercase transition-colors"
                              >
                                <Link2 className="w-3.5 h-3.5 mr-1" /> Cambiar Mapeo
                              </button>
                            ) : (
                              <button
                                onClick={() => setSelectedInsumoToAdjust(p)}
                                className="inline-flex items-center px-3 py-1.5 border border-slate-200 rounded-lg hover:border-brand-500 hover:text-brand-600 font-bold text-[10px] uppercase transition-colors"
                              >
                                <ListPlus className="w-3.5 h-3.5 mr-1" /> Ajustar Stock
                              </button>
                            )
                          ) : (
                            <span className="text-[10px] font-semibold text-slate-400">Solo consulta</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  {products.filter(p => p.is_insumo || p.category === 'Insumos' || p.category === 'Materia Prima').length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-12 px-6 text-center text-slate-400 text-xs">
                        No se encontraron insumos o materias primas. Marca productos como "Es Insumo" desde el Catálogo.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Quick Adjustment Modal */}
          {selectedInsumoToAdjust && (
            <div className="fixed inset-0 bg-slate-950/40 backdrop-blur-md z-[200] flex items-center justify-center p-6">
              <div className="bg-white rounded-[2rem] w-full max-w-md shadow-3xl border border-white/20 p-8 scale-in-center">
                <div className="flex justify-between items-center mb-6">
                  <h3 className="text-lg font-black text-slate-900 tracking-tight">Ajustar Stock de Insumo</h3>
                  <button onClick={() => setSelectedInsumoToAdjust(null)} className="p-2 hover:bg-slate-100 rounded-xl transition-all">
                    <X className="w-5 h-5 text-slate-400" />
                  </button>
                </div>

                <div className="space-y-4">
                  <div>
                    <span className="text-[9px] font-black text-brand-600 block uppercase tracking-widest mb-1">Insumo Seleccionado</span>
                    <span className="text-sm font-bold text-slate-800 block">{selectedInsumoToAdjust.name}</span>
                    <span className="text-[10px] font-mono text-slate-400 font-semibold block">SKU: {selectedInsumoToAdjust.sku}</span>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">Tipo de Ajuste</label>
                      <select
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
                        value={insumoAdjustType}
                        onChange={e => setInsumoAdjustType(e.target.value as any)}
                      >
                        <option value="ingreso">Ingreso (Suma stock)</option>
                        <option value="egreso">Egreso (Resta stock)</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">Cantidad</label>
                      <input
                        type="number"
                        step="0.001"
                        min="0.001"
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
                        value={insumoAdjustQty}
                        onChange={e => setInsumoAdjustQty(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="flex gap-3 pt-6">
                    <Button
                      type="button"
                      onClick={handleAdjustInsumoStock}
                      disabled={isAdjustingInsumo}
                      className="flex-1 rounded-xl h-12 text-xs font-bold uppercase tracking-widest"
                    >
                      {isAdjustingInsumo ? <Loader2 className="animate-spin w-4 h-4 mx-auto" /> : "Confirmar Ajuste"}
                    </Button>
                    <Button
                      type="button"
                      onClick={() => setSelectedInsumoToAdjust(null)}
                      variant="outline"
                      className="rounded-xl h-12 font-bold text-xs uppercase"
                    >
                      Cancelar
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Centralized Mapping Modal for Generic Insumos */}
          {selectedGenericToMap && (
            <div className="fixed inset-0 bg-slate-950/40 backdrop-blur-md z-[200] flex items-center justify-center p-6">
              <div className="bg-white rounded-[2rem] w-full max-w-md shadow-3xl border border-white/20 p-8 scale-in-center">
                <div className="flex justify-between items-center mb-6">
                  <h3 className="text-lg font-black text-slate-900 tracking-tight">Cambiar Mapeo de Insumo Genérico</h3>
                  <button onClick={() => setSelectedGenericToMap(null)} className="p-2 hover:bg-slate-100 rounded-xl transition-all">
                    <X className="w-5 h-5 text-slate-400" />
                  </button>
                </div>

                <div className="space-y-4">
                  <div>
                    <span className="text-[9px] font-black text-brand-600 block uppercase tracking-widest mb-1">Insumo Genérico</span>
                    <span className="text-sm font-bold text-slate-800 block">{selectedGenericToMap.name}</span>
                    <span className="text-[10px] font-mono text-slate-400 font-semibold block">SKU: {selectedGenericToMap.sku || '-'}</span>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">Insumo Real Mapeado</label>
                    <select
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
                      value={newMappedRealProductId}
                      onChange={e => setNewMappedRealProductId(e.target.value)}
                    >
                      <option value="">-- No mapeado / Seleccionar insumo real --</option>
                      {products
                        .filter(p => !p.is_generic && (p.is_insumo || p.category === 'Insumos' || p.category === 'Materia Prima') && p.id !== selectedGenericToMap.id)
                        .map(p => (
                          <option key={p.id} value={p.id}>
                            {p.name} {p.sku ? `(${p.sku})` : ''} - {formatPrice(p.cost_price || 0)}
                          </option>
                        ))}
                    </select>
                    <p className="text-[9px] text-slate-400 mt-1 leading-normal">
                      Al cambiar el mapeo, se actualizará automáticamente el costo de este insumo genérico y se recalcularán los costos de todas las recetas (BOM) en las que se utiliza.
                    </p>
                  </div>

                  <div className="flex gap-3 pt-6">
                    <Button
                      type="button"
                      onClick={handleUpdateGenericMapping}
                      disabled={isUpdatingMapping}
                      className="flex-1 rounded-xl h-12 text-xs font-bold uppercase tracking-widest"
                    >
                      {isUpdatingMapping ? <Loader2 className="animate-spin w-4 h-4 mx-auto" /> : "Guardar Mapeo"}
                    </Button>
                    <Button
                      type="button"
                      onClick={() => setSelectedGenericToMap(null)}
                      variant="outline"
                      className="rounded-xl h-12 font-bold text-xs uppercase"
                    >
                      Cancelar
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Modal for Inspecting Price List Items */}
          {inspectingPriceList && (
            <div className="fixed inset-0 bg-slate-950/40 backdrop-blur-md z-[200] flex items-center justify-center p-6">
              <div className="bg-white rounded-[2rem] w-full max-w-4xl shadow-3xl border border-white/20 p-8 scale-in-center flex flex-col max-h-[85vh]">
                <div className="flex justify-between items-center mb-4 shrink-0">
                  <div>
                    <h3 className="text-lg font-black text-slate-900 tracking-tight">Contenido de Lista: {inspectingPriceList.list_number}</h3>
                    <p className="text-xs text-slate-400 font-bold mt-1">
                      Proveedor: {suppliers.find(s => s.id === inspectingPriceList.supplier_id)?.name || 'Desconocido'} | Moneda: {(inspectingPriceList as any).currency || 'ARS'} | Creada: {formatDateDDMMYYYY(inspectingPriceList.created_at)}
                    </p>
                  </div>
                  <button onClick={() => setInspectingPriceList(null)} className="p-2 hover:bg-slate-100 rounded-xl transition-all">
                    <X className="w-5 h-5 text-slate-400" />
                  </button>
                </div>

                {/* Buscador dentro del modal */}
                <div className="relative mb-4 shrink-0">
                  <input
                    type="text"
                    placeholder="Buscar por SKU o nombre de producto..."
                    value={plModalSearchQuery}
                    onChange={e => setPlModalSearchQuery(e.target.value)}
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-brand-500/10 outline-none text-xs font-bold text-slate-700 bg-slate-50"
                  />
                  <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                </div>

                {/* Contenido (Tabla o Loader) */}
                <div className="flex-1 overflow-y-auto min-h-0 border border-slate-100 rounded-2xl bg-slate-50/30">
                  {loadingInspectingItems ? (
                    <div className="flex flex-col items-center justify-center py-20 gap-3">
                      <Loader2 className="animate-spin text-brand-600 w-8 h-8" />
                      <span className="text-xs font-bold text-slate-400 uppercase tracking-widest">Cargando artículos...</span>
                    </div>
                  ) : (
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-100 sticky top-0 z-10">
                          <th className="px-6 py-3 text-[9px] font-black text-slate-400 uppercase tracking-widest">SKU</th>
                          <th className="px-6 py-3 text-[9px] font-black text-slate-400 uppercase tracking-widest">Producto</th>
                          <th className="px-6 py-3 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Costo Lista</th>
                          <th className="px-6 py-3 text-[9px] font-black text-slate-400 uppercase tracking-widest text-center">Descuento</th>
                          <th className="px-6 py-3 text-[9px] font-black text-slate-400 uppercase tracking-widest text-center">IVA</th>
                          <th className="px-6 py-3 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Costo Final (c/IVA)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(() => {
                          const query = plModalSearchQuery.toLowerCase().trim();
                          const filtered = inspectingItems.filter(item => {
                            const comp = products.find(p => p.sku === item.sku);
                            const nameMatch = comp ? comp.name.toLowerCase().includes(query) : false;
                            const skuMatch = item.sku.toLowerCase().includes(query);
                            return nameMatch || skuMatch;
                          });

                          if (filtered.length === 0) {
                            return (
                              <tr>
                                <td colSpan={6} className="py-12 text-center text-slate-400 text-xs font-bold uppercase tracking-wide">
                                  No se encontraron artículos en esta lista
                                </td>
                              </tr>
                            );
                          }

                          return filtered.map(item => {
                            const comp = products.find(p => p.sku === item.sku);
                            
                            // Format helper to preserve original list currency
                            const formatLocalPrice = (val: number) => {
                              if ((inspectingPriceList as any).currency === 'USD') {
                                return 'USD ' + val.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                              }
                              return formatPrice(val);
                            };

                            return (
                              <tr key={item.id} className="text-xs hover:bg-slate-50 transition-colors bg-white">
                                <td className="px-6 py-3 font-mono text-[10px] text-slate-500 font-bold">{item.sku}</td>
                                <td className="px-6 py-3 font-bold text-slate-700">{comp ? comp.name : <span className="text-slate-400 italic">Desconocido (No coincide en Catálogo)</span>}</td>
                                <td className="px-6 py-3 text-right font-mono text-slate-600 font-bold">{formatLocalPrice(item.list_cost)}</td>
                                <td className="px-6 py-3 text-center text-slate-600 font-bold">
                                  {item.discount ? (
                                    <span>
                                      {item.discount_type === 'percentage' ? `${item.discount}%` : formatLocalPrice(item.discount)}
                                    </span>
                                  ) : (
                                    <span className="text-slate-300">-</span>
                                  )}
                                </td>
                                <td className="px-6 py-3 text-center text-slate-500 font-semibold">{item.taxes || 21}%</td>
                                <td className="px-6 py-3 text-right font-bold text-brand-600 font-mono">{formatLocalPrice(item.final_cost)}</td>
                              </tr>
                            );
                          });
                        })()}
                      </tbody>
                    </table>
                  )}
                </div>

                <div className="mt-6 flex justify-end shrink-0">
                  <Button type="button" onClick={() => setInspectingPriceList(null)} className="rounded-xl px-6 py-3 font-bold text-xs uppercase tracking-wider">
                    Cerrar
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUBTAB: MAKE VS BUY & SUPPLIER COMPARISON */}
      {activeSubTab === 'make_vs_buy' && (
        <div className="space-y-6">
          {/* Header Card */}
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center bg-white p-6 rounded-2xl border border-slate-200/60 shadow-sm gap-4">
            <div className="min-w-0 flex-1">
              <h3 className="font-black text-slate-900 text-sm">Análisis de Costos y Decisiones de Suministro</h3>
              <p className="text-[10px] text-slate-400 font-semibold mt-0.5">
                Tablero estratégico para decidir si conviene fabricar o comprar (Make vs. Buy) y comparar precios de proveedores vigentes.
              </p>
            </div>
            
            <div className="flex bg-slate-100 p-0.5 rounded-xl border border-slate-200/40 shrink-0">
              <button
                type="button"
                onClick={() => setMakeVsBuySubTab('make_vs_buy_kpis')}
                className={`py-1.5 px-3.5 text-[10px] font-black uppercase tracking-wider rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${
                  makeVsBuySubTab === 'make_vs_buy_kpis' ? 'bg-white text-brand-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Scale className="w-3.5 h-3.5" /> Make vs. Buy
              </button>
              <button
                type="button"
                onClick={() => {
                  setMakeVsBuySubTab('supplier_comparison');
                  if (products.length > 0 && !compareProductId) {
                    const firstInsumo = products.find(p => p.is_insumo || p.category === 'Insumos' || p.category === 'Materia Prima' || p.category?.toLowerCase().includes('tanque'));
                    if (firstInsumo) {
                      setCompareProductId(firstInsumo.id);
                      fetchSupplierComparison(firstInsumo.id);
                    }
                  }
                }}
                className={`py-1.5 px-3.5 text-[10px] font-black uppercase tracking-wider rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${
                  makeVsBuySubTab === 'supplier_comparison' ? 'bg-white text-brand-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <TrendingUp className="w-3.5 h-3.5" /> Comparador de Proveedores
              </button>
            </div>
          </div>

          {/* TAB 1: MAKE VS BUY ANALYSIS */}
          {makeVsBuySubTab === 'make_vs_buy_kpis' && (() => {
            // Filter products that are comprado and have a BOM
            const boughtWithBOM = products.filter(p => p.production_type === 'comprado' && bomParentIds.has(p.id));
            
            const convenientesFabricar = boughtWithBOM.filter(p => {
              const simCost = getSimulatedBomCost(p.id);
              return simCost < (p.cost_price || 0);
            });
            
            const convenientesComprar = boughtWithBOM.filter(p => {
              const simCost = getSimulatedBomCost(p.id);
              return simCost >= (p.cost_price || 0);
            });

            const maxAhorroPotencial = boughtWithBOM.reduce((sum, p) => {
              const simCost = getSimulatedBomCost(p.id);
              const diff = (p.cost_price || 0) - simCost;
              return diff > 0 ? sum + diff : sum;
            }, 0);

            return (
              <div className="space-y-6">
                {/* KPI Cards */}
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                  <div className="bg-white p-5 rounded-2xl border border-slate-200/60 shadow-sm flex items-center gap-4">
                    <div className="p-3 bg-brand-50 text-brand-600 rounded-xl">
                      <ClipboardList className="w-5 h-5" />
                    </div>
                    <div>
                      <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">Productos Analizados</span>
                      <span className="text-xl font-black text-slate-800 block">{boughtWithBOM.length}</span>
                    </div>
                  </div>

                  <div className="bg-white p-5 rounded-2xl border border-slate-200/60 shadow-sm flex items-center gap-4">
                    <div className="p-3 bg-emerald-50 text-emerald-600 rounded-xl">
                      <Scale className="w-5 h-5" />
                    </div>
                    <div>
                      <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">Conviene Fabricar</span>
                      <span className="text-xl font-black text-emerald-600 block">{convenientesFabricar.length}</span>
                    </div>
                  </div>

                  <div className="bg-white p-5 rounded-2xl border border-slate-200/60 shadow-sm flex items-center gap-4">
                    <div className="p-3 bg-slate-100 text-slate-500 rounded-xl">
                      <ShoppingBag className="w-5 h-5" />
                    </div>
                    <div>
                      <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">Conviene Comprar</span>
                      <span className="text-xl font-black text-slate-700 block">{convenientesComprar.length}</span>
                    </div>
                  </div>

                  <div className="bg-white p-5 rounded-2xl border border-slate-200/60 shadow-sm flex items-center gap-4">
                    <div className="p-3 bg-amber-50 text-amber-600 rounded-xl">
                      <DollarSign className="w-5 h-5" />
                    </div>
                    <div>
                      <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">Ahorro Unitario Máximo</span>
                      <span className="text-xl font-black text-amber-600 block">{formatPrice(maxAhorroPotencial)}</span>
                    </div>
                  </div>
                </div>

                {/* Table */}
                <div className="bg-white rounded-2xl border border-slate-200/60 shadow-sm overflow-hidden">
                  <div className="p-4 border-b border-slate-100">
                    <h4 className="font-black text-slate-900 text-xs uppercase tracking-wider">Ranking de Ahorro y Oportunidad de Fabricación propia</h4>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-150 bg-slate-50/50">
                          <th className="py-3 px-6 text-[9px] font-black text-slate-400 uppercase tracking-widest">Producto</th>
                          <th className="py-3 px-6 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Costo de Compra</th>
                          <th className="py-3 px-6 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Costo Fab. Simulado</th>
                          <th className="py-3 px-6 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Diferencia / Ahorro</th>
                          <th className="py-3 px-6 text-[9px] font-black text-slate-400 uppercase tracking-widest text-center">Conclusión</th>
                          <th className="py-3 px-6 text-[9px] font-black text-slate-400 uppercase tracking-widest text-center">Acciones</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {boughtWithBOM.map(p => {
                          const purchaseCost = p.cost_price || 0;
                          const simCost = getSimulatedBomCost(p.id);
                          const diff = purchaseCost - simCost;
                          const pct = purchaseCost > 0 ? (diff / purchaseCost) * 100 : 0;
                          const conviene = diff > 0;

                          return (
                            <tr key={p.id} className="text-xs hover:bg-slate-50/40">
                              <td className="py-4 px-6">
                                <span className="font-bold text-slate-800 block">{p.name}</span>
                                <span className="text-[10px] text-slate-450 font-mono block">SKU: {p.sku || '-'} | {p.category}</span>
                              </td>
                              <td className="py-4 px-6 text-right font-mono font-bold text-slate-700">
                                {formatPrice(purchaseCost)}
                              </td>
                              <td className="py-4 px-6 text-right font-mono font-bold text-slate-700">
                                {formatPrice(simCost)}
                              </td>
                              <td className={`py-4 px-6 text-right font-mono font-black ${
                                conviene ? 'text-emerald-600' : 'text-slate-500'
                              }`}>
                                {conviene ? '+' : ''}{formatPrice(diff)} ({pct.toFixed(1)}%)
                              </td>
                              <td className="py-4 px-6 text-center">
                                <span className={`inline-block text-[9px] font-black uppercase px-2 py-0.5 rounded shadow-sm border ${
                                  conviene ? 'bg-emerald-50 text-emerald-700 border-emerald-100' : 'bg-slate-100 text-slate-600 border-slate-200/50'
                                }`}>
                                  {conviene ? 'Conviene Fabricar' : 'Conviene Comprar'}
                                </span>
                              </td>
                              <td className="py-4 px-6 text-center">
                                <div className="inline-flex gap-2">
                                  <button
                                    onClick={() => {
                                      setSelectedBomProductId(p.id);
                                      setBomFilterType('comprado');
                                      navigateSubTab('boms');
                                      fetchBom(p.id);
                                    }}
                                    className="px-2.5 py-1.5 border border-slate-200 hover:border-brand-500 hover:text-brand-600 font-bold text-[10px] uppercase rounded-lg transition-colors cursor-pointer"
                                  >
                                    Ver Receta
                                  </button>
                                  <button
                                    onClick={() => handlePromoteToFabricado(p.id)}
                                    className="px-2.5 py-1.5 bg-brand-600 hover:bg-brand-700 text-white font-bold text-[10px] uppercase rounded-lg transition-colors cursor-pointer"
                                  >
                                    Cambiar a Fabricado
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                        {boughtWithBOM.length === 0 && (
                          <tr>
                            <td colSpan={6} className="py-12 px-6 text-center text-slate-400 text-xs font-semibold">
                              No hay productos comprados con recetas (BOM) configuradas para simulación. 
                              Crea recetas en la pestaña de Recetas (BOM) filtrando por "Comprados".
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* TAB 2: SUPPLIER PRICE COMPARISON */}
          {makeVsBuySubTab === 'supplier_comparison' && (
            <div className="space-y-6">
              {/* Product Selection */}
              <div className="bg-white p-6 rounded-2xl border border-slate-200/60 shadow-sm space-y-4">
                <div className="max-w-xl space-y-1.5">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">Seleccionar Producto a Comparar</label>
                  <select
                    className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 cursor-pointer focus:ring-4 focus:ring-brand-500/10 outline-none"
                    value={compareProductId}
                    onChange={e => {
                      setCompareProductId(e.target.value);
                      fetchSupplierComparison(e.target.value);
                    }}
                  >
                    <option value="">-- Seleccionar --</option>
                    {products
                      .filter(p => !p.is_generic)
                      .map(p => (
                        <option key={p.id} value={p.id}>
                          {p.name} {p.sku ? `(${p.sku})` : ''} - [{p.production_type === 'comprado' ? 'Comprado' : 'Fabricado'}]
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              {compareProductId ? (
                <div className="bg-white rounded-2xl border border-slate-200/60 shadow-sm overflow-hidden">
                  <div className="p-4 border-b border-slate-100 flex justify-between items-center">
                    <h4 className="font-black text-slate-900 text-xs uppercase tracking-wider">
                      Proveedores en Listas de Precios Activas
                    </h4>
                    {loadingComparison && <Loader2 className="w-4 h-4 text-brand-600 animate-spin" />}
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-150 bg-slate-50/50">
                          <th className="py-3 px-6 text-[9px] font-black text-slate-400 uppercase tracking-widest">Proveedor</th>
                          <th className="py-3 px-6 text-[9px] font-black text-slate-400 uppercase tracking-widest">Identificador Lista</th>
                          <th className="py-3 px-6 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Costo Lista</th>
                          <th className="py-3 px-6 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Descuento</th>
                          <th className="py-3 px-6 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Costo Neto (Base)</th>
                          <th className="py-3 px-6 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Costo Final (c/IVA)</th>
                          <th className="py-3 px-6 text-[9px] font-black text-slate-400 uppercase tracking-widest text-center">Estado / Relación</th>
                          <th className="py-3 px-6 text-[9px] font-black text-slate-400 uppercase tracking-widest text-center">Acciones</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {supplierComparisonItems.map((item, idx) => {
                          const isCheapest = idx === 0;
                          const differencePct = idx > 0 ? ((item.netCost - supplierComparisonItems[0].netCost) / supplierComparisonItems[0].netCost) * 100 : 0;
                          const currentRelation = relations.find(r => r.product_id === compareProductId && r.supplier_id === item.supplierId);
                          const isPrimary = currentRelation?.is_primary || false;

                          return (
                            <tr key={item.id} className="text-xs hover:bg-slate-50/40">
                              <td className="py-4 px-6">
                                <span className="font-bold text-slate-800 block">{item.supplierName}</span>
                                {item.validFrom && <span className="text-[9px] text-slate-400 block mt-0.5">Vence/Vigente desde: {formatDateDDMMYYYY(item.validFrom)}</span>}
                              </td>
                              <td className="py-4 px-6 text-slate-500 font-semibold">{item.listNumber}</td>
                              <td className="py-4 px-6 text-right font-mono text-slate-600">{formatPrice(item.list_cost)}</td>
                              <td className="py-4 px-6 text-right font-mono text-slate-600">
                                {item.discount > 0 ? (
                                  <span>{item.discount_type === 'percentage' ? `${item.discount}%` : formatPrice(item.discount)}</span>
                                ) : (
                                  <span className="text-slate-350">-</span>
                                )}
                              </td>
                              <td className={`py-4 px-6 text-right font-mono font-black ${
                                isCheapest ? 'text-emerald-600 text-sm' : 'text-slate-850'
                              }`}>
                                {formatPrice(item.netCost)}
                                {idx > 0 && (
                                  <span className="block text-[8px] text-red-500 font-extrabold mt-0.5">
                                    +{differencePct.toFixed(1)}%
                                  </span>
                                )}
                              </td>
                              <td className="py-4 px-6 text-right font-mono text-slate-500">{formatPrice(item.totalCost)}</td>
                              <td className="py-4 px-6 text-center">
                                <div className="flex flex-col items-center gap-1">
                                  {isCheapest && (
                                    <span className="bg-emerald-50 text-emerald-700 text-[8px] font-black px-2 py-0.5 rounded border border-emerald-100 shadow-sm uppercase tracking-wide">
                                      Más Económico
                                    </span>
                                  )}
                                  {isPrimary ? (
                                    <span className="bg-brand-50 text-brand-700 text-[8px] font-black px-2 py-0.5 rounded border border-brand-100 shadow-sm uppercase tracking-wide">
                                      Proveedor Principal
                                    </span>
                                  ) : (
                                    <span className="text-[9px] text-slate-400 font-semibold">Vinculado</span>
                                  )}
                                </div>
                              </td>
                              <td className="py-4 px-6 text-center">
                                {!isPrimary ? (
                                  <button
                                    onClick={() => handleSetPrimarySupplier(compareProductId, item.supplierId)}
                                    className="px-2.5 py-1.5 border border-slate-200 hover:border-brand-500 hover:text-brand-600 font-bold text-[10px] uppercase rounded-lg transition-colors cursor-pointer"
                                  >
                                    Hacer Principal
                                  </button>
                                ) : (
                                  <span className="text-[10px] text-slate-400 font-bold uppercase">Actual Principal</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                        {supplierComparisonItems.length === 0 && (
                          <tr>
                            <td colSpan={8} className="py-12 px-6 text-center text-slate-400 text-xs font-semibold">
                              No se encontraron registros de este SKU en las listas de precios vigentes de ningún proveedor. 
                              Asegúrate de que el SKU coincida y que las listas estén marcadas como activas.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="bg-white p-12 text-center text-slate-400 text-xs border border-slate-200/60 rounded-2xl shadow-sm">
                  Selecciona un producto arriba para comparar precios vigentes entre diferentes proveedores.
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* SUBTAB: BOM EXPLORER (TREE, COMPARE, WHERE-USED) */}
      {activeSubTab === 'bom_explorer' && (() => {
        const productsWithBom = products.filter(p => bomParentIds.has(p.id));
        const activeExplorerProduct = (explorerProductId ? productById.get(explorerProductId) : undefined) || productsWithBom[0];

        const getComponentCategoryGroup = (compProduct: any) => {
          if (!compProduct) return "Otros Componentes";
          const cat = (compProduct.category || "").toLowerCase();
          const name = (compProduct.name || "").toLowerCase();
          if (cat.includes("resina") || cat.includes("materia prima") || name.includes("recuperado") || name.includes("virgen") || name.includes("polietileno") || name.includes("material")) {
            return "Resinas";
          }
          if (cat.includes("accesorio") || cat.includes("conexion") || name.includes("brida") || name.includes("descompresor") || name.includes("tapa") || name.includes("acople") || name.includes("aro")) {
            return "Accesorios y Conexiones";
          }
          if (cat.includes("etiqueta") || cat.includes("embalaje") || cat.includes("packaging") || name.includes("etiqueta") || name.includes("garant") || name.includes("bolsa")) {
            return "Etiquetas y Embalaje";
          }
          return "Otros Componentes";
        };

        const activeProductBoms = activeExplorerProduct ? (bomsByParentId.get(activeExplorerProduct.id) || []) : [];
        
        const groups: Record<string, any[]> = {
          'Resinas': [],
          'Accesorios y Conexiones': [],
          'Etiquetas y Embalaje': [],
          'Otros Componentes': []
        };

        activeProductBoms.forEach(bom => {
          const compProduct = productById.get(bom.component_product_id);
          const groupName = getComponentCategoryGroup(compProduct);
          groups[groupName].push({
            ...bom,
            component: compProduct
          });
        });

        const groupCosts: Record<string, number> = {};
        let totalMaterialCost = 0;
        Object.keys(groups).forEach(groupName => {
          const cost = groups[groupName].reduce((sum, item) => {
            const unitCost = item.component?.cost_price || 0;
            const qty = Number(item.quantity) || 0;
            const waste = Number(item.waste_percentage) || 0;
            return sum + (unitCost * qty * (1 + waste / 100));
          }, 0);
          groupCosts[groupName] = cost;
          totalMaterialCost += cost;
        });

        const labor = activeExplorerProduct?.labor_cost || 0;
        const overhead = activeExplorerProduct?.overhead_cost || 0;
        const totalSimulatedCost = totalMaterialCost + labor + overhead;

        const selectedInsumo = reverseInsumoId ? productById.get(reverseInsumoId) : undefined;
        const usages = reverseInsumoId ? (bomsByComponentId.get(reverseInsumoId) || []) : [];

        const prodA = compareProductAId ? productById.get(compareProductAId) : undefined;
        const prodB = compareProductBId ? productById.get(compareProductBId) : undefined;
        const bomsA = compareProductAId ? (bomsByParentId.get(compareProductAId) || []) : [];
        const bomsB = compareProductBId ? (bomsByParentId.get(compareProductBId) || []) : [];

        const simCostA = compareProductAId ? getSimulatedBomCost(compareProductAId) : 0;
        const simCostB = compareProductBId ? getSimulatedBomCost(compareProductBId) : 0;

        const unifiedCompIds = Array.from(new Set([
          ...bomsA.map(b => b.component_product_id),
          ...bomsB.map(b => b.component_product_id)
        ]));

        return (
          <div className="space-y-6">
            {/* Header / Sub-tabs card */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center bg-white p-6 rounded-2xl border border-slate-200/60 shadow-sm gap-4">
              <div>
                <h3 className="font-black text-slate-900 text-sm">Explorador y Analizador de Composición (BOM)</h3>
                <p className="text-[10px] text-slate-400 font-semibold mt-0.5">
                  Visualiza de forma clara la estructura de costos de tus productos, compara recetas y audita dónde se consumen las materias primas.
                </p>
              </div>
              
              <div className="flex bg-slate-100 p-0.5 rounded-xl border border-slate-200/40 shrink-0">
                <button
                  type="button"
                  onClick={() => setBomExplorerTab('tree')}
                  className={`py-1.5 px-3.5 text-[10px] font-black uppercase tracking-wider rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${
                    bomExplorerTab === 'tree' ? 'bg-white text-brand-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" /> Árbol de Composición
                </button>
                <button
                  type="button"
                  onClick={() => setBomExplorerTab('compare')}
                  className={`py-1.5 px-3.5 text-[10px] font-black uppercase tracking-wider rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${
                    bomExplorerTab === 'compare' ? 'bg-white text-brand-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Columns className="w-3.5 h-3.5" /> Comparar Fórmulas
                </button>
                <button
                  type="button"
                  onClick={() => setBomExplorerTab('where_used')}
                  className={`py-1.5 px-3.5 text-[10px] font-black uppercase tracking-wider rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${
                    bomExplorerTab === 'where_used' ? 'bg-white text-brand-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <GitPullRequest className="w-3.5 h-3.5" /> Dónde se usa (Inverso)
                </button>
              </div>
            </div>

            {/* TAB 1: TREE VIEW */}
            {bomExplorerTab === 'tree' && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Left Select Panel */}
                <div className="lg:col-span-1 space-y-4">
                  <div className="bg-white p-5 rounded-2xl border border-slate-200/60 shadow-sm space-y-4">
                    <div>
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-2">Producto Fabricado o Ensamblado</label>
                      <select
                        className="w-full px-3 py-2.5 bg-slate-50 hover:bg-slate-100/50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 cursor-pointer focus:ring-4 focus:ring-brand-500/10 outline-none transition-all"
                        value={explorerProductId}
                        onChange={e => setExplorerProductId(e.target.value)}
                      >
                        <option value="">-- Seleccionar Producto --</option>
                        {productsWithBom.map(p => (
                          <option key={p.id} value={p.id}>
                            {p.name} {p.sku ? `(${p.sku})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    {activeExplorerProduct && (
                      <div className="pt-4 border-t border-slate-100 space-y-3">
                        <h4 className="text-[11px] font-black text-slate-500 uppercase tracking-wider">Resumen de Costo de Receta</h4>
                        <div className="grid grid-cols-2 gap-2 text-xs">
                          <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                            <span className="text-[9px] font-semibold text-slate-400 block">Total Materiales</span>
                            <span className="font-mono font-bold text-slate-700 block mt-0.5">{formatPrice(totalMaterialCost)}</span>
                          </div>
                          <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                            <span className="text-[9px] font-semibold text-slate-400 block">Mano de Obra</span>
                            <span className="font-mono font-bold text-slate-700 block mt-0.5">{formatPrice(labor)}</span>
                          </div>
                          <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                            <span className="text-[9px] font-semibold text-slate-400 block">Gastos Generales</span>
                            <span className="font-mono font-bold text-slate-700 block mt-0.5">{formatPrice(overhead)}</span>
                          </div>
                          <div className="bg-brand-50/50 p-2.5 rounded-lg border border-brand-100/40">
                            <span className="text-[9px] font-bold text-brand-650 block">Costo Simulado</span>
                            <span className="font-mono font-black text-brand-600 block mt-0.5">{formatPrice(totalSimulatedCost)}</span>
                          </div>
                        </div>

                        {activeExplorerProduct.price > 0 && (
                          <div className="bg-emerald-50/40 p-3 rounded-xl border border-emerald-100/50 flex justify-between items-center text-xs">
                            <div>
                              <span className="text-[9px] font-semibold text-emerald-600 block">Margen sobre Costo Simulado</span>
                              <span className="font-black text-emerald-700 block mt-0.5">
                                {(((activeExplorerProduct.price - totalSimulatedCost) / activeExplorerProduct.price) * 100).toFixed(1)}%
                              </span>
                            </div>
                            <div className="text-right">
                              <span className="text-[9px] font-semibold text-slate-400 block">Precio Venta (Lista)</span>
                              <span className="font-mono font-bold text-slate-700 block mt-0.5">{formatPrice(activeExplorerProduct.price)}</span>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Right Tree View Panel */}
                <div className="lg:col-span-2">
                  {activeExplorerProduct ? (
                    <div className="bg-white p-6 rounded-2xl border border-slate-200/60 shadow-sm space-y-4">
                      {/* Tree Root */}
                      <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
                        <div className="p-2 bg-brand-50 text-brand-600 rounded-xl">
                          <Layers className="w-5 h-5" />
                        </div>
                        <div>
                          <h4 className="font-black text-slate-800 text-sm">{activeExplorerProduct.name}</h4>
                          <span className="text-[10px] font-mono text-slate-400 font-bold block">
                            SKU: {activeExplorerProduct.sku || '-'} | Tipo: {activeExplorerProduct.production_type}
                          </span>
                        </div>
                      </div>

                      {/* Tree Body */}
                      <div className="space-y-3">
                        {Object.keys(groups).map(groupName => {
                          const isExpanded = explorerExpandedCategories[groupName] ?? true;
                          const groupItems = groups[groupName];
                          const groupCost = groupCosts[groupName] || 0;
                          const groupPercentage = totalSimulatedCost > 0 ? (groupCost / totalSimulatedCost) * 100 : 0;

                          if (groupItems.length === 0 && groupName !== 'Otros Componentes') return null;

                          return (
                            <div key={groupName} className="border border-slate-150 rounded-xl overflow-hidden transition-all duration-300">
                              {/* Category Header */}
                              <button
                                type="button"
                                onClick={() => setExplorerExpandedCategories(prev => ({ ...prev, [groupName]: !isExpanded }))}
                                className="w-full flex items-center justify-between p-3.5 bg-slate-50/60 hover:bg-slate-50 transition-all text-left outline-none cursor-pointer border-b border-slate-100"
                              >
                                <div className="flex items-center gap-2">
                                  {isExpanded ? (
                                    <ChevronDown className="w-4 h-4 text-slate-500 transition-transform duration-300" />
                                  ) : (
                                    <ChevronRight className="w-4 h-4 text-slate-500 transition-transform duration-300" />
                                  )}
                                  {isExpanded ? (
                                    <FolderOpen className="w-4 h-4 text-brand-500" />
                                  ) : (
                                    <Folder className="w-4 h-4 text-brand-500" />
                                  )}
                                  <span className="font-extrabold text-slate-700 text-xs tracking-tight">{groupName}</span>
                                  <span className="bg-slate-100 text-[9px] px-1.5 py-0.5 rounded-full font-bold text-slate-500 border border-slate-200">
                                    {groupItems.length} {groupItems.length === 1 ? 'ítem' : 'ítems'}
                                  </span>
                                </div>
                                
                                <div className="flex items-center gap-4">
                                  <div className="text-right">
                                    <span className="font-mono font-bold text-xs text-slate-700 block">{formatPrice(groupCost)}</span>
                                    <span className="text-[9px] text-slate-400 font-semibold block">{groupPercentage.toFixed(1)}% del costo</span>
                                  </div>
                                </div>
                              </button>

                              {/* Category Children */}
                              {isExpanded && (
                                <div className="divide-y divide-slate-100 bg-white">
                                  {groupItems.map(item => {
                                    const qty = Number(item.quantity);
                                    const waste = Number(item.waste_percentage || 0);
                                    const effectiveQty = qty * (1 + waste / 100);
                                    const costPrice = item.component?.cost_price || 0;
                                    const totalItemCost = effectiveQty * costPrice;
                                    const itemPercentage = totalSimulatedCost > 0 ? (totalItemCost / totalSimulatedCost) * 100 : 0;

                                    return (
                                      <div key={item.id} className="flex items-center justify-between p-3.5 pl-9 hover:bg-slate-50/30 text-xs">
                                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                          <div className="w-1.5 h-1.5 rounded-full bg-slate-300 shrink-0" />
                                          <div className="min-w-0">
                                            <span className="font-bold text-slate-700 truncate block">{item.component?.name || 'Componente Desconocido'}</span>
                                            <span className="text-[10px] text-slate-400 block font-mono">
                                              SKU: {item.component?.sku || '-'} | Costo base: {formatPrice(costPrice)}
                                            </span>
                                          </div>
                                        </div>

                                        <div className="flex items-center gap-6 shrink-0">
                                          <div className="text-right">
                                            <span className="font-bold text-slate-700 block">Cant: {qty.toFixed(2)}</span>
                                            {waste > 0 && <span className="text-[9px] text-amber-500 font-semibold block">Merma: +{waste}% ({effectiveQty.toFixed(2)})</span>}
                                          </div>
                                          
                                          <div className="text-right w-24">
                                            <span className="font-mono font-bold text-slate-800 block">{formatPrice(totalItemCost)}</span>
                                            <span className="text-[9px] text-slate-400 font-semibold block">{itemPercentage.toFixed(1)}%</span>
                                          </div>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}

                        {/* Labor and Overhead Nodes */}
                        <div className="border border-slate-150 rounded-xl overflow-hidden">
                          <button
                            type="button"
                            onClick={() => setExplorerExpandedCategories(prev => ({ ...prev, 'Costos de Fabricación': !(prev['Costos de Fabricación'] ?? true) }))}
                            className="w-full flex items-center justify-between p-3.5 bg-slate-50/60 hover:bg-slate-50 transition-all text-left outline-none cursor-pointer border-b border-slate-100"
                          >
                            <div className="flex items-center gap-2">
                              {(explorerExpandedCategories['Costos de Fabricación'] ?? true) ? (
                                <ChevronDown className="w-4 h-4 text-slate-500" />
                              ) : (
                                <ChevronRight className="w-4 h-4 text-slate-500" />
                              )}
                              <FolderOpen className="w-4 h-4 text-emerald-500" />
                              <span className="font-extrabold text-slate-700 text-xs tracking-tight">Costos Operativos de Fabricación</span>
                            </div>
                            <div className="text-right">
                              <span className="font-mono font-bold text-xs text-slate-700 block">{formatPrice(labor + overhead)}</span>
                              <span className="text-[9px] text-slate-400 font-semibold block">
                                {(totalSimulatedCost > 0 ? ((labor + overhead) / totalSimulatedCost) * 100 : 0).toFixed(1)}% del costo
                              </span>
                            </div>
                          </button>

                          {(explorerExpandedCategories['Costos de Fabricación'] ?? true) && (
                            <div className="divide-y divide-slate-100 bg-white">
                              <div className="flex items-center justify-between p-3.5 pl-9 hover:bg-slate-50/30 text-xs">
                                <div className="flex items-center gap-2.5">
                                  <div className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                                  <div>
                                    <span className="font-bold text-slate-700 block">Mano de Obra Directa</span>
                                    <span className="text-[10px] text-slate-400 block">Costo de personal y operarios</span>
                                  </div>
                                </div>
                                <div className="text-right w-24 shrink-0">
                                  <span className="font-mono font-bold text-slate-800 block">{formatPrice(labor)}</span>
                                  <span className="text-[9px] text-slate-400 font-semibold block">
                                    {(totalSimulatedCost > 0 ? (labor / totalSimulatedCost) * 100 : 0).toFixed(1)}%
                                  </span>
                                </div>
                              </div>

                              <div className="flex items-center justify-between p-3.5 pl-9 hover:bg-slate-50/30 text-xs">
                                <div className="flex items-center gap-2.5">
                                  <div className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                                  <div>
                                    <span className="font-bold text-slate-700 block">Gastos Generales (Overhead)</span>
                                    <span className="text-[10px] text-slate-400 block">Energía, amortizaciones y fijos</span>
                                  </div>
                                </div>
                                <div className="text-right w-24 shrink-0">
                                  <span className="font-mono font-bold text-slate-800 block">{formatPrice(overhead)}</span>
                                  <span className="text-[9px] text-slate-400 font-semibold block">
                                    {(totalSimulatedCost > 0 ? (overhead / totalSimulatedCost) * 100 : 0).toFixed(1)}%
                                  </span>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="bg-white p-12 text-center text-slate-400 text-xs border border-slate-200/60 rounded-2xl shadow-sm">
                      Selecciona un producto en el panel de la izquierda para comenzar a explorar su receta de fabricación en árbol.
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 2: SIDE BY SIDE COMPARATOR */}
            {bomExplorerTab === 'compare' && (
              <div className="space-y-6">
                {/* Selector Card */}
                <div className="bg-white p-6 rounded-2xl border border-slate-200/60 shadow-sm">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">Producto A (Referencia)</label>
                      <select
                        className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 cursor-pointer focus:ring-4 focus:ring-brand-500/10 outline-none"
                        value={compareProductAId}
                        onChange={e => setCompareProductAId(e.target.value)}
                      >
                        <option value="">-- Seleccionar Producto A --</option>
                        {productsWithBom.map(p => (
                          <option key={p.id} value={p.id} disabled={p.id === compareProductBId}>
                            {p.name} {p.sku ? `(${p.sku})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">Producto B (Comparativa)</label>
                      <select
                        className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 cursor-pointer focus:ring-4 focus:ring-brand-500/10 outline-none"
                        value={compareProductBId}
                        onChange={e => setCompareProductBId(e.target.value)}
                      >
                        <option value="">-- Seleccionar Producto B --</option>
                        {productsWithBom.map(p => (
                          <option key={p.id} value={p.id} disabled={p.id === compareProductAId}>
                            {p.name} {p.sku ? `(${p.sku})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                {prodA && prodB ? (
                  <div className="space-y-6">
                    {/* KPIs Comparison row */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      {/* Product A Quick Summary */}
                      <div className="bg-white p-5 rounded-2xl border border-slate-200/60 shadow-sm flex flex-col justify-between">
                        <div>
                          <span className="text-[9px] font-black text-brand-600 uppercase tracking-wider block">Producto A: {prodA.name}</span>
                          <span className="text-xl font-mono font-black text-slate-800 mt-2 block">{formatPrice(simCostA)}</span>
                          <span className="text-[10px] text-slate-400 font-semibold mt-1 block">Costo total simulado</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 mt-4 pt-3 border-t border-slate-100 text-[10px]">
                          <div>
                            <span className="text-slate-400 font-semibold block">Materiales:</span>
                            <span className="font-bold text-slate-700">{formatPrice(simCostA - (prodA.labor_cost || 0) - (prodA.overhead_cost || 0))}</span>
                          </div>
                          <div>
                            <span className="text-slate-400 font-semibold block">Mano de Obra:</span>
                            <span className="font-bold text-slate-700">{formatPrice(prodA.labor_cost || 0)}</span>
                          </div>
                        </div>
                      </div>

                      {/* Cost Delta Card */}
                      <div className="bg-slate-900 text-white p-5 rounded-2xl shadow-md flex flex-col justify-between items-center text-center">
                        <span className="text-[9px] font-black text-slate-350 uppercase tracking-widest block">Diferencia de Costos (B vs. A)</span>
                        <div className="my-2">
                          <span className={`text-2xl font-black ${
                            simCostB - simCostA > 0 ? 'text-rose-400' : 'text-emerald-400'
                          }`}>
                            {simCostB - simCostA > 0 ? '+' : ''}{formatPrice(simCostB - simCostA)}
                          </span>
                          <span className="block text-[10px] text-slate-300 font-semibold mt-0.5">
                            {simCostA > 0 ? `${(((simCostB - simCostA) / simCostA) * 100).toFixed(1)}%` : '-'}
                          </span>
                        </div>
                        <p className="text-[9px] text-slate-350 leading-relaxed font-semibold">
                          {simCostB - simCostA > 0 
                            ? "El Producto B es más caro de fabricar que el Producto A debido a mayor composición."
                            : "El Producto B representa una alternativa más económica en insumos o mano de obra."
                          }
                        </p>
                      </div>

                      {/* Product B Quick Summary */}
                      <div className="bg-white p-5 rounded-2xl border border-slate-200/60 shadow-sm flex flex-col justify-between">
                        <div>
                          <span className="text-[9px] font-black text-brand-600 uppercase tracking-wider block">Producto B: {prodB.name}</span>
                          <span className="text-xl font-mono font-black text-slate-800 mt-2 block">{formatPrice(simCostB)}</span>
                          <span className="text-[10px] text-slate-400 font-semibold mt-1 block">Costo total simulado</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 mt-4 pt-3 border-t border-slate-100 text-[10px]">
                          <div>
                            <span className="text-slate-400 font-semibold block">Materiales:</span>
                            <span className="font-bold text-slate-700">{formatPrice(simCostB - (prodB.labor_cost || 0) - (prodB.overhead_cost || 0))}</span>
                          </div>
                          <div>
                            <span className="text-slate-400 font-semibold block">Mano de Obra:</span>
                            <span className="font-bold text-slate-700">{formatPrice(prodB.labor_cost || 0)}</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Comparison Table */}
                    <div className="bg-white rounded-2xl border border-slate-200/60 shadow-sm overflow-hidden">
                      <div className="p-4 border-b border-slate-100 flex items-center justify-between">
                        <h4 className="font-black text-slate-900 text-xs uppercase tracking-wider">
                          Discrepancias e Insumos en Recetas
                        </h4>
                        <div className="flex gap-4 text-[9px] font-bold">
                          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-rose-50 border border-rose-200"></span> Insumo ausente</span>
                          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-amber-50 border border-amber-200"></span> Cantidades distintas</span>
                        </div>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="border-b border-slate-150 bg-slate-50/50">
                              <th className="py-3 px-6 text-[9px] font-black text-slate-400 uppercase tracking-widest w-1/3">Insumo</th>
                              <th className="py-3 px-4 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Cant. Producto A</th>
                              <th className="py-3 px-4 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Costo A</th>
                              <th className="py-3 px-4 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Cant. Producto B</th>
                              <th className="py-3 px-4 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Costo B</th>
                              <th className="py-3 px-4 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Diferencia Costo</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {unifiedCompIds.map(compId => {
                              const comp = products.find(p => p.id === compId);
                              const linkA = bomsA.find(b => b.component_product_id === compId);
                              const linkB = bomsB.find(b => b.component_product_id === compId);

                              const hasA = !!linkA;
                              const hasB = !!linkB;

                              const qtyA = linkA ? Number(linkA.quantity) : 0;
                              const wasteA = linkA ? Number(linkA.waste_percentage || 0) : 0;
                              const effectiveQtyA = qtyA * (1 + wasteA / 100);

                              const qtyB = linkB ? Number(linkB.quantity) : 0;
                              const wasteB = linkB ? Number(linkB.waste_percentage || 0) : 0;
                              const effectiveQtyB = qtyB * (1 + wasteB / 100);

                              const unitCost = comp?.cost_price || 0;

                              const costA = hasA ? effectiveQtyA * unitCost : 0;
                              const costB = hasB ? effectiveQtyB * unitCost : 0;
                              const costDiff = costB - costA;

                              let rowBg = "";

                              if (!hasA || !hasB) {
                                rowBg = "bg-rose-50/40 hover:bg-rose-50/60";
                              } else if (qtyA !== qtyB || wasteA !== wasteB) {
                                rowBg = "bg-amber-50/40 hover:bg-amber-50/60";
                              }

                              return (
                                <tr key={compId} className={`text-xs ${rowBg} transition-colors`}>
                                  <td className="py-3.5 px-6">
                                    <span className="font-bold text-slate-700 block">{comp?.name || 'Insumo Desconocido'}</span>
                                    <span className="text-[9px] text-slate-450 font-mono block">
                                      SKU: {comp?.sku || '-'} | Costo Unitario: {formatPrice(unitCost)}
                                    </span>
                                  </td>
                                  
                                  <td className="py-3.5 px-4 text-right font-semibold text-slate-600">
                                    {hasA ? (
                                      <span>
                                        {qtyA.toFixed(2)}
                                        {wasteA > 0 && <span className="text-[9px] text-slate-400 block font-normal">+{wasteA}% merma</span>}
                                      </span>
                                    ) : (
                                      <span className="text-rose-650 font-extrabold">Ausente</span>
                                    )}
                                  </td>
                                  <td className="py-3.5 px-4 text-right font-mono text-slate-650">
                                    {hasA ? formatPrice(costA) : '$0.00'}
                                  </td>

                                  <td className="py-3.5 px-4 text-right font-semibold text-slate-600">
                                    {hasB ? (
                                      <span>
                                        {qtyB.toFixed(2)}
                                        {wasteB > 0 && <span className="text-[9px] text-slate-400 block font-normal">+{wasteB}% merma</span>}
                                      </span>
                                    ) : (
                                      <span className="text-rose-650 font-extrabold">Ausente</span>
                                    )}
                                  </td>
                                  <td className="py-3.5 px-4 text-right font-mono text-slate-650">
                                    {hasB ? formatPrice(costB) : '$0.00'}
                                  </td>

                                  <td className={`py-3.5 px-4 text-right font-mono font-bold ${
                                    costDiff > 0 ? 'text-rose-650' : costDiff < 0 ? 'text-emerald-650' : 'text-slate-400'
                                  }`}>
                                    {costDiff > 0 ? '+' : ''}{formatPrice(costDiff)}
                                  </td>
                                </tr>
                              );
                            })}

                            <tr className="bg-slate-50/50 font-semibold text-xs">
                              <td className="py-3.5 px-6 font-bold text-slate-700">Mano de Obra Directa</td>
                              <td colSpan={2} className="py-3.5 px-4 text-right font-mono text-slate-650">{formatPrice(prodA.labor_cost || 0)}</td>
                              <td colSpan={2} className="py-3.5 px-4 text-right font-mono text-slate-650">{formatPrice(prodB.labor_cost || 0)}</td>
                              <td className={`py-3.5 px-4 text-right font-mono font-bold ${
                                ((prodB.labor_cost || 0) - (prodA.labor_cost || 0)) > 0 ? 'text-rose-650' : ((prodB.labor_cost || 0) - (prodA.labor_cost || 0)) < 0 ? 'text-emerald-650' : 'text-slate-400'
                              }`}>
                                {((prodB.labor_cost || 0) - (prodA.labor_cost || 0)) > 0 ? '+' : ''}{formatPrice((prodB.labor_cost || 0) - (prodA.labor_cost || 0))}
                              </td>
                            </tr>
                            <tr className="bg-slate-50/50 font-semibold text-xs">
                              <td className="py-3.5 px-6 font-bold text-slate-700">Gastos Generales (Overhead)</td>
                              <td colSpan={2} className="py-3.5 px-4 text-right font-mono text-slate-650">{formatPrice(prodA.overhead_cost || 0)}</td>
                              <td colSpan={2} className="py-3.5 px-4 text-right font-mono text-slate-650">{formatPrice(prodB.overhead_cost || 0)}</td>
                              <td className={`py-3.5 px-4 text-right font-mono font-bold ${
                                ((prodB.overhead_cost || 0) - (prodA.overhead_cost || 0)) > 0 ? 'text-rose-650' : ((prodB.overhead_cost || 0) - (prodA.overhead_cost || 0)) < 0 ? 'text-emerald-650' : 'text-slate-400'
                              }`}>
                                {((prodB.overhead_cost || 0) - (prodA.overhead_cost || 0)) > 0 ? '+' : ''}{formatPrice((prodB.overhead_cost || 0) - (prodA.overhead_cost || 0))}
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="bg-white p-12 text-center text-slate-400 text-xs border border-slate-200/60 rounded-2xl shadow-sm">
                    Selecciona el Producto A y el Producto B en los selectores de arriba para ver la comparación detallada de sus componentes y costos asociados.
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: WHERE USED LOOKUP */}
            {bomExplorerTab === 'where_used' && (
              <div className="space-y-6">
                <div className="bg-white p-6 rounded-2xl border border-slate-200/60 shadow-sm space-y-4">
                  <div className="max-w-xl space-y-1.5">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">Materia Prima / Insumo a Buscar</label>
                    <select
                      className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 cursor-pointer focus:ring-4 focus:ring-brand-500/10 outline-none"
                      value={reverseInsumoId}
                      onChange={e => setReverseInsumoId(e.target.value)}
                    >
                      <option value="">-- Seleccionar Insumo --</option>
                      {products
                        .filter(p => bomComponentIds.has(p.id))
                        .map(p => (
                          <option key={p.id} value={p.id}>
                            {p.name} {p.sku ? `(${p.sku})` : ''} - [Costo: {formatPrice(p.cost_price || 0)}]
                          </option>
                        ))}
                    </select>
                  </div>
                </div>

                {selectedInsumo ? (
                  <div className="bg-white rounded-2xl border border-slate-200/60 shadow-sm overflow-hidden">
                    <div className="p-4 border-b border-slate-100">
                      <h4 className="font-black text-slate-900 text-xs uppercase tracking-wider">
                        Productos Fabricados que consumen: <span className="text-brand-650 normal-case font-extrabold">{selectedInsumo.name}</span>
                      </h4>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-150 bg-slate-50/50">
                            <th className="py-3 px-6 text-[9px] font-black text-slate-400 uppercase tracking-widest">Producto Destino (Padre)</th>
                            <th className="py-3 px-6 text-[9px] font-black text-slate-400 uppercase tracking-widest text-center">Tipo Producción</th>
                            <th className="py-3 px-6 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Cantidad de Insumo</th>
                            <th className="py-3 px-6 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Merma Configurada</th>
                            <th className="py-3 px-6 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Costo Insumo en Receta</th>
                            <th className="py-3 px-6 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Costo Simulado Total</th>
                            <th className="py-3 px-6 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">% Peso en Costo</th>
                            <th className="py-3 px-6 text-[9px] font-black text-slate-400 uppercase tracking-widest text-center">Acciones</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {usages.map(usage => {
                            const parent = products.find(p => p.id === usage.parent_product_id);
                            if (!parent) return null;

                            const qty = Number(usage.quantity);
                            const waste = Number(usage.waste_percentage || 0);
                            const effectiveQty = qty * (1 + waste / 100);
                            const insumoCostPrice = selectedInsumo.cost_price || 0;
                            const inputContribution = effectiveQty * insumoCostPrice;

                            const parentSimCost = getSimulatedBomCost(parent.id);
                            const costPercentage = parentSimCost > 0 ? (inputContribution / parentSimCost) * 100 : 0;

                            return (
                              <tr key={usage.id} className="text-xs hover:bg-slate-50/40">
                                <td className="py-4 px-6">
                                  <span className="font-bold text-slate-800 block">{parent.name}</span>
                                  <span className="text-[10px] text-slate-450 block font-mono">SKU: {parent.sku || '-'} | {parent.category}</span>
                                </td>
                                <td className="py-4 px-6 text-center">
                                  <span className={`inline-block text-[9px] font-bold uppercase px-2 py-0.5 rounded shadow-sm border ${
                                    parent.production_type === 'fabricado' ? 'bg-indigo-50 text-indigo-750 border-indigo-100' : 'bg-blue-50 text-blue-700 border-blue-100'
                                  }`}>
                                    {parent.production_type}
                                  </span>
                                </td>
                                <td className="py-4 px-6 text-right font-mono font-bold text-slate-700">
                                  {qty.toFixed(2)}
                                </td>
                                <td className="py-4 px-6 text-right font-mono font-semibold text-slate-500">
                                  {waste > 0 ? `+${waste}%` : '-'}
                                </td>
                                <td className="py-4 px-6 text-right font-mono font-bold text-slate-700">
                                  {formatPrice(inputContribution)}
                                </td>
                                <td className="py-4 px-6 text-right font-mono text-slate-650">
                                  {formatPrice(parentSimCost)}
                                </td>
                                <td className="py-4 px-6 text-right font-mono font-black text-slate-850">
                                  {costPercentage.toFixed(1)}%
                                </td>
                                <td className="py-4 px-6 text-center">
                                  <button
                                    onClick={() => {
                                      setExplorerProductId(parent.id);
                                      setBomExplorerTab('tree');
                                    }}
                                    className="px-2.5 py-1.5 bg-brand-50 hover:bg-brand-100 hover:text-brand-650 text-brand-600 font-black text-[10px] uppercase rounded-lg transition-colors cursor-pointer border border-brand-150 shadow-sm"
                                  >
                                    Ver en Árbol
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                          {usages.length === 0 && (
                            <tr>
                              <td colSpan={8} className="py-12 px-6 text-center text-slate-400 text-xs font-semibold">
                                Este insumo no se utiliza actualmente en ninguna receta activa de productos fabricados.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  <div className="bg-white p-12 text-center text-slate-400 text-xs border border-slate-200/60 rounded-2xl shadow-sm">
                    Selecciona una materia prima o insumo arriba para ver en qué recetas se utiliza y qué porcentaje del costo de fabricación representa.
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
}
