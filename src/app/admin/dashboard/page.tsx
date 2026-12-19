"use client";

import React, { useEffect, useRef, useState } from "react";
import { formatPrice } from "@/lib/utils";
import {
  TrendingUp,
  Package,
  Users,
  ShoppingCart,
  Award,
  ArrowUpRight,
  Loader2,
  Clock,
  RefreshCw,
  ArrowUpDown,
  ChevronDown,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ArrowUp,
  ArrowDown,
  Truck,
  MapPin,
  Search,
  DollarSign,
  Target,
  ShieldAlert,
  PlusCircle,
  Wallet,
  CheckCircle2,
  Sparkles,
  ArrowRightLeft,
  ChevronUp,
  ExternalLink,
  AlertCircle
} from "lucide-react";

export interface TodayDeliveryItem {
  id: string;
  order_id: string;
  legacy_code: string;
  customer_name: string;
  locality: string;
  address: string;
  google_maps_link?: string;
  total_amount: number;
  order_status: string;
  delivery_status: string;
  carrier_name?: string | null;
  run_number?: number | null;
  seller_id?: string;
  freight_type?: string;
}
import { dashboardChannelLabels, dashboardChannelSummary, dashboardOrderKey, dashboardRelatedOrder, dashboardSalesMix, matchesDashboardChannel, pagedDashboardQuery, retailOrderChannels, uniqueDashboardOrders, type DashboardChannel, type DashboardMixOrder, type DashboardSalesMix } from '@/lib/dashboardScope';
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { orderHistoryField } from "@/lib/orderHistory";
import CategorySalesChart, { CategoryData } from "@/components/dashboard/CategorySalesChart";
import OrderStatusChart, { OrderStatusData } from "@/components/dashboard/OrderStatusChart";
import SalesTrendChart, { DailyTrendPoint } from "@/components/dashboard/SalesTrendChart";
import WeeklyComparisonChart from "@/components/dashboard/WeeklyComparisonChart";
import CustomerSalesMix, { CustomerSalesMixAmounts } from '@/components/dashboard/CustomerSalesMix';
import { OrderStatusBadge } from "@/components/ui/Badge";

export interface TopCustomer {
  name: string;
  totalSales: number;
  ordersCount: number;
}

export interface LocalityRank {
  locality: string;
  totalSales: number;
  ordersCount: number;
}

const isCancelledStatus = (status: string | null | undefined) =>
  status === "Cancelado" || status === "Anulado";

type SalesMixReport = {
  today: DashboardSalesMix;
  month: DashboardSalesMix;
  range: DashboardSalesMix;
  byDay: Record<string, DashboardSalesMix>;
};

export default function AdminDashboard() {
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const loadAbortControllerRef = useRef<AbortController | null>(null);
  const sheetOrdersAbortRef = useRef<AbortController | null>(null);
  const salesMixAbortRef = useRef<AbortController | null>(null);
  const productReportAbortRef = useRef<AbortController | null>(null);
  const productReportOrderIds = useRef<string[]>([]);
  const [productReportStatus, setProductReportStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [salesMix, setSalesMix] = useState<SalesMixReport | null>(null);
  const [salesMixFailed, setSalesMixFailed] = useState(false);
  const [includeHistoricalOrders, setIncludeHistoricalOrders] = useState(false);
  const loadRequestIdRef = useRef(0);
  const staticMetaRef = useRef<{
    clientsCount: { count: number | null; error: any };
    productsCount: { count: number | null; error: any };
    sellers: { data: any[]; error: any };
  } | null>(null);
  const [productSortKey, setProductSortKey] = useState<'billing' | 'qty'>('billing');
  const [productSearchTerm, setProductSearchTerm] = useState('');
  const [productPage, setProductPage] = useState(1);
  const [productPageSize, setProductPageSize] = useState(10);
  const [allPeriodOrders, setAllPeriodOrders] = useState<any[]>([]);

  // Date Helpers
  const getTodayDate = () => {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const getRelativeDate = (daysAgo: number) => {
    const d = new Date();
    d.setDate(d.getDate() - daysAgo);
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const getStartOfWeek = () => {
    const d = new Date();
    const day = d.getDay();
    const diff = d.getDate() - day + (day === 0 ? -6 : 1);
    d.setDate(diff);
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const date = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${date}`;
  };

  const getStartOfMonth = () => {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    return `${year}-${month}-01`;
  };

  const getPreviousMonthRange = () => {
    const d = new Date();
    d.setMonth(d.getMonth() - 1);
    const year = d.getFullYear();
    const month = d.getMonth();
    const startStr = `${year}-${String(month + 1).padStart(2, '0')}-01`;
    const lastDay = new Date(year, month + 1, 0).getDate();
    const endStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    return { start: startStr, end: endStr };
  };

  const getMondayOfWeek = (dateStr: string) => {
    const [y, m, d] = dateStr.split("-").map(Number);
    const dateObj = new Date(y, m - 1, d);
    const day = dateObj.getDay();
    const diff = dateObj.getDate() - day + (day === 0 ? -6 : 1);
    const monday = new Date(dateObj.getFullYear(), dateObj.getMonth(), diff);
    const yyyy = monday.getFullYear();
    const mm = String(monday.getMonth() + 1).padStart(2, '0');
    const dd = String(monday.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  };

  const getSundayOfWeek = (dateStr: string) => {
    const [y, m, d] = dateStr.split("-").map(Number);
    const dateObj = new Date(y, m - 1, d);
    const day = dateObj.getDay();
    const diff = dateObj.getDate() - day + (day === 0 ? 0 : 7);
    const sunday = new Date(dateObj.getFullYear(), dateObj.getMonth(), diff);
    const yyyy = sunday.getFullYear();
    const mm = String(sunday.getMonth() + 1).padStart(2, '0');
    const dd = String(sunday.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  };

  const formatInputDisplay = (dateStr: string) => {
    if (!dateStr) return "";
    const parts = dateStr.split("-");
    if (parts.length !== 3) return dateStr;
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  };

  const formatPct = (value: number, total: number) => {
    if (total === 0) return "0.0%";
    const pct = (value / total) * 100;
    return `${pct.toFixed(1)}%`;
  };

  const [startDate, setStartDate] = useState(getStartOfMonth());
  const [endDate, setEndDate] = useState(getTodayDate());
  const [presetRange, setPresetRange] = useState("mes");

  // Custom Picker States
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [tempStartDate, setTempStartDate] = useState(startDate);
  const [tempEndDate, setTempEndDate] = useState(endDate);
  const [tempPresetRange, setTempPresetRange] = useState(presetRange);
  const [viewDate, setViewDate] = useState(new Date());
  const [hoveredDate, setHoveredDate] = useState<string | null>(null);

  // Stats & Data States
  const [stats, setStats] = useState({
    monthlySales: 0,
    activeOrders: 0,
    deliveredCount: 0,
    pendingCount: 0,
    cancelledCount: 0,
    totalOrdersCount: 0,
    deliveredBilling: 0,
    pendingBilling: 0,
    cancelledBilling: 0,
    totalBillingCount: 0,
    totalClients: 0,
    totalProducts: 0,
    averageOrderValue: 0,
    fulfillmentRate: 0,
    cancellationRate: 0,
    avgSalesPerSeller: 0,
    activeSellersCount: 0
  });

  // Period Comparison Variance States (% delta vs previous period)
  const [prevStats, setPrevStats] = useState<{
    salesVarPct: number | null;
    ordersVarPct: number | null;
    aovVarPct: number | null;
    deliveredVarPct: number | null;
    prevStartDate: string;
    prevEndDate: string;
  }>({
    salesVarPct: null,
    ordersVarPct: null,
    aovVarPct: null,
    deliveredVarPct: null,
    prevStartDate: "",
    prevEndDate: ""
  });

  // Today & Month Fixed Performance States
  const [todayStats, setTodayStats] = useState({
    sales: 0,
    ordersCount: 0,
    deliveredBilling: 0,
    pendingBilling: 0,
    cancelledBilling: 0,
    deliveredCount: 0,
    pendingCount: 0,
    cancelledCount: 0
  });

  const [monthStats, setMonthStats] = useState({
    sales: 0,
    ordersCount: 0,
    deliveredBilling: 0,
    pendingBilling: 0,
    cancelledBilling: 0,
    deliveredCount: 0,
    pendingCount: 0,
    cancelledCount: 0
  });

  // Today's Deliveries / En Reparto States
  const [todayDeliveries, setTodayDeliveries] = useState<TodayDeliveryItem[]>([]);
  const [todayDeliveryStats, setTodayDeliveryStats] = useState({
    totalCount: 0,
    totalAmount: 0,
    deliveredCount: 0,
    inTransitCount: 0,
    pendingCount: 0
  });
  const [todayDeliveryFilter, setTodayDeliveryFilter] = useState<'all' | 'in_transit' | 'delivered' | 'pending'>('all');
  const [todayDeliverySearch, setTodayDeliverySearch] = useState('');
  const [isTodayDeliveriesOpen, setIsTodayDeliveriesOpen] = useState(true);

  const [topSellers, setTopSellers] = useState<any[]>([]);
  const [topCustomers, setTopCustomers] = useState<TopCustomer[]>([]);
  const [topLocalities, setTopLocalities] = useState<LocalityRank[]>([]);
  const [leaderboardTab, setLeaderboardTab] = useState<"customers" | "sellers" | "localities">("customers");
  const [recentOrders, setRecentOrders] = useState<any[]>([]);
  const [productsSold, setProductsSold] = useState<any[]>([]);
  const [sellersList, setSellersList] = useState<any[]>([]);
  const [selectedChannel, setSelectedChannel] = useState<DashboardChannel>('all');
  const [channelSummary, setChannelSummary] = useState(() => dashboardChannelSummary([]));
  const [selectedSellerId, setSelectedSellerId] = useState<string>("all");
  const [unimportedSellerData, setUnimportedSellerData] = useState<{
    totalCount: number;
    totalAmount: number;
    todayOrdersCount: number;
    todayAmount: number;
    todayUnits: number;
    orders: any[];
  } | null>(null);

  const [categorySales, setCategorySales] = useState<CategoryData[]>([]);
  const [totalCategoryQty, setTotalCategoryQty] = useState<number>(0);
  const [orderStatusData, setOrderStatusData] = useState<OrderStatusData[]>([]);
  const [dailyTrendData, setDailyTrendData] = useState<DailyTrendPoint[]>([]);
  const [selectedCatFilter, setSelectedCatFilter] = useState<string>("all");
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string>("");

  const PRESETS = [
    { id: "hoy", label: "Hoy" },
    { id: "ayer", label: "Ayer" },
    { id: "7dias", label: "Últimos 7 días" },
    { id: "30dias", label: "Últimos 30 días" },
    { id: "semana", label: "Esta semana" },
    { id: "mes", label: "Este mes" },
    { id: "mes_pasado", label: "Mes pasado" },
    { id: "personalizado", label: "Personalizado" }
  ];

  const DAY_NAMES = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

  useEffect(() => {
    if (isPickerOpen) {
      setTempStartDate(startDate);
      setTempEndDate(endDate);
      setTempPresetRange(presetRange);
      if (startDate) {
        const parts = startDate.split("-");
        if (parts.length === 3) {
          setViewDate(new Date(Number(parts[0]), Number(parts[1]) - 1, 1));
        }
      }
    }
  }, [isPickerOpen, startDate, endDate, presetRange]);

  const getDaysInMonth = (year: number, month: number) => {
    return new Date(year, month + 1, 0).getDate();
  };

  const getFirstDayOfMonth = (year: number, month: number) => {
    const day = new Date(year, month, 1).getDay();
    return day === 0 ? 6 : day - 1;
  };

  const renderCalendarMonth = (year: number, month: number) => {
    const daysInMonth = getDaysInMonth(year, month);
    const firstDayIndex = getFirstDayOfMonth(year, month);

    const days = [];
    for (let i = 0; i < firstDayIndex; i++) {
      days.push(null);
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      days.push({
        dateStr,
        day: d
      });
    }
    return days;
  };

  const handleTempPresetChange = (preset: string) => {
    setTempPresetRange(preset);
    if (preset === "personalizado") return;

    let start = getTodayDate();
    let end = getTodayDate();

    switch (preset) {
      case "hoy":
        start = getTodayDate();
        end = getTodayDate();
        break;
      case "ayer":
        start = getRelativeDate(1);
        end = getRelativeDate(1);
        break;
      case "7dias":
        start = getRelativeDate(6);
        end = getTodayDate();
        break;
      case "30dias":
        start = getRelativeDate(29);
        end = getTodayDate();
        break;
      case "semana":
        start = getStartOfWeek();
        end = getTodayDate();
        break;
      case "mes":
        start = getStartOfMonth();
        end = getTodayDate();
        break;
      case "mes_pasado":
        const range = getPreviousMonthRange();
        start = range.start;
        end = range.end;
        break;
    }

    setTempStartDate(start);
    setTempEndDate(end);

    const parts = start.split("-");
    if (parts.length === 3) {
      setViewDate(new Date(Number(parts[0]), Number(parts[1]) - 1, 1));
    }
  };

  const handleDayClick = (dateStr: string) => {
    setTempPresetRange("personalizado");
    if (!tempStartDate || (tempStartDate && tempEndDate)) {
      setTempStartDate(dateStr);
      setTempEndDate("");
    } else {
      if (dateStr < tempStartDate) {
        setTempStartDate(dateStr);
        setTempEndDate("");
      } else {
        setTempEndDate(dateStr);
      }
    }
  };

  const getRangeLabel = () => {
    const startFmt = formatInputDisplay(startDate);
    const endFmt = formatInputDisplay(endDate);

    if (presetRange === "hoy") return `Hoy (${startFmt})`;
    if (presetRange === "ayer") return `Ayer (${startFmt})`;
    if (presetRange === "7dias") return `Últimos 7 días (${startFmt} - ${endFmt})`;
    if (presetRange === "30dias") return `Últimos 30 días (${startFmt} - ${endFmt})`;
    if (presetRange === "semana") return `Esta semana (${startFmt} - ${endFmt})`;
    if (presetRange === "mes") return `Este mes (${startFmt} - ${endFmt})`;
    if (presetRange === "mes_pasado") return `Mes pasado (${startFmt} - ${endFmt})`;
    return `Personalizado (${startFmt} - ${endFmt})`;
  };

  const getDayClasses = (dateStr: string) => {
    const isStart = dateStr === tempStartDate;
    const isEnd = dateStr === tempEndDate;
    const inRange = tempStartDate && tempEndDate && dateStr > tempStartDate && dateStr < tempEndDate;
    const inHoverRange = tempStartDate && !tempEndDate && hoveredDate && dateStr > tempStartDate && dateStr <= hoveredDate;
    const isToday = dateStr === getTodayDate();

    let classes = "w-8 h-8 flex items-center justify-center text-xs font-semibold relative transition-all cursor-pointer ";

    if (isStart && isEnd) {
      classes += "bg-brand-600 text-white rounded-lg z-10 shadow-xs";
    } else if (isStart) {
      classes += "bg-brand-600 text-white rounded-l-lg z-10 shadow-xs";
    } else if (isEnd) {
      classes += "bg-brand-600 text-white rounded-r-lg z-10 shadow-xs";
    } else if (inRange) {
      classes += "bg-brand-50 text-brand-700 rounded-none hover:bg-brand-100";
    } else if (inHoverRange) {
      classes += "bg-brand-50/60 text-brand-600 rounded-none hover:bg-brand-100";
    } else {
      classes += "text-slate-700 hover:bg-slate-100 hover:text-slate-900 rounded-lg";
    }

    if (isToday && !isStart && !isEnd) {
      classes += " border border-brand-500 text-brand-600 rounded-lg font-bold";
    }

    return { classes, isStart, isEnd };
  };

  const prevMonth = () => {
    setViewDate(prev => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));
  };

  const nextMonth = () => {
    setViewDate(prev => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));
  };

  const formatMonthHeader = (date: Date) => {
    const month = date.getMonth();
    const year = date.getFullYear();
    const names = [
      "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
      "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"
    ];
    return `${names[month]} ${year}`;
  };

  const calculatePreviousPeriod = (sDateStr: string, eDateStr: string) => {
    try {
      const s = new Date(sDateStr + "T00:00:00");
      const e = new Date(eDateStr + "T00:00:00");
      const durationDays = Math.max(1, Math.round((e.getTime() - s.getTime()) / (1000 * 3600 * 24)) + 1);

      const prevEnd = new Date(s.getTime());
      prevEnd.setDate(prevEnd.getDate() - 1);

      const prevStart = new Date(prevEnd.getTime());
      prevStart.setDate(prevStart.getDate() - durationDays + 1);

      const formatYMD = (d: Date) => {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
      };

      return {
        prevStartStr: formatYMD(prevStart),
        prevEndStr: formatYMD(prevEnd)
      };
    } catch (err) {
      return { prevStartStr: sDateStr, prevEndStr: eDateStr };
    }
  };

  const loadSheetOrders = async () => {
    sheetOrdersAbortRef.current?.abort();
    const controller = new AbortController();
    sheetOrdersAbortRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), 30000);

    try {
      const response = await fetch('/api/admin/unimported-orders', { signal: controller.signal });
      if (!response.ok) return;
      const result = await response.json();
      if (controller.signal.aborted || !result?.success) return;
      setUnimportedSellerData({
        totalCount: result.totalUnimportedCount || 0,
        totalAmount: result.unimportedOrders?.reduce((total: number, order: { totalAmount?: number }) => total + (order.totalAmount || 0), 0) || 0,
        todayOrdersCount: result.todayStats?.ordersCount || 0,
        todayAmount: result.todayStats?.totalAmount || 0,
        todayUnits: result.todayStats?.totalUnits || 0,
        orders: result.unimportedOrders || []
      });
    } catch (error) {
      if (!controller.signal.aborted) console.warn("No se pudo cargar pedidos sin importar:", error);
    } finally {
      window.clearTimeout(timeoutId);
      if (sheetOrdersAbortRef.current === controller) sheetOrdersAbortRef.current = null;
    }
  };

  const loadSalesMix = async (today: DashboardMixOrder[], month: DashboardMixOrder[], range: DashboardMixOrder[]) => {
    const controller = new AbortController();
    salesMixAbortRef.current = controller;
    const timeoutId = window.setTimeout(() => {
      if (salesMixAbortRef.current === controller) setSalesMixFailed(true);
      controller.abort();
    }, 25000);
    try {
      const clientIds = new Set<string>();
      for (const orders of [today, month, range]) {
        for (const order of orders) if (order.client_id) clientIds.add(order.client_id);
      }
      let firstSales: Record<string, string> = {};
      if (clientIds.size) {
        const { data, error } = await supabase.rpc('dashboard_customer_first_sale', { p_clients: [...clientIds] }).abortSignal(controller.signal);
        if (error) throw error;
        firstSales = data ?? {};
      }
      if (controller.signal.aborted || salesMixAbortRef.current !== controller) return;
      const selected = dashboardSalesMix(range, firstSales);
      setSalesMix({
        today: dashboardSalesMix(today, firstSales).totals,
        month: dashboardSalesMix(month, firstSales).totals,
        range: selected.totals, byDay: selected.byDay,
      });
    } catch {
      if (salesMixAbortRef.current === controller) setSalesMixFailed(true);
    } finally {
      window.clearTimeout(timeoutId);
      if (salesMixAbortRef.current === controller) salesMixAbortRef.current = null;
    }
  };

  const loadProductReport = async () => {
    productReportAbortRef.current?.abort();
    const controller = new AbortController();
    productReportAbortRef.current = controller;
    setProductReportStatus('loading');
    const timeout = window.setTimeout(() => {
      if (productReportAbortRef.current === controller) setProductReportStatus('error');
      controller.abort();
    }, 30000);

    try {
      const orderIds = productReportOrderIds.current;
      const fetchBatch = (ids: string[]) => pagedDashboardQuery(supabase.from('order_items')
        .select('id, order_id, product_name, quantity, unit_price, products(sku, category)')
        .in('order_id', ids)
        .order('id', { ascending: true })
        .abortSignal(controller.signal));
      const batchSize = 150; // Keep the PostgREST query URL short.
      const batchesPerWave = 4;
      const items: Awaited<ReturnType<typeof fetchBatch>>['data'] = [];
      for (let offset = 0; offset < orderIds.length; offset += batchSize * batchesPerWave) {
        const batches: ReturnType<typeof fetchBatch>[] = [];
        for (let start = offset; start < Math.min(offset + batchSize * batchesPerWave, orderIds.length); start += batchSize) {
          batches.push(fetchBatch(orderIds.slice(start, start + batchSize)));
        }
        for (const result of await Promise.all(batches)) {
          if (result.error) throw result.error;
          items.push(...result.data);
        }
        if (controller.signal.aborted) return;
      }
      // Preserve the original line order when assigning discounts to categories.
      items.sort((a, b) => a.id.localeCompare(b.id));

      const productSales: Record<string, { name: string, sku: string, category: string, qty: number, total: number }> = {};

      const getCategoryForProduct = (pNameRaw: string, dbCategoryRaw: string | undefined, orderPrimaryCategory?: string): string => {
        const pName = (pNameRaw || '').toLowerCase();
        let cat = dbCategoryRaw;
        const isDiscount = pName.includes('descuento') || pName.includes('bonificaci');

        if (isDiscount) {
          if (pName.includes('mep')) return 'MEPS';
          if (pName.includes('bomba')) return 'Bombas';
          return orderPrimaryCategory || 'Tanques de Agua';
        }

        if (/membrana\s+techos?\b/.test(pName)) return 'MEPS';

        if (pName.includes('bomba') || cat === 'Bombas') {
          return 'Bombas';
        } else if (pName.includes('puerta') || pName.includes('ventana') || cat === 'Aberturas') {
          return 'Aberturas';
        } else if (pName.includes('termotanque') || pName.includes('turboflex') || cat === 'Termotanques') {
          return 'Termotanques';
        } else if (
          cat === 'Complementos para tanques' ||
          cat === 'Tanques' ||
          cat === 'Tanques Bicapa' ||
          cat === 'Tanques Cisterna' ||
          cat === 'Tanques Tricapa Beige' ||
          cat === 'Tanques Tricapa Oferta' ||
          pName.includes('cuatr') ||
          pName.includes('cuatricapa') ||
          pName.includes('aquafort') ||
          pName.includes('tanque') ||
          pName.includes('cisterna') ||
          pName.includes('tricapa') ||
          pName.includes('bicapa') ||
          pName.includes('complemento') ||
          pName.includes('base') ||
          pName.includes('hierro') ||
          pName.includes('flotante') ||
          pName.includes('boya')
        ) {
          return 'Tanques de Agua';
        } else if (
          pName.includes('biofort') ||
          pName.includes('biodigestor') ||
          pName.includes('biolam') ||
          pName.includes('awaduct') ||
          pName.includes('desengrasadora') ||
          pName.includes('séptica') ||
          pName.includes('septica') ||
          pName.includes('cámara') ||
          pName.includes('camara') ||
          cat === 'Biodigestores' ||
          cat === 'Cámaras Sépticas' ||
          cat === 'Cámaras Desengrasadoras'
        ) {
          return 'Biodigestores';
        } else if (
          pName.includes('pintura') ||
          pName.includes('latex') ||
          pName.includes('látex') ||
          pName.includes('andina') ||
          pName.includes('lavable') ||
          pName.includes('zono') ||
          pName.includes('pinceleta') ||
          pName.includes('pincel') ||
          pName.includes('lija') ||
          pName.includes('rodillo') ||
          pName.includes('guante') ||
          pName.includes('fijador') ||
          pName.includes('sellador') ||
          pName.includes('enduido') ||
          pName.includes('endui') ||
          pName.includes('sintetico') ||
          pName.includes('sintético') ||
          cat === 'Pinturas' ||
          cat === 'Herramientas de pintura' ||
          cat === 'Accesorios de pintura'
        ) {
          return 'Pinturas';
        } else if (
          pName.includes('venda') ||
          pName.includes('mep') ||
          pName.includes('meps') ||
          (pName.includes('rodillo') && pName.includes('meps')) ||
          (pName.includes('guante') && pName.includes('meps')) ||
          pName.includes('equilibrio') ||
          cat === 'MEPS'
        ) {
          return 'MEPS';
        } else if (pName.includes('escalera')) {
          return 'Escaleras';
        } else if (!cat || cat.trim() === '' || cat === 'otro' || cat === 'Otros' || cat === 'Interno') {
          return 'Otros / General';
        }

        return cat;
      };

      const orderPrimaryCatMap: Record<string, string> = {};
      items.forEach(item => {
        const pName = item.product_name || '';
        const isDiscount = pName.toLowerCase().includes('descuento') || pName.toLowerCase().includes('bonificaci');
        if (!isDiscount) {
          const orderId = item.order_id;
          if (orderId && !orderPrimaryCatMap[orderId]) {
            const cat = getCategoryForProduct(pName, dashboardRelatedOrder(item.products)?.category);
            if (cat && cat !== 'Otros / General') {
              orderPrimaryCatMap[orderId] = cat;
            }
          }
        }
      });

      const catSalesMap: Record<string, {
        category: string;
        totalBilling: number;
        totalQty: number;
        productsMap: Record<string, number>;
      }> = {};

      let totalCatBillingAcc = 0;
      let totalCatQtyAcc = 0;

      items.forEach(item => {
        const rawSku = dashboardRelatedOrder(item.products)?.sku || 'SIN SKU';
        const normName = (item.product_name || 'DESCONOCIDO').trim();
        const key = normName.toLowerCase();
        const orderId = item.order_id;
        const orderPrimaryCat = orderPrimaryCatMap[orderId] || 'Tanques de Agua';

        const cat = getCategoryForProduct(normName, dashboardRelatedOrder(item.products)?.category, orderPrimaryCat);

        if (!productSales[key]) {
          productSales[key] = {
            name: normName,
            sku: rawSku,
            category: cat,
            qty: 0,
            total: 0
          };
        } else if (productSales[key].sku.startsWith('AUTO-') && !rawSku.startsWith('AUTO-') && rawSku !== 'SIN SKU') {
          productSales[key].sku = rawSku;
        }

        productSales[key].qty += Number(item.quantity) || 0;
        productSales[key].total += (Number(item.quantity) || 0) * (Number(item.unit_price) || 0);

        if (!catSalesMap[cat]) {
          catSalesMap[cat] = {
            category: cat,
            totalBilling: 0,
            totalQty: 0,
            productsMap: {}
          };
        }

        const qty = Number(item.quantity) || 0;
        const lineTotal = qty * (Number(item.unit_price) || 0);

        catSalesMap[cat].totalBilling += lineTotal;
        catSalesMap[cat].totalQty += qty;
        totalCatBillingAcc += lineTotal;
        totalCatQtyAcc += qty;

        const prodName = item.product_name || 'Desconocido';
        catSalesMap[cat].productsMap[prodName] = (catSalesMap[cat].productsMap[prodName] || 0) + lineTotal;
      });

      const sortedProductSales = Object.values(productSales);
      setProductsSold(sortedProductSales);

      const categorySalesList: CategoryData[] = Object.values(catSalesMap).map(c => {
        let topProd = '';
        let maxVal = -1;
        Object.entries(c.productsMap).forEach(([pName, val]) => {
          if (val > maxVal) {
            maxVal = val;
            topProd = pName;
          }
        });

        return {
          category: c.category,
          totalBilling: c.totalBilling,
          totalQty: c.totalQty,
          pctBilling: totalCatBillingAcc > 0 ? (c.totalBilling / totalCatBillingAcc) * 100 : 0,
          pctQty: totalCatQtyAcc > 0 ? (c.totalQty / totalCatQtyAcc) * 100 : 0,
          topProduct: topProd
        };
      });

      setCategorySales(categorySalesList);
      setTotalCategoryQty(totalCatQtyAcc);

      setProductReportStatus('ready');
    } catch (error) {
      if (controller.signal.aborted || productReportAbortRef.current !== controller) return;
      setProductReportStatus('error');
      console.warn('No se pudo cargar el desglose de productos:', error);
    } finally {
      window.clearTimeout(timeout);
      if (productReportAbortRef.current === controller) productReportAbortRef.current = null;
    }
  };

  const loadData = async (start: string, end: string, sellerId: string = selectedSellerId, channel: DashboardChannel = selectedChannel, includeHistory = includeHistoricalOrders) => {
    loadAbortControllerRef.current?.abort();
    productReportAbortRef.current?.abort();
    productReportAbortRef.current = null;
    productReportOrderIds.current = [];
    setProductReportStatus('loading');
    salesMixAbortRef.current?.abort();
    salesMixAbortRef.current = null;
    setSalesMix(null);
    setSalesMixFailed(false);
    const controller = new AbortController();
    const requestId = ++loadRequestIdRef.current;
    loadAbortControllerRef.current = controller;
    const timeoutId = window.setTimeout(() => {
      if (requestId === loadRequestIdRef.current) setLoadError('La consulta demoró demasiado. Reintentá o consultá un período más corto.');
      controller.abort();
    }, 30000);

    try {
      setLoading(true);
      setIsRefreshing(true);
      setLoadError('');
      void loadSheetOrders();

      const withSignal = <T extends { abortSignal: (signal: AbortSignal) => T }>(query: T) =>
        query.abortSignal(controller.signal);

      const { prevStartStr, prevEndStr } = calculatePreviousPeriod(start, end);
      const weeklyStart = getMondayOfWeek(start);
      const weeklyEnd = getSundayOfWeek(end);
      const todayStr = getTodayDate();
      const startOfMonthStr = getStartOfMonth();
      const rangeContainsMonth = start <= startOfMonthStr && end >= todayStr;
      const rangeContainsWeekly = start <= weeklyStart && end >= weeklyEnd;

      let recentQuery = supabase.from("orders")
        .select("id, legacy_code, customer_name, total_amount, status, created_at, order_date, seller_id, channel")
        .order("created_at", { ascending: false })
        .limit(6);

      let rangeQuery = supabase.from("orders")
        .select("id, client_id, legacy_code, customer_name, locality, total_amount, status, seller_id, channel, order_date, created_at")
        .gte("order_date", start)
        .lte("order_date", end);

      let prevRangeQuery = supabase.from("orders")
        .select("id, legacy_code, total_amount, status, seller_id, channel, order_date")
        .gte("order_date", prevStartStr)
        .lte("order_date", prevEndStr);

      let monthOrdersQuery = supabase.from("orders")
        .select("id, client_id, legacy_code, customer_name, locality, total_amount, status, seller_id, channel, order_date, created_at")
        .gte("order_date", startOfMonthStr)
        .lte("order_date", todayStr);

      let weeklyOrdersQuery = supabase.from("orders")
        .select("id, legacy_code, customer_name, locality, total_amount, status, seller_id, channel, order_date, created_at")
        .gte("order_date", weeklyStart)
        .lte("order_date", weeklyEnd);

      // Las entregas del gráfico se buscan por su propia fecha, sin limitar
      // los pedidos a los que fueron tomados dentro del período seleccionado.
      const deliverySelect = "id, order_id, real_delivery_date, orders!inner(id, legacy_code, total_amount, seller_id, channel, status)";
      let datedDeliveriesQuery = supabase.from("deliveries")
        .select(deliverySelect)
        .eq("status", "entregado")
        .gte("real_delivery_date", start)
        .lte("real_delivery_date", end);

      recentQuery = recentQuery.eq('employee_withdrawal', false);
      rangeQuery = rangeQuery.eq('employee_withdrawal', false);
      prevRangeQuery = prevRangeQuery.eq('employee_withdrawal', false);
      monthOrdersQuery = monthOrdersQuery.eq('employee_withdrawal', false);
      weeklyOrdersQuery = weeklyOrdersQuery.eq('employee_withdrawal', false);
      datedDeliveriesQuery = datedDeliveriesQuery.eq('orders.employee_withdrawal', false);

      if (!includeHistory) {
        recentQuery = recentQuery.is(orderHistoryField, null);
        rangeQuery = rangeQuery.is(orderHistoryField, null);
        prevRangeQuery = prevRangeQuery.is(orderHistoryField, null);
        monthOrdersQuery = monthOrdersQuery.is(orderHistoryField, null);
        weeklyOrdersQuery = weeklyOrdersQuery.is(orderHistoryField, null);
        datedDeliveriesQuery = datedDeliveriesQuery.is(`orders.${orderHistoryField}`, null);
      }

      if (channel === 'mayorista') recentQuery = recentQuery.eq('channel', 'mayorista');
      if (channel === 'minorista') recentQuery = recentQuery.in('channel', retailOrderChannels);
      if (channel === 'unclassified') recentQuery = recentQuery.or(`channel.is.null,channel.not.in.(${['mayorista', ...retailOrderChannels].join(',')})`);

      if (sellerId !== "all") {
        recentQuery = recentQuery.eq("seller_id", sellerId);
        rangeQuery = rangeQuery.eq("seller_id", sellerId);
        prevRangeQuery = prevRangeQuery.eq("seller_id", sellerId);
        monthOrdersQuery = monthOrdersQuery.eq("seller_id", sellerId);
        weeklyOrdersQuery = weeklyOrdersQuery.eq("seller_id", sellerId);
        datedDeliveriesQuery = datedDeliveriesQuery.eq("orders.seller_id", sellerId);
      }

      // Reuse static catalog counts/sellers across filter changes (avoids repeating a 94k-row
      // exact clients count on every date/seller/channel change) and run active period queries in parallel.
      const cachedMeta = staticMetaRef.current;
      const [
        clientsCountRes,
        productsCountRes,
        sellersRes,
        recentOrdersRes,
        ordersInRangeRes,
        prevOrdersRes,
        weeklyOrdersFetchedRes,
        monthOrdersFetchedRes,
        datedDeliveriesRes,
      ] = await Promise.all([
        cachedMeta ? Promise.resolve(cachedMeta.clientsCount) : withSignal(supabase.from("clients").select("id", { count: "exact", head: true })),
        cachedMeta ? Promise.resolve(cachedMeta.productsCount) : withSignal(supabase.from("products").select("id", { count: "exact", head: true })),
        cachedMeta ? Promise.resolve(cachedMeta.sellers) : pagedDashboardQuery(withSignal(supabase.from("sellers").select("id, full_name").order("id", { ascending: true }))),
        withSignal(recentQuery),
        pagedDashboardQuery(withSignal(rangeQuery.order("id", { ascending: true }))),
        pagedDashboardQuery(withSignal(prevRangeQuery.order("id", { ascending: true }))),
        rangeContainsWeekly ? Promise.resolve(null) : pagedDashboardQuery(withSignal(weeklyOrdersQuery.order("id", { ascending: true }))),
        rangeContainsMonth ? Promise.resolve(null) : pagedDashboardQuery(withSignal(monthOrdersQuery.order("id", { ascending: true }))),
        pagedDashboardQuery(withSignal(datedDeliveriesQuery.order("id", { ascending: true }))),
      ]);
      if (controller.signal.aborted || requestId !== loadRequestIdRef.current) return;

      if (!cachedMeta && !clientsCountRes.error && !productsCountRes.error && !sellersRes.error) {
        staticMetaRef.current = {
          clientsCount: clientsCountRes,
          productsCount: productsCountRes,
          sellers: sellersRes,
        };
      }

      const weeklyOrdersRes = weeklyOrdersFetchedRes ?? {
        data: (ordersInRangeRes.data || []).filter(order => order.order_date >= weeklyStart && order.order_date <= weeklyEnd),
        error: null,
      };
      const monthOrdersRes = monthOrdersFetchedRes ?? {
        data: (ordersInRangeRes.data || []).filter(order => order.order_date >= startOfMonthStr && order.order_date <= todayStr),
        error: null,
      };

      const queryResults = [
        ["clients", clientsCountRes],
        ["products", productsCountRes],
        ["sellers", sellersRes],
        ["recent orders", recentOrdersRes],
        ["orders in range", ordersInRangeRes],
        ["previous-period orders", prevOrdersRes],
        ["weekly orders", weeklyOrdersRes],
        ["month orders", monthOrdersRes],
        ["dated deliveries", datedDeliveriesRes]
      ] as const;

      const failedQuery = queryResults.find(([, result]) => result?.error);
      const failedError = failedQuery?.[1]?.error;
      if (failedQuery && failedError) {
        throw new Error(`Error en ${failedQuery[0]}: ${failedError.message}`);
      }

      // The operational routing list remains on its own screen; the chart
      // above uses only completed delivery dates and order amounts.
      const todayDeliveriesRes = { data: [] as never[] };

      setChannelSummary(dashboardChannelSummary(uniqueDashboardOrders(ordersInRangeRes.data || [])));
      ordersInRangeRes.data = ordersInRangeRes.data.filter(order => matchesDashboardChannel(order, channel));
      prevOrdersRes.data = prevOrdersRes.data.filter(order => matchesDashboardChannel(order, channel));
      monthOrdersRes.data = monthOrdersRes.data.filter(order => matchesDashboardChannel(order, channel));
      const todayOrdersRes = { data: monthOrdersRes.data.filter(order => order.order_date === todayStr) };
      weeklyOrdersRes.data = weeklyOrdersRes.data.filter(order => matchesDashboardChannel(order, channel));
      datedDeliveriesRes.data = datedDeliveriesRes.data.filter(delivery => matchesDashboardChannel(dashboardRelatedOrder(delivery.orders), channel));

      const rawOrdersInRange = ordersInRangeRes.data || [];
      const rawPrevOrders = prevOrdersRes.data || [];
      const sellers = sellersRes.data || [];
      setSellersList(sellers);

      // Deduplicate current period orders
      const seenLegacyCodes = new Set<string>();
      const ordersInRange = rawOrdersInRange.filter(o => {
        if (o.legacy_code && String(o.legacy_code).trim() !== '') {
          const code = dashboardOrderKey(o);
          if (seenLegacyCodes.has(code)) return false;
          seenLegacyCodes.add(code);
        }
        return true;
      });

      // Deduplicate previous period orders
      const seenPrevCodes = new Set<string>();
      const prevOrdersInRange = rawPrevOrders.filter(o => {
        if (o.legacy_code && String(o.legacy_code).trim() !== '') {
          const code = dashboardOrderKey(o);
          if (seenPrevCodes.has(code)) return false;
          seenPrevCodes.add(code);
        }
        return true;
      });

      // Current Period Sales Sum (all except Cancelado)
      const activeOrdersList = ordersInRange.filter(o => !isCancelledStatus(o.status));
      const salesSum = activeOrdersList.reduce((acc, o) => acc + (Number(o.total_amount) || 0), 0);

      // Previous Period Sales & AOV
      const prevActiveOrders = prevOrdersInRange.filter(o => !isCancelledStatus(o.status));
      const prevSalesSum = prevActiveOrders.reduce((acc, o) => acc + (Number(o.total_amount) || 0), 0);
      const prevOrdersCount = prevOrdersInRange.length;
      const prevAOV = prevActiveOrders.length > 0 ? prevSalesSum / prevActiveOrders.length : 0;
      const prevDeliveredBilling = prevOrdersInRange.filter(o => o.status === "Entregado").reduce((acc, o) => acc + (Number(o.total_amount) || 0), 0);

      // Compute Period-over-Period Variances (% delta)
      const salesVarPct = prevSalesSum > 0 ? ((salesSum - prevSalesSum) / prevSalesSum) * 100 : null;
      const ordersVarPct = prevOrdersCount > 0 ? ((ordersInRange.length - prevOrdersCount) / prevOrdersCount) * 100 : null;
      const currentAOV = activeOrdersList.length > 0 ? salesSum / activeOrdersList.length : 0;
      const aovVarPct = prevAOV > 0 ? ((currentAOV - prevAOV) / prevAOV) * 100 : null;
      const deliveredVarPct = prevDeliveredBilling > 0 ? (((ordersInRange.filter(o => o.status === "Entregado").reduce((acc, o) => acc + (Number(o.total_amount) || 0), 0)) - prevDeliveredBilling) / prevDeliveredBilling) * 100 : null;

      setPrevStats({
        salesVarPct,
        ordersVarPct,
        aovVarPct,
        deliveredVarPct,
        prevStartDate: prevStartStr,
        prevEndDate: prevEndStr
      });

      const deliveredCount = ordersInRange.filter(o => o.status === "Entregado").length;
      const deliveringCount = ordersInRange.filter(o => o.status === "Entregando").length;
      const cancelledCount = ordersInRange.filter(o => isCancelledStatus(o.status)).length;
      const totalOrdersCount = ordersInRange.length;
      const pendingCount = totalOrdersCount - deliveredCount - deliveringCount - cancelledCount;

      setOrderStatusData([
        { label: "Pendientes", count: pendingCount, color: "#2563eb" },
        { label: "Entregados", count: deliveredCount, color: "#10b981" },
        { label: "Entregando", count: deliveringCount, color: "#f59e0b" },
        { label: "Anulados", count: cancelledCount, color: "#e11d48" }
      ]);

      const deliveredBilling = ordersInRange
        .filter(o => o.status === "Entregado")
        .reduce((acc, o) => acc + (Number(o.total_amount) || 0), 0);
      const pendingBilling = ordersInRange
        .filter(o => o.status !== "Entregado" && !isCancelledStatus(o.status))
        .reduce((acc, o) => acc + (Number(o.total_amount) || 0), 0);
      const cancelledBilling = ordersInRange
        .filter(o => isCancelledStatus(o.status))
        .reduce((acc, o) => acc + (Number(o.total_amount) || 0), 0);
      const totalBillingCount = deliveredBilling + pendingBilling + cancelledBilling;

      const fulfillmentRate = totalOrdersCount > 0 ? (deliveredCount / totalOrdersCount) * 100 : 0;
      const cancellationRate = totalOrdersCount > 0 ? (cancelledCount / totalOrdersCount) * 100 : 0;

      // Top Sellers
      const sellerSales: Record<string, number> = {};
      ordersInRange
        .filter(o => !isCancelledStatus(o.status))
        .forEach(o => {
          if (o.seller_id) {
            sellerSales[o.seller_id] = (sellerSales[o.seller_id] || 0) + (Number(o.total_amount) || 0);
          }
        });

      const sellersRanked = Object.entries(sellerSales)
        .map(([id, sales]) => {
          const seller = sellers.find(s => s.id === id);
          return {
            id,
            name: seller ? seller.full_name : "Vendedor Desconocido",
            sales
          };
        })
        .sort((a, b) => b.sales - a.sales)
        .slice(0, 5);

      const activeSellersCount = Object.keys(sellerSales).length;
      const avgSalesPerSeller = activeSellersCount > 0 ? salesSum / activeSellersCount : 0;

      // Top Customers
      const customerSalesMap: Record<string, { name: string; totalSales: number; ordersCount: number }> = {};
      ordersInRange
        .filter(o => !isCancelledStatus(o.status))
        .forEach(o => {
          const name = (o.customer_name || 'Cliente sin Nombre').trim();
          if (!customerSalesMap[name]) {
            customerSalesMap[name] = { name, totalSales: 0, ordersCount: 0 };
          }
          customerSalesMap[name].totalSales += (Number(o.total_amount) || 0);
          customerSalesMap[name].ordersCount += 1;
        });

      const customersRanked = Object.values(customerSalesMap)
        .sort((a, b) => b.totalSales - a.totalSales)
        .slice(0, 5);

      // Top Localities
      const localityMap: Record<string, { locality: string; totalSales: number; ordersCount: number }> = {};
      ordersInRange
        .filter(o => !isCancelledStatus(o.status))
        .forEach(o => {
          const locName = (o.locality || 'Sin Localidad / Mostrador').trim();
          if (!localityMap[locName]) {
            localityMap[locName] = { locality: locName, totalSales: 0, ordersCount: 0 };
          }
          localityMap[locName].totalSales += (Number(o.total_amount) || 0);
          localityMap[locName].ordersCount += 1;
        });

      const localitiesRanked = Object.values(localityMap)
        .sort((a, b) => b.totalSales - a.totalSales)
        .slice(0, 5);

      setTopSellers(sellersRanked);
      setTopCustomers(customersRanked);
      setTopLocalities(localitiesRanked);

      setStats({
        monthlySales: salesSum,
        activeOrders: totalOrdersCount,
        deliveredCount,
        pendingCount,
        cancelledCount,
        totalOrdersCount,
        deliveredBilling,
        pendingBilling,
        cancelledBilling,
        totalBillingCount,
        totalClients: clientsCountRes.count || 0,
        totalProducts: productsCountRes.count || 0,
        averageOrderValue: currentAOV,
        fulfillmentRate,
        cancellationRate,
        avgSalesPerSeller,
        activeSellersCount
      });

      // Compute Today Stats
      const rawTodayOrders = todayOrdersRes.data || [];
      const seenTodayCodes = new Set<string>();
      const todayOrders = rawTodayOrders.filter(o => {
        if (o.legacy_code && String(o.legacy_code).trim() !== '') {
          const code = dashboardOrderKey(o);
          if (seenTodayCodes.has(code)) return false;
          seenTodayCodes.add(code);
        }
        return true;
      });

      const todayActiveOrders = todayOrders.filter(o => !isCancelledStatus(o.status));
      const todaySales = todayActiveOrders.reduce((sum, o) => sum + (Number(o.total_amount) || 0), 0);
      const todayDeliveredBilling = todayOrders
        .filter(o => o.status === "Entregado")
        .reduce((sum, o) => sum + (Number(o.total_amount) || 0), 0);
      const todayPendingBilling = todayOrders
        .filter(o => ["Pendiente", "Confirmado", "Entregando"].includes(o.status))
        .reduce((sum, o) => sum + (Number(o.total_amount) || 0), 0);
      const todayCancelledBilling = todayOrders
        .filter(o => isCancelledStatus(o.status))
        .reduce((sum, o) => sum + (Number(o.total_amount) || 0), 0);
      const todayDeliveredCount = todayOrders.filter(o => o.status === "Entregado").length;
      const todayPendingCount = todayOrders.filter(o => ["Pendiente", "Confirmado", "Entregando"].includes(o.status)).length;
      const todayCancelledCount = todayOrders.filter(o => isCancelledStatus(o.status)).length;

      setTodayStats({
        sales: todaySales,
        ordersCount: todayActiveOrders.length,
        deliveredBilling: todayDeliveredBilling,
        pendingBilling: todayPendingBilling,
        cancelledBilling: todayCancelledBilling,
        deliveredCount: todayDeliveredCount,
        pendingCount: todayPendingCount,
        cancelledCount: todayCancelledCount
      });

      // Compute Month Stats
      const rawMonthOrders = monthOrdersRes.data || [];
      const seenMonthCodes = new Set<string>();
      const monthOrders = rawMonthOrders.filter(o => {
        if (o.legacy_code && String(o.legacy_code).trim() !== '') {
          const code = dashboardOrderKey(o);
          if (seenMonthCodes.has(code)) return false;
          seenMonthCodes.add(code);
        }
        return true;
      });

      const monthActiveOrders = monthOrders.filter(o => !isCancelledStatus(o.status));
      const monthSales = monthActiveOrders.reduce((sum, o) => sum + (Number(o.total_amount) || 0), 0);
      const monthDeliveredBilling = monthOrders
        .filter(o => o.status === "Entregado")
        .reduce((sum, o) => sum + (Number(o.total_amount) || 0), 0);
      const monthPendingBilling = monthOrders
        .filter(o => ["Pendiente", "Confirmado", "Entregando"].includes(o.status))
        .reduce((sum, o) => sum + (Number(o.total_amount) || 0), 0);
      const monthCancelledBilling = monthOrders
        .filter(o => isCancelledStatus(o.status))
        .reduce((sum, o) => sum + (Number(o.total_amount) || 0), 0);
      const monthDeliveredCount = monthOrders.filter(o => o.status === "Entregado").length;
      const monthPendingCount = monthOrders.filter(o => ["Pendiente", "Confirmado", "Entregando"].includes(o.status)).length;
      const monthCancelledCount = monthOrders.filter(o => isCancelledStatus(o.status)).length;

      setMonthStats({
        sales: monthSales,
        ordersCount: monthActiveOrders.length,
        deliveredBilling: monthDeliveredBilling,
        pendingBilling: monthPendingBilling,
        cancelledBilling: monthCancelledBilling,
        deliveredCount: monthDeliveredCount,
        pendingCount: monthPendingCount,
        cancelledCount: monthCancelledCount
      });

      // Compute Deliveries Scheduled/In-Transit Today
      const deliveriesMap = new Map<string, TodayDeliveryItem>();

      (todayDeliveriesRes.data || []).forEach((d: any) => {
        const o = d.orders;
        if (o && !isCancelledStatus(o.status)) {
          if (sellerId !== "all" && o.seller_id !== sellerId) return;
          deliveriesMap.set(o.id, {
            id: d.id || o.id,
            order_id: o.id,
            legacy_code: o.legacy_code || 'S/C',
            customer_name: o.customer_name || 'Sin nombre',
            locality: o.locality || 'Sin localidad',
            address: o.address || '',
            google_maps_link: o.google_maps_link || '',
            total_amount: Number(o.total_amount) || 0,
            order_status: o.status,
            delivery_status: d.status || 'pendiente_ruteo',
            carrier_name: d.carriers?.name || null,
            run_number: d.run_number || null,
            seller_id: o.seller_id,
            freight_type: o.freight_type || 'Regular'
          });
        }
      });

      const deliveryItems = Array.from(deliveriesMap.values()).sort((a, b) => {
        const getPriority = (item: TodayDeliveryItem) => {
          if (item.delivery_status === 'en_recorrido' || item.order_status === 'Entregando') return 1;
          if (item.delivery_status === 'ruteado' || item.delivery_status === 'pendiente_ruteo') return 2;
          if (item.delivery_status === 'entregado' || item.order_status === 'Entregado') return 3;
          return 4;
        };
        return getPriority(a) - getPriority(b);
      });

      const deliveryTotalAmount = deliveryItems.reduce((acc, item) => acc + item.total_amount, 0);
      const delDelivered = deliveryItems.filter(i => i.delivery_status === 'entregado' || i.order_status === 'Entregado').length;
      const delInTransit = deliveryItems.filter(i =>
        (i.delivery_status === 'en_recorrido' || i.order_status === 'Entregando') &&
        i.delivery_status !== 'entregado' && i.order_status !== 'Entregado'
      ).length;
      const delPending = Math.max(0, deliveryItems.length - delDelivered - delInTransit);

      setTodayDeliveries(deliveryItems);
      setTodayDeliveryStats({
        totalCount: deliveryItems.length,
        totalAmount: deliveryTotalAmount,
        deliveredCount: delDelivered,
        inTransitCount: delInTransit,
        pendingCount: delPending
      });

      // Deduplicate weekly orders (covers full weeks including boundary days)
      const seenWeeklyCodes = new Set<string>();
      const deduplicatedWeeklyOrders = (weeklyOrdersRes.data || []).filter(o => {
        if (o.legacy_code && String(o.legacy_code).trim() !== '') {
          const code = dashboardOrderKey(o);
          if (seenWeeklyCodes.has(code)) return false;
          seenWeeklyCodes.add(code);
        }
        return true;
      });
      setAllPeriodOrders(deduplicatedWeeklyOrders);

      const formattedRecent = (recentOrdersRes.data || []).map(o => {
        const seller = sellers.find(s => s.id === o.seller_id);
        return {
          ...o,
          sellerName: seller ? seller.full_name : "Desconocido"
        };
      });
      setRecentOrders(formattedRecent);

      const generateDateRange = (startDateStr: string, endDateStr: string) => {
        const dates: string[] = [];
        try {
          let curr = new Date(startDateStr + "T00:00:00");
          const stop = new Date(endDateStr + "T00:00:00");
          while (curr <= stop) {
            const y = curr.getFullYear();
            const m = String(curr.getMonth() + 1).padStart(2, '0');
            const d = String(curr.getDate()).padStart(2, '0');
            dates.push(`${y}-${m}-${d}`);
            curr.setDate(curr.getDate() + 1);
          }
        } catch (e) {
          dates.push(startDateStr);
        }
        return dates.length > 0 ? dates : [startDateStr];
      };

      const dateRange = generateDateRange(start, end);

      const deliveredByDate = new Map<string, { count: number; amount: number }>();
      const seenDeliveredOrders = new Set<string>();
      (datedDeliveriesRes.data || []).forEach((delivery) => {
        const order = Array.isArray(delivery.orders) ? delivery.orders[0] : delivery.orders;
        if (!order || isCancelledStatus(order.status)) return;
        const orderKey = dashboardOrderKey(order);
        if (seenDeliveredOrders.has(orderKey)) return;
        const deliveredDate = delivery.real_delivery_date || "";
        if (deliveredDate < start || deliveredDate > end) return;
        seenDeliveredOrders.add(orderKey);
        const day = deliveredByDate.get(deliveredDate) || { count: 0, amount: 0 };
        day.count += 1;
        day.amount += Number(order.total_amount) || 0;
        deliveredByDate.set(deliveredDate, day);
      });

      const dailyTrendList: DailyTrendPoint[] = dateRange.map(dStr => {
        const parts = dStr.split("-");
        const displayDate = parts.length === 3 ? `${parts[2]}/${parts[1]}` : dStr;

        const ordersOnDate = ordersInRange.filter(o => {
          const oDate = (o.order_date || o.created_at || "").slice(0, 10);
          return oDate === dStr;
        });

        const activeOnDate = ordersOnDate.filter(o => !isCancelledStatus(o.status));
        const salesOnDate = activeOnDate.reduce((acc, o) => acc + (Number(o.total_amount) || 0), 0);

        const deliveredOnDate = deliveredByDate.get(dStr) || { count: 0, amount: 0 };

        return {
          date: dStr,
          displayDate,
          sales: salesOnDate,
          ordersCount: ordersOnDate.length,
          deliveredCount: deliveredOnDate.count,
          deliveredSales: deliveredOnDate.amount
        };
      });

      setDailyTrendData(dailyTrendList);
      productReportOrderIds.current = activeOrdersList.filter(order => order.status != null).map(order => order.id);
      void loadProductReport();
      void loadSalesMix(todayActiveOrders, monthActiveOrders, activeOrdersList);
      setLastRefreshedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));

    } catch (err) {
      if (requestId !== loadRequestIdRef.current) return;

      const errorMessage = controller.signal.aborted ? 'La consulta demoró demasiado. Probá con un período más corto o reintentá.' : err instanceof Error ? err.message : String(err);
      setLoadError(errorMessage);
      console.error("Error loading admin dashboard stats:", errorMessage, err);
    } finally {
      window.clearTimeout(timeoutId);
      if (loadAbortControllerRef.current === controller) {
        loadAbortControllerRef.current = null;
        setLoading(false);
        setIsRefreshing(false);
      }
    }
  };

  useEffect(() => {
    loadData(startDate, endDate);

    return () => {
      loadAbortControllerRef.current?.abort();
      sheetOrdersAbortRef.current?.abort();
      salesMixAbortRef.current?.abort();
      salesMixAbortRef.current = null;
      productReportAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    setProductPage(1);
  }, [selectedCatFilter, productSearchTerm, productSortKey, productPageSize]);

  if (loading) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-8 h-8 text-brand-600 animate-spin" />
        <p className="text-slate-500 font-medium text-xs">Cargando métricas consolidadas...</p>
      </div>
    );
  }

  if (loadError) return <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-6">
    <h1 className="text-xl font-bold text-slate-900">Dashboard General</h1>
    <p className="mt-2 text-sm text-rose-800">No pudimos cargar las métricas de {dashboardChannelLabels[selectedChannel].toLowerCase()}: {loadError}</p>
    <button onClick={() => loadData(startDate, endDate)} className="mt-4 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white">Reintentar</button>
    <button onClick={() => {
      const start = getStartOfMonth();
      const end = getTodayDate();
      setStartDate(start);
      setEndDate(end);
      setPresetRange('mes');
      loadData(start, end);
    }} className="ml-2 mt-4 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700">Ver este mes</button>
  </div>;

  const filteredTodayDeliveries = todayDeliveries
    .filter((item) => {
      if (todayDeliveryFilter === 'in_transit') {
        return (item.delivery_status === 'en_recorrido' || item.order_status === 'Entregando') &&
               item.delivery_status !== 'entregado' && item.order_status !== 'Entregado';
      }
      if (todayDeliveryFilter === 'delivered') {
        return item.delivery_status === 'entregado' || item.order_status === 'Entregado';
      }
      if (todayDeliveryFilter === 'pending') {
        return item.delivery_status !== 'entregado' &&
               item.order_status !== 'Entregado' &&
               item.delivery_status !== 'en_recorrido' &&
               item.order_status !== 'Entregando';
      }
      return true;
    })
    .filter((item) => {
      if (!todayDeliverySearch.trim()) return true;
      const term = todayDeliverySearch.toLowerCase();
      return (
        item.customer_name.toLowerCase().includes(term) ||
        item.legacy_code.toLowerCase().includes(term) ||
        item.locality.toLowerCase().includes(term) ||
        item.address.toLowerCase().includes(term) ||
        (item.carrier_name && item.carrier_name.toLowerCase().includes(term))
      );
    });

  const sortedProductsSold = [...productsSold]
    .filter((p) => selectedCatFilter === "all" || p.category === selectedCatFilter)
    .filter((p) => {
      if (!productSearchTerm.trim()) return true;
      const term = productSearchTerm.toLowerCase();
      return p.name.toLowerCase().includes(term) || (p.sku && p.sku.toLowerCase().includes(term));
    })
    .sort((a, b) => {
      if (productSortKey === "qty") {
        return b.qty - a.qty;
      } else {
        return b.total - a.total;
      }
    });

  const totalProductPages = Math.max(1, Math.ceil(sortedProductsSold.length / productPageSize));
  const paginatedProducts = sortedProductsSold.slice(
    (productPage - 1) * productPageSize,
    productPage * productPageSize
  );

  const month1Year = viewDate.getFullYear();
  const month1Month = viewDate.getMonth();
  const month1Days = renderCalendarMonth(month1Year, month1Month);

  const nextMonthDate = new Date(month1Year, month1Month + 1, 1);
  const month2Year = nextMonthDate.getFullYear();
  const month2Month = nextMonthDate.getMonth();
  const month2Days = renderCalendarMonth(month2Year, month2Month);

  return (
    <div className="space-y-6 pb-12">
      {/* Title & Top Toolbar */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">
            Dashboard General
          </h1>
          <p className="text-xs text-slate-500 font-normal mt-0.5">
            {dashboardChannelLabels[selectedChannel]} · Ventas y distribución. Clientes y catálogo: conteos globales.
            {lastRefreshedAt && (
              <span className="text-slate-400 ml-1">
                (Actualizado: {lastRefreshedAt})
              </span>
            )}
          </p>
        </div>

        {/* Global Filters & Manual Refresh */}
        <div className="bg-white p-2 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col md:flex-row items-stretch md:items-center gap-2.5 w-full md:w-auto">
          {/* Refresh Button */}
          <button
            type="button"
            onClick={() => loadData(startDate, endDate, selectedSellerId)}
            disabled={isRefreshing}
            className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            title="Refrescar datos"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-brand-600' : ''}`} />
            <span>Refrescar</span>
          </button>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <label className="flex shrink-0 items-center gap-2 px-2 py-1.5 text-xs font-semibold text-slate-700">
              <input type="checkbox" checked={includeHistoricalOrders} onChange={event => {
                const includeHistory = event.target.checked;
                setIncludeHistoricalOrders(includeHistory);
                loadData(startDate, endDate, selectedSellerId, selectedChannel, includeHistory);
              }} />
              Incluir histórico
            </label>
            <div className="min-w-[150px]">
              <label htmlFor="dashboard-channel" className="sr-only">Canal del dashboard</label>
              <select id="dashboard-channel" value={selectedChannel} onChange={event => {
                const channel = event.target.value as DashboardChannel;
                setSelectedChannel(channel);
                setProductPage(1);
                loadData(startDate, endDate, selectedSellerId, channel);
              }} className="select-standard py-1.5">
                {Object.entries(dashboardChannelLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
            {/* Seller Filter */}
            <div className="min-w-[150px]">
              <select
                value={selectedSellerId}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedSellerId(val);
                  loadData(startDate, endDate, val);
                }}
                className="select-standard py-1.5"
              >
                <option value="all">Todos los Vendedores</option>
                {sellersList.map(s => (
                  <option key={s.id} value={s.id}>{s.full_name}</option>
                ))}
              </select>
            </div>

            {/* Custom Date Range Picker */}
            <div className="relative min-w-[220px]">
              <button
                type="button"
                onClick={() => setIsPickerOpen(!isPickerOpen)}
                className="w-full px-3 py-1.5 rounded-xl border border-slate-200 font-semibold text-xs bg-slate-50 text-slate-700 hover:bg-slate-100/70 transition-all flex items-center justify-between gap-2 cursor-pointer"
              >
                <div className="flex items-center gap-1.5 truncate">
                  <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="truncate">{getRangeLabel()}</span>
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </button>

              {isPickerOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setIsPickerOpen(false)} />

                  <div className="absolute right-0 top-full mt-2 z-50 bg-white border border-slate-200/80 rounded-2xl shadow-xl flex flex-col md:flex-row overflow-hidden w-full max-w-[95vw] md:max-w-none md:w-[650px] animate-in fade-in slide-in-from-top-2 duration-150">
                    {/* Left presets bar */}
                    <div className="w-full md:w-[160px] border-b md:border-b-0 md:border-r border-slate-100 p-3 flex flex-row md:flex-col overflow-x-auto md:overflow-x-visible gap-1 shrink-0 bg-slate-50/60">
                      {PRESETS.map((p) => {
                        const active = tempPresetRange === p.id;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => handleTempPresetChange(p.id)}
                            className={`flex items-center gap-2 px-3 py-1.5 rounded-lg font-medium text-xs whitespace-nowrap text-left transition-all w-full ${
                              active
                                ? "bg-brand-50 text-brand-700 font-semibold"
                                : "text-slate-600 hover:bg-slate-100 hover:text-slate-800"
                            }`}
                          >
                            <span className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center shrink-0 ${
                              active ? "border-brand-600 text-brand-600" : "border-slate-300"
                            }`}>
                              {active && <span className="w-1.5 h-1.5 rounded-full bg-brand-600" />}
                            </span>
                            {p.label}
                          </button>
                        );
                      })}
                    </div>

                    {/* Right calendars and inputs */}
                    <div className="flex-1 p-4 md:p-5 flex flex-col justify-between min-w-0 bg-white">
                      <div className="flex items-center justify-between mb-3 border-b border-slate-50 pb-2">
                        <button
                          type="button"
                          onClick={prevMonth}
                          className="p-1 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                        <span className="text-xs font-bold text-slate-600">
                          Seleccionar Rango
                        </span>
                        <button
                          type="button"
                          onClick={nextMonth}
                          className="p-1 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>

                      {/* Month grids */}
                      <div className="flex flex-col sm:flex-row gap-6">
                        <div className="flex-1">
                          <div className="text-center font-bold text-xs text-slate-700 mb-2">
                            {formatMonthHeader(viewDate)}
                          </div>
                          <div className="grid grid-cols-7 gap-y-1 gap-x-1 text-center">
                            {DAY_NAMES.map(d => (
                              <span key={d} className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider mb-1">{d}</span>
                            ))}
                            {month1Days.map((dayObj, idx) => {
                              if (!dayObj) return <div key={`empty-1-${idx}`} className="w-8 h-8" />;
                              const { classes } = getDayClasses(dayObj.dateStr);
                              return (
                                <button
                                  key={dayObj.dateStr}
                                  type="button"
                                  onClick={() => handleDayClick(dayObj.dateStr)}
                                  onMouseEnter={() => setHoveredDate(dayObj.dateStr)}
                                  onMouseLeave={() => setHoveredDate(null)}
                                  className={classes}
                                >
                                  {dayObj.day}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="flex-1 hidden md:block">
                          <div className="text-center font-bold text-xs text-slate-700 mb-2">
                            {formatMonthHeader(nextMonthDate)}
                          </div>
                          <div className="grid grid-cols-7 gap-y-1 gap-x-1 text-center">
                            {DAY_NAMES.map(d => (
                              <span key={d} className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider mb-1">{d}</span>
                            ))}
                            {month2Days.map((dayObj, idx) => {
                              if (!dayObj) return <div key={`empty-2-${idx}`} className="w-8 h-8" />;
                              const { classes } = getDayClasses(dayObj.dateStr);
                              return (
                                <button
                                  key={dayObj.dateStr}
                                  type="button"
                                  onClick={() => handleDayClick(dayObj.dateStr)}
                                  onMouseEnter={() => setHoveredDate(dayObj.dateStr)}
                                  onMouseLeave={() => setHoveredDate(null)}
                                  className={classes}
                                >
                                  {dayObj.day}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      {/* Bottom display & actions */}
                      <div className="flex flex-wrap items-center justify-between border-t border-slate-100 pt-4 mt-4 gap-3">
                        <div className="flex items-center gap-2">
                          <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-xl px-2 py-1 relative">
                            <div className="relative w-20">
                              <input
                                type="date"
                                className="opacity-0 absolute inset-0 w-full h-full cursor-pointer z-10"
                                value={tempStartDate || ""}
                                onChange={(e) => {
                                  setTempStartDate(e.target.value);
                                  setTempPresetRange("personalizado");
                                }}
                              />
                              <div className="text-center font-semibold text-xs text-slate-700 py-0.5 select-none">
                                {tempStartDate ? formatInputDisplay(tempStartDate) : "Desde"}
                              </div>
                            </div>

                            <span className="text-slate-400 font-bold text-xs">-</span>

                            <div className="relative w-20">
                              <input
                                type="date"
                                className="opacity-0 absolute inset-0 w-full h-full cursor-pointer z-10"
                                value={tempEndDate || ""}
                                onChange={(e) => {
                                  setTempEndDate(e.target.value);
                                  setTempPresetRange("personalizado");
                                }}
                              />
                              <div className="text-center font-semibold text-xs text-slate-700 py-0.5 select-none">
                                {tempEndDate ? formatInputDisplay(tempEndDate) : "Hasta"}
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => setIsPickerOpen(false)}
                            className="px-3 py-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            disabled={!tempStartDate || !tempEndDate}
                            onClick={() => {
                              setStartDate(tempStartDate);
                              setEndDate(tempEndDate);
                              setPresetRange(tempPresetRange);
                              loadData(tempStartDate, tempEndDate, selectedSellerId);
                              setIsPickerOpen(false);
                            }}
                            className="px-4 py-1.5 text-xs font-semibold text-white bg-brand-600 hover:bg-brand-700 rounded-xl shadow-xs transition-all cursor-pointer disabled:opacity-50"
                          >
                            Aplicar
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Quick Action Shortcuts Toolbar */}
      <div className="bg-slate-900 p-4 rounded-2xl text-slate-200 shadow-xs border border-slate-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-slate-800 border border-slate-700/80 flex items-center justify-center text-brand-400 shrink-0">
            <Target className="w-4.5 h-4.5" />
          </div>
          <div>
            <h3 className="text-xs font-semibold text-white">Accesos Rápidos</h3>
            <p className="text-[11px] text-slate-400 font-normal">Acceso directo a las herramientas operativas principales</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          <Link href="/vendedores/presupuestos">
            <button type="button" className="px-3 py-1.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-medium text-xs transition-all flex items-center gap-1.5 shadow-xs cursor-pointer">
              <PlusCircle className="w-3.5 h-3.5" />
              Cotizador
            </button>
          </Link>

          <Link href="/vendedores/pedidos">
            <button type="button" className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium text-xs border border-slate-700 transition-all flex items-center gap-1.5 cursor-pointer">
              <ShoppingCart className="w-3.5 h-3.5 text-brand-400" />
              Pedidos
            </button>
          </Link>

          <Link href="/vendedores/ruteo">
            <button type="button" className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium text-xs border border-slate-700 transition-all flex items-center gap-1.5 cursor-pointer">
              <Truck className="w-3.5 h-3.5 text-emerald-400" />
              Ruteo
            </button>
          </Link>

          <Link href="/admin/rentabilidad">
            <button type="button" className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium text-xs border border-slate-700 transition-all flex items-center gap-1.5 cursor-pointer">
              <TrendingUp className="w-3.5 h-3.5 text-amber-400" />
              Rentabilidad
            </button>
          </Link>

          <Link href="/admin/finanzas">
            <button type="button" className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium text-xs border border-slate-700 transition-all flex items-center gap-1.5 cursor-pointer">
              <Wallet className="w-3.5 h-3.5 text-purple-400" />
              Finanzas
            </button>
          </Link>
        </div>
      </div>

      {/* Real-time Unimported Seller Orders Notification Banner */}
      <section aria-label="Ventas por canal" className="rounded-2xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-slate-800">Distinción por canal</h2>
        <p className="mt-1 text-xs text-slate-500">Período seleccionado y vendedor seleccionado. Ventas sin cancelados ni anulados; cantidad de pedidos incluye todos los estados.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          {(['minorista', 'mayorista', 'unclassified'] as const).map(channel => <div key={channel} className="rounded-xl bg-slate-50 p-3">
            <p className="text-xs font-semibold text-slate-500">{dashboardChannelLabels[channel]}</p>
            <p className="mt-1 text-lg font-bold text-slate-900">{isRefreshing ? '…' : formatPrice(channelSummary[channel].sales)}</p>
            <p className="text-xs text-slate-500">{isRefreshing ? '…' : channelSummary[channel].orders} pedidos</p>
          </div>)}
        </div>
        <p className="mt-2 text-xs text-slate-500">Minorista agrupa minorista, web orgánica, mostrador minorista y vendedor externo. Los registros sin canal reconocido se muestran aparte.</p>
      </section>

      {unimportedSellerData && unimportedSellerData.totalCount > 0 && (
        <div className="bg-gradient-to-r from-amber-500/10 via-orange-500/10 to-amber-500/5 border border-amber-300/60 rounded-2xl p-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-sm">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-sm">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h4 className="text-sm font-bold text-slate-900">
                  {unimportedSellerData.totalCount} {unimportedSellerData.totalCount === 1 ? 'pedido detectado' : 'pedidos detectados'} en planillas de vendedores aún no importados · Todos los canales y vendedores
                </h4>
                <span className="bg-amber-100 text-amber-800 text-[10px] font-black px-2 py-0.5 rounded-full border border-amber-300">
                  {formatPrice(unimportedSellerData.totalAmount)}
                </span>
              </div>
              <p className="text-xs text-slate-600 mt-0.5">
                {unimportedSellerData.todayOrdersCount > 0
                  ? `Hoy ingresaron ${unimportedSellerData.todayOrdersCount} pedidos (${formatPrice(unimportedSellerData.todayAmount)}, ${unimportedSellerData.todayUnits} unidades). Se muestran aparte y no se suman a las ventas consolidadas de este dashboard.`
                  : 'Estos pedidos ya se tienen en cuenta en los cálculos de reservas y estadísticas sin necesidad de importar a cada momento.'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 self-end md:self-center shrink-0">
            <Link href="/admin/importar-pedidos">
              <button
                type="button"
                className="px-3.5 py-1.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white font-bold text-xs shadow-sm transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
                Importar al Sistema
              </button>
            </Link>
          </div>
        </div>
      )}

      {/* Expanded Metrics Grid (6 Executive KPI Cards with PoP comparison) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        {/* KPI 1: Facturación Hoy */}
        <div className="card-enterprise p-4 flex flex-col justify-between space-y-2.5 border-emerald-200/90 bg-gradient-to-br from-white via-emerald-50/10 to-emerald-50/25 shadow-xs">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-[11px] font-bold text-emerald-800 uppercase tracking-wider flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                Facturación Hoy
              </p>
              <span className="text-[10px] text-slate-400 font-medium">Día en curso</span>
            </div>
            <div className="w-7 h-7 rounded-lg bg-emerald-100/70 border border-emerald-200 flex items-center justify-center text-emerald-700 shrink-0">
              <DollarSign className="w-3.5 h-3.5" />
            </div>
          </div>
          <div>
            <h3 className="text-xl font-bold text-slate-900 leading-none tabular-nums">
              {formatPrice(todayStats.sales)}
            </h3>
            <div className="mt-1.5 flex items-center gap-1 text-[11px] font-semibold text-slate-600">
              <span className="bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded-md text-[10px] font-bold">
                {todayStats.ordersCount} {todayStats.ordersCount === 1 ? "pedido" : "pedidos"}
              </span>
              <span className="text-slate-400 text-[10px] font-normal">hoy</span>
            </div>
          </div>

          <div className="border-t border-slate-100 pt-2 space-y-1 text-[10px] font-medium text-slate-500">
            <div className="flex justify-between">
              <span>Entregado:</span>
              <span className="text-emerald-700 font-semibold tabular-nums">{formatPrice(todayStats.deliveredBilling)}</span>
            </div>
            <div className="flex justify-between">
              <span>Pendiente:</span>
              <span className="text-blue-700 font-semibold tabular-nums">{formatPrice(todayStats.pendingBilling)}</span>
            </div>
          </div>
          <CustomerSalesMixAmounts mix={salesMix?.today} failed={salesMixFailed} />
        </div>

        {/* KPI 2: Facturación del Mes */}
        <div className="card-enterprise p-4 flex flex-col justify-between space-y-2.5">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                {presetRange === "mes" ? "Facturación Mes" : "Facturación Rango"}
              </p>
              <span className="text-[10px] text-slate-400 font-medium">
                {presetRange === "mes" ? "Acumulado mensual" : "Período activo"}
              </span>
            </div>
            <div className="w-7 h-7 rounded-lg bg-brand-50 border border-brand-100 flex items-center justify-center text-brand-600 shrink-0">
              <TrendingUp className="w-3.5 h-3.5" />
            </div>
          </div>
          <div>
            <h3 className="text-xl font-bold text-slate-900 leading-none tabular-nums">
              {formatPrice(presetRange === "mes" ? monthStats.sales : stats.monthlySales)}
            </h3>

            {prevStats.salesVarPct !== null && (
              <div className="mt-1.5 flex items-center gap-1 text-[11px] font-semibold">
                {prevStats.salesVarPct >= 0 ? (
                  <span className="text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded-md flex items-center gap-0.5">
                    <ArrowUp className="w-3 h-3" /> +{prevStats.salesVarPct.toFixed(1)}%
                  </span>
                ) : (
                  <span className="text-rose-700 bg-rose-50 px-1.5 py-0.5 rounded-md flex items-center gap-0.5">
                    <ArrowDown className="w-3 h-3" /> {prevStats.salesVarPct.toFixed(1)}%
                  </span>
                )}
                <span className="text-slate-400 text-[10px] font-normal">vs anterior</span>
              </div>
            )}
          </div>

          <div className="border-t border-slate-100 pt-2 space-y-1 text-[10px] font-medium text-slate-500">
            <div className="flex justify-between">
              <span>Entregado:</span>
              <span className="text-emerald-700 font-semibold tabular-nums">
                {formatPrice(presetRange === "mes" ? monthStats.deliveredBilling : stats.deliveredBilling)}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Pendiente:</span>
              <span className="text-blue-700 font-semibold tabular-nums">
                {formatPrice(presetRange === "mes" ? monthStats.pendingBilling : stats.pendingBilling)}
              </span>
            </div>
          </div>
          <CustomerSalesMixAmounts mix={presetRange === "mes" ? salesMix?.month : salesMix?.range} failed={salesMixFailed} />
        </div>

        {/* KPI 3: Pedidos Totales */}
        <div className="card-enterprise p-4 flex flex-col justify-between space-y-2.5">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Pedidos Totales</p>
              <span className="text-[10px] text-slate-400 font-medium">{presetRange === "mes" ? "Este mes" : "Período"}</span>
            </div>
            <div className="w-7 h-7 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600 shrink-0">
              <Package className="w-3.5 h-3.5" />
            </div>
          </div>
          <div>
            <h3 className="text-xl font-bold text-slate-900 leading-none tabular-nums">{stats.totalOrdersCount}</h3>

            {prevStats.ordersVarPct !== null && (
              <div className="mt-1.5 flex items-center gap-1 text-[11px] font-semibold">
                {prevStats.ordersVarPct >= 0 ? (
                  <span className="text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded-md flex items-center gap-0.5">
                    <ArrowUp className="w-3 h-3" /> +{prevStats.ordersVarPct.toFixed(1)}%
                  </span>
                ) : (
                  <span className="text-rose-700 bg-rose-50 px-1.5 py-0.5 rounded-md flex items-center gap-0.5">
                    <ArrowDown className="w-3 h-3" /> {prevStats.ordersVarPct.toFixed(1)}%
                  </span>
                )}
                <span className="text-slate-400 text-[10px] font-normal">vs anterior</span>
              </div>
            )}
          </div>

          <div className="border-t border-slate-100 pt-2 space-y-1 text-[10px] font-medium text-slate-500">
            <div className="flex justify-between">
              <span>Entregados:</span>
              <span className="text-emerald-700 font-semibold tabular-nums">{stats.deliveredCount}</span>
            </div>
            <div className="flex justify-between">
              <span>Pendientes:</span>
              <span className="text-blue-700 font-semibold tabular-nums">{stats.pendingCount}</span>
            </div>
          </div>
        </div>

        {/* KPI 5: Ticket Promedio por Pedido (AOV) */}
        <div className="card-enterprise p-4 flex flex-col justify-between space-y-2.5">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Ticket Promedio</p>
              <span className="text-[10px] text-slate-400 font-medium">Por pedido activo</span>
            </div>
            <div className="w-7 h-7 rounded-lg bg-amber-50 border border-amber-100 flex items-center justify-center text-amber-600 shrink-0">
              <DollarSign className="w-3.5 h-3.5" />
            </div>
          </div>
          <div>
            <h3 className="text-xl font-bold text-slate-900 leading-none tabular-nums">{formatPrice(stats.averageOrderValue)}</h3>

            {prevStats.aovVarPct !== null && (
              <div className="mt-1.5 flex items-center gap-1 text-[11px] font-semibold">
                {prevStats.aovVarPct >= 0 ? (
                  <span className="text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded-md flex items-center gap-0.5">
                    <ArrowUp className="w-3 h-3" /> +{prevStats.aovVarPct.toFixed(1)}%
                  </span>
                ) : (
                  <span className="text-rose-700 bg-rose-50 px-1.5 py-0.5 rounded-md flex items-center gap-0.5">
                    <ArrowDown className="w-3 h-3" /> {prevStats.aovVarPct.toFixed(1)}%
                  </span>
                )}
                <span className="text-slate-400 text-[10px] font-normal">vs anterior</span>
              </div>
            )}
          </div>

          <div className="border-t border-slate-100 pt-2 text-[10px] text-slate-400 font-medium">
            Valor medio período
          </div>
        </div>

        {/* KPI 6: Cumplimiento Logístico */}
        <div className="card-enterprise p-4 flex flex-col justify-between space-y-2.5">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Cumplimiento %</p>
              <span className="text-[10px] text-slate-400 font-medium">Efectividad entrega</span>
            </div>
            <div className="w-7 h-7 rounded-lg bg-teal-50 border border-teal-100 flex items-center justify-center text-teal-600 shrink-0">
              <CheckCircle2 className="w-3.5 h-3.5" />
            </div>
          </div>
          <div>
            <h3 className="text-xl font-bold text-slate-900 leading-none tabular-nums">{stats.fulfillmentRate.toFixed(1)}%</h3>

            <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden mt-2">
              <div
                className="bg-teal-500 h-full rounded-full transition-all duration-500"
                style={{ width: `${Math.min(100, stats.fulfillmentRate)}%` }}
              />
            </div>
          </div>

          <div className="border-t border-slate-100 pt-2 flex justify-between items-center text-[10px] font-medium text-slate-500">
            <span>Entregados:</span>
            <span className="text-teal-700 font-semibold tabular-nums">{stats.deliveredCount} / {stats.totalOrdersCount}</span>
          </div>
        </div>
      </div>

      {false && <>
      <div className="card-enterprise overflow-hidden border-slate-200/90 shadow-xs">
        {/* Header Bar */}
        <div className="p-5 border-b border-slate-100 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 bg-gradient-to-r from-slate-50/80 via-white to-amber-50/10">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-500 text-white flex items-center justify-center shadow-xs shrink-0">
              <Truck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900 tracking-tight flex items-center gap-1.5">
                  Pedidos en Reparto Hoy
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                    {todayDeliveryStats.totalCount} en distribución
                  </span>
                </h2>
              </div>
              <p className="text-xs text-slate-500 font-normal mt-0.5">
                Control de pedidos programados para entregar hoy ({formatInputDisplay(getTodayDate())}) y unidades en calle
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-stretch md:self-auto justify-between md:justify-end">
            <span className="text-xs font-bold text-slate-700 bg-slate-100 border border-slate-200 px-3 py-1 rounded-xl">
              Monto en calle: <strong className="text-emerald-700 font-mono">{formatPrice(todayDeliveryStats.totalAmount)}</strong>
            </span>

            <Link href="/vendedores/ruteo">
              <button
                type="button"
                className="px-3 py-1 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs"
              >
                <span>Consola de Ruteo</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </Link>

            <button
              type="button"
              onClick={() => setIsTodayDeliveriesOpen(!isTodayDeliveriesOpen)}
              className="p-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer transition-colors"
              title={isTodayDeliveriesOpen ? "Ocultar detalle" : "Mostrar detalle"}
            >
              {isTodayDeliveriesOpen ? (
                <ChevronUp className="w-4 h-4 text-slate-500" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-500" />
              )}
            </button>
          </div>
        </div>

        {/* Collapsible Content */}
        {isTodayDeliveriesOpen && (
          <div className="p-5 space-y-4">
            {/* Filter Pills & Live Search */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              {/* Filter Tabs */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
                <button
                  type="button"
                  onClick={() => setTodayDeliveryFilter('all')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                    todayDeliveryFilter === 'all'
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  Todos ({todayDeliveryStats.totalCount})
                </button>
                <button
                  type="button"
                  onClick={() => setTodayDeliveryFilter('in_transit')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                    todayDeliveryFilter === 'in_transit'
                      ? 'bg-amber-600 text-white shadow-xs'
                      : 'bg-amber-50 text-amber-700 hover:bg-amber-100 border border-amber-200'
                  }`}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
                  En Camino ({todayDeliveryStats.inTransitCount})
                </button>
                <button
                  type="button"
                  onClick={() => setTodayDeliveryFilter('delivered')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                    todayDeliveryFilter === 'delivered'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200'
                  }`}
                >
                  Entregados ({todayDeliveryStats.deliveredCount})
                </button>
                <button
                  type="button"
                  onClick={() => setTodayDeliveryFilter('pending')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                    todayDeliveryFilter === 'pending'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200'
                  }`}
                >
                  Pendientes ({todayDeliveryStats.pendingCount})
                </button>
              </div>

              {/* Search Box */}
              <div className="relative w-full sm:w-72">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Buscar cliente, pedido o chofer..."
                  value={todayDeliverySearch}
                  onChange={(e) => setTodayDeliverySearch(e.target.value)}
                  className="input-standard pl-8.5 py-1.5 text-xs w-full"
                />
              </div>
            </div>

            {/* Deliveries Table / Cards */}
            {filteredTodayDeliveries.length > 0 ? (
              <div className="overflow-x-auto rounded-xl border border-slate-100">
                <table className="w-full text-left">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      <th className="py-2.5 px-3">Pedido</th>
                      <th className="py-2.5 px-3">Cliente</th>
                      <th className="py-2.5 px-3">Destino / Dirección</th>
                      <th className="py-2.5 px-3">Transporte / Chofer</th>
                      <th className="py-2.5 px-3 text-right">Monto</th>
                      <th className="py-2.5 px-3 text-center">Estado</th>
                      <th className="py-2.5 px-3 text-center">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                    {filteredTodayDeliveries.map((item) => {
                      const isDelivered = item.delivery_status === 'entregado' || item.order_status === 'Entregado';
                      const isInTransit = (item.delivery_status === 'en_recorrido' || item.order_status === 'Entregando') && !isDelivered;

                      return (
                        <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-3 px-3 font-mono font-bold text-brand-600 whitespace-nowrap">
                            <Link
                              href={`/vendedores/pedidos?search=${encodeURIComponent(item.legacy_code)}`}
                              className="hover:underline flex items-center gap-1"
                              title="Ver en Pedidos"
                            >
                              <span>{item.legacy_code}</span>
                              <ExternalLink className="w-3 h-3 text-slate-400" />
                            </Link>
                          </td>
                          <td className="py-3 px-3 font-semibold text-slate-900">
                            <span className="truncate block max-w-[180px]" title={item.customer_name}>
                              {item.customer_name}
                            </span>
                          </td>
                          <td className="py-3 px-3">
                            <div className="max-w-[240px]">
                              <span className="font-semibold text-slate-800 text-xs block truncate">
                                {item.locality}
                              </span>
                              {item.address && (
                                <div className="flex items-center gap-1 text-[11px] text-slate-500 truncate mt-0.5">
                                  {item.google_maps_link ? (
                                    <a
                                      href={item.google_maps_link}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-brand-600 hover:text-brand-700 flex items-center gap-0.5 hover:underline truncate"
                                      title="Abrir en Google Maps"
                                    >
                                      <MapPin className="w-3 h-3 text-brand-500 shrink-0" />
                                      <span className="truncate">{item.address}</span>
                                    </a>
                                  ) : (
                                    <>
                                      <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                                      <span className="truncate">{item.address}</span>
                                    </>
                                  )}
                                </div>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            {item.carrier_name ? (
                              <div className="flex items-center gap-1.5">
                                <span className="font-semibold text-slate-800 text-xs">{item.carrier_name}</span>
                                {item.run_number && (
                                  <span className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-mono font-medium">
                                    V#{item.run_number}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-400 text-xs italic">A asignar</span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right font-bold text-slate-900 tabular-nums whitespace-nowrap font-mono">
                            {formatPrice(item.total_amount)}
                          </td>
                          <td className="py-3 px-3 text-center whitespace-nowrap">
                            {isDelivered ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                Entregado
                              </span>
                            ) : isInTransit ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                <Truck className="w-3 h-3 text-amber-600" />
                                En Recorrido
                              </span>
                            ) : item.delivery_status === 'ruteado' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                                <Clock className="w-3 h-3 text-blue-600" />
                                Ruteado
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                                <Clock className="w-3 h-3 text-slate-400" />
                                Pendiente
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-center whitespace-nowrap">
                            <div className="flex items-center justify-center gap-1">
                              <Link href={`/vendedores/pedidos?search=${encodeURIComponent(item.legacy_code)}`}>
                                <button
                                  type="button"
                                  className="px-2 py-1 text-[11px] font-semibold text-slate-600 hover:text-brand-700 hover:bg-brand-50 rounded-lg transition-colors cursor-pointer"
                                  title="Ver detalle del pedido"
                                >
                                  Ver
                                </button>
                              </Link>
                              {item.google_maps_link && (
                                <a
                                  href={item.google_maps_link}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="p-1 text-slate-400 hover:text-brand-600 hover:bg-slate-100 rounded-lg transition-colors"
                                  title="Ver en Google Maps"
                                >
                                  <MapPin className="w-3.5 h-3.5" />
                                </a>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="py-8 px-4 text-center bg-slate-50/50 rounded-xl border border-dashed border-slate-200">
                <Truck className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                <p className="text-xs font-semibold text-slate-600">
                  {todayDeliverySearch.trim() || todayDeliveryFilter !== 'all'
                    ? 'No hay pedidos en entrega que coincidan con la búsqueda o filtro seleccionado.'
                    : 'No se registran entregas programadas o en tránsito para el día de hoy.'}
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Puedes coordinar nuevos despachos y asignar choferes desde la consola de Ruteo.
                </p>
                <div className="mt-3">
                  <Link href="/vendedores/ruteo">
                    <button
                      type="button"
                      className="px-3 py-1.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold transition-all shadow-2xs cursor-pointer inline-flex items-center gap-1"
                    >
                      <Truck className="w-3.5 h-3.5" />
                      Gestionar Ruteo
                    </button>
                  </Link>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
      </>}

      {/* Interactive Sales Trend Chart (Evolución Diaria) */}
      <SalesTrendChart data={dailyTrendData} />
      <CustomerSalesMix byDay={salesMix?.byDay} failed={salesMixFailed} />

      {/* Weekly Evolution & WoW Performance Comparison */}
      <WeeklyComparisonChart orders={allPeriodOrders} />

      {false && <>
      <div className="card-enterprise p-6 space-y-5">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-amber-50 border border-amber-100 flex items-center justify-center text-amber-600 shadow-2xs">
              <Award className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 tracking-tight">
                Rankings y Líderes del Período
              </h2>
              <p className="text-xs text-slate-500 font-normal">
                Consolidado de desempeño comercial por vendedores, clientes destacados y destinos de entrega
              </p>
            </div>
          </div>

          {/* Mobile Tab Switcher */}
          <div className="flex sm:hidden items-center gap-1 bg-slate-100 p-1 rounded-2xl border border-slate-200 text-xs font-bold w-full">
            <button
              type="button"
              onClick={() => setLeaderboardTab("sellers")}
              className={`flex-1 py-1.5 rounded-xl transition-all cursor-pointer text-center ${
                leaderboardTab === "sellers" ? "bg-white text-slate-900 shadow-xs" : "text-slate-500"
              }`}
            >
              Vendedores
            </button>
            <button
              type="button"
              onClick={() => setLeaderboardTab("customers")}
              className={`flex-1 py-1.5 rounded-xl transition-all cursor-pointer text-center ${
                leaderboardTab === "customers" ? "bg-white text-slate-900 shadow-xs" : "text-slate-500"
              }`}
            >
              Clientes
            </button>
            <button
              type="button"
              onClick={() => setLeaderboardTab("localities")}
              className={`flex-1 py-1.5 rounded-xl transition-all cursor-pointer text-center ${
                leaderboardTab === "localities" ? "bg-white text-slate-900 shadow-xs" : "text-slate-500"
              }`}
            >
              Localidades
            </button>
          </div>
        </div>

        {/* 3-Column Grid for Desktop / Tabbed for Mobile */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* Column 1: Top Vendedores */}
          <div className={`space-y-3 p-4 bg-slate-50/70 rounded-2xl border border-slate-100 ${leaderboardTab !== "sellers" ? "hidden md:block" : ""}`}>
            <div className="flex items-center gap-2 border-b border-slate-200/60 pb-2.5">
              <Award className="w-4 h-4 text-amber-500" />
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                Vendedores Líderes
              </h3>
            </div>
            <div className="space-y-2.5">
              {topSellers.map((seller, idx) => (
                <div key={seller.id} className="flex items-center justify-between bg-white p-3 rounded-xl border border-slate-200/80 shadow-2xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className={`w-5 h-5 rounded-md font-bold text-[10px] shrink-0 flex items-center justify-center ${
                      idx === 0 ? "bg-amber-100 text-amber-800 font-black" :
                      idx === 1 ? "bg-slate-200 text-slate-800" :
                      idx === 2 ? "bg-orange-100 text-orange-800" :
                      "bg-slate-100 text-slate-600"
                    }`}>
                      {idx + 1}
                    </div>
                    <div className="min-w-0">
                      <h4 className="font-bold text-xs text-slate-900 truncate max-w-[120px]" title={seller.name}>
                        {seller.name}
                      </h4>
                      <p className="text-[10px] text-slate-400 font-medium">
                        Vendedor #{idx + 1}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-bold text-slate-900 shrink-0 tabular-nums font-mono">
                    {formatPrice(seller.sales)}
                  </span>
                </div>
              ))}
              {topSellers.length === 0 && (
                <p className="text-xs font-medium text-slate-400 text-center py-6">
                  No hay ventas en este período.
                </p>
              )}
            </div>
          </div>

          {/* Column 2: Top Clientes */}
          <div className={`space-y-3 p-4 bg-slate-50/70 rounded-2xl border border-slate-100 ${leaderboardTab !== "customers" ? "hidden md:block" : ""}`}>
            <div className="flex items-center gap-2 border-b border-slate-200/60 pb-2.5">
              <Users className="w-4 h-4 text-brand-600" />
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                Clientes Principales
              </h3>
            </div>
            <div className="space-y-2.5">
              {topCustomers.map((cust, idx) => (
                <div key={cust.name} className="flex items-center justify-between bg-white p-3 rounded-xl border border-slate-200/80 shadow-2xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className={`w-5 h-5 rounded-md font-bold text-[10px] shrink-0 flex items-center justify-center ${
                      idx === 0 ? "bg-amber-100 text-amber-800 font-black" :
                      idx === 1 ? "bg-slate-200 text-slate-800" :
                      idx === 2 ? "bg-orange-100 text-orange-800" :
                      "bg-slate-100 text-slate-600"
                    }`}>
                      {idx + 1}
                    </div>
                    <div className="min-w-0">
                      <h4 className="font-bold text-xs text-slate-900 truncate max-w-[120px]" title={cust.name}>
                        {cust.name}
                      </h4>
                      <p className="text-[10px] text-slate-400 font-medium">
                        {cust.ordersCount} {cust.ordersCount === 1 ? "pedido" : "pedidos"}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-bold text-slate-900 shrink-0 tabular-nums font-mono">
                    {formatPrice(cust.totalSales)}
                  </span>
                </div>
              ))}
              {topCustomers.length === 0 && (
                <p className="text-xs font-medium text-slate-400 text-center py-6">
                  No hay compras en este período.
                </p>
              )}
            </div>
          </div>

          {/* Column 3: Top Localidades */}
          <div className={`space-y-3 p-4 bg-slate-50/70 rounded-2xl border border-slate-100 ${leaderboardTab !== "localities" ? "hidden md:block" : ""}`}>
            <div className="flex items-center gap-2 border-b border-slate-200/60 pb-2.5">
              <MapPin className="w-4 h-4 text-emerald-600" />
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                Localidades Destacadas
              </h3>
            </div>
            <div className="space-y-2.5">
              {topLocalities.map((loc, idx) => (
                <div key={loc.locality} className="flex items-center justify-between bg-white p-3 rounded-xl border border-slate-200/80 shadow-2xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className={`w-5 h-5 rounded-md font-bold text-[10px] shrink-0 flex items-center justify-center ${
                      idx === 0 ? "bg-emerald-100 text-emerald-800 font-black" :
                      idx === 1 ? "bg-teal-100 text-teal-800" :
                      "bg-slate-100 text-slate-600"
                    }`}>
                      {idx + 1}
                    </div>
                    <div className="min-w-0">
                      <h4 className="font-bold text-xs text-slate-900 truncate max-w-[120px]" title={loc.locality}>
                        {loc.locality}
                      </h4>
                      <p className="text-[10px] text-slate-400 font-medium">
                        {loc.ordersCount} despachos
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-bold text-slate-900 shrink-0 tabular-nums font-mono">
                    {formatPrice(loc.totalSales)}
                  </span>
                </div>
              ))}
              {topLocalities.length === 0 && (
                <p className="text-xs font-medium text-slate-400 text-center py-6">
                  No hay despachos en este período.
                </p>
              )}
            </div>
          </div>
        </div>

        <div className="bg-slate-50 border border-slate-100 p-3 rounded-xl flex items-center gap-2">
          <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <p className="text-[10px] text-slate-500 font-medium">
            Cómputo consolidado en tiempo real deduplicando órdenes y excluyendo cancelaciones.
          </p>
        </div>
      </div>
      </>}

      {/* Category Sales & Donut Chart */}
      {productReportStatus === 'loading' && <p role="status" className="card-enterprise p-5 text-sm text-slate-600">
        Cargando ventas por producto y categoría…
      </p>}
      {productReportStatus === 'error' && <div role="alert" className="card-enterprise p-5 text-sm text-slate-700">
        <p>No pudimos cargar las ventas por producto y categoría.</p>
        <button type="button" onClick={() => void loadProductReport()} className="mt-2 font-semibold text-brand-700 underline">Reintentar desglose</button>
      </div>}
      {productReportStatus === 'ready' && <>
      <CategorySalesChart
        categories={categorySales}
        totalBillingAll={stats.deliveredBilling + stats.pendingBilling}
        totalQtyAll={totalCategoryQty}
      />

      {/* Products Sold Breakdown Table with PAGINATION */}
      <div className="card-enterprise p-6 space-y-4">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div>
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <ShoppingCart className="w-4 h-4 text-brand-600" />
              Productos más Vendidos en el Periodo
            </h2>
            <p className="text-xs text-slate-500 font-normal">
              Desglose detallado por producto e integración de familias
            </p>
          </div>

          <div className="flex items-center gap-3 w-full md:w-auto">
            <div className="relative flex-1 md:w-60">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Buscar producto o SKU..."
                value={productSearchTerm}
                onChange={(e) => setProductSearchTerm(e.target.value)}
                className="input-standard pl-8.5 py-1.5"
              />
            </div>

            <span className="text-xs bg-slate-100 text-slate-700 px-3 py-1.5 rounded-xl font-semibold shrink-0">
              {sortedProductsSold.length} Artículos
            </span>
          </div>
        </div>

        {/* Category Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 pt-1 scrollbar-none">
          <button
            type="button"
            onClick={() => setSelectedCatFilter("all")}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
              selectedCatFilter === "all"
                ? "bg-brand-600 text-white shadow-xs"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            Todas las Categorías
          </button>
          {categorySales.map((cat) => (
            <button
              key={cat.category}
              type="button"
              onClick={() => setSelectedCatFilter(cat.category)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                selectedCatFilter === cat.category
                  ? "bg-brand-600 text-white shadow-xs"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {cat.category}
            </button>
          ))}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-slate-100 text-[11px] font-semibold uppercase text-slate-400">
                <th className="py-2.5">Producto</th>
                <th className="py-2.5">SKU</th>
                <th className="py-2.5">Categoría</th>
                <th
                  className={`py-2.5 text-center cursor-pointer select-none transition-colors hover:text-slate-800 ${
                    productSortKey === 'qty' ? 'text-brand-600 font-bold' : ''
                  }`}
                  onClick={() => setProductSortKey('qty')}
                >
                  <div className="flex items-center justify-center gap-1">
                    Unidades Vendidas
                    {productSortKey === 'qty' ? (
                      <ChevronDown className="w-3.5 h-3.5 text-brand-600 shrink-0" />
                    ) : (
                      <ArrowUpDown className="w-3 h-3 text-slate-300 shrink-0" />
                    )}
                  </div>
                </th>
                <th
                  className={`py-2.5 text-right cursor-pointer select-none transition-colors hover:text-slate-800 ${
                    productSortKey === 'billing' ? 'text-brand-600 font-bold' : ''
                  }`}
                  onClick={() => setProductSortKey('billing')}
                >
                  <div className="flex items-center justify-end gap-1">
                    Monto Facturado
                    {productSortKey === 'billing' ? (
                      <ChevronDown className="w-3.5 h-3.5 text-brand-600 shrink-0" />
                    ) : (
                      <ArrowUpDown className="w-3 h-3 text-slate-300 shrink-0" />
                    )}
                  </div>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
              {paginatedProducts.map((prod, idx) => (
                <tr key={idx} className="hover:bg-slate-50/60 transition-colors">
                  <td className="py-3 font-semibold text-slate-900">{prod.name}</td>
                  <td className="py-3 font-mono text-xs text-slate-500">{prod.sku}</td>
                  <td className="py-3">
                    <span className="inline-block px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                      {prod.category}
                    </span>
                  </td>
                  <td className="py-3 text-center">
                    <span className={`inline-block px-2.5 py-0.5 border font-bold rounded-lg transition-colors tabular-nums ${
                      productSortKey === 'qty'
                        ? 'bg-brand-50 border-brand-200 text-brand-700'
                        : 'bg-slate-50 border-slate-200 text-slate-800'
                    }`}>
                      {prod.qty}
                    </span>
                  </td>
                  <td className={`py-3 text-right font-bold transition-colors tabular-nums ${
                    productSortKey === 'billing' ? 'text-brand-700' : 'text-slate-900'
                  }`}>
                    {formatPrice(prod.total)}
                  </td>
                </tr>
              ))}
              {paginatedProducts.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400 font-medium text-xs">
                    No se registran productos que coincidan con los filtros seleccionados.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        {sortedProductsSold.length > 0 && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-3 border-t border-slate-100 text-xs font-semibold text-slate-600">
            <div className="flex items-center gap-3">
              <span>
                Mostrando{" "}
                <strong className="text-slate-900">
                  {(productPage - 1) * productPageSize + 1}
                </strong>{" "}
                a{" "}
                <strong className="text-slate-900">
                  {Math.min(productPage * productPageSize, sortedProductsSold.length)}
                </strong>{" "}
                de <strong className="text-slate-900">{sortedProductsSold.length}</strong> artículos
              </span>

              {/* Page Size Selector */}
              <div className="hidden sm:flex items-center gap-1.5 pl-3 border-l border-slate-200">
                <span className="text-slate-400 font-normal">Por pág:</span>
                {[10, 25, 50].map((size) => (
                  <button
                    key={size}
                    type="button"
                    onClick={() => {
                      setProductPageSize(size);
                      setProductPage(1);
                    }}
                    className={`px-2 py-0.5 rounded-lg text-xs transition-all cursor-pointer ${
                      productPageSize === size
                        ? "bg-brand-600 text-white font-bold"
                        : "text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    {size}
                  </button>
                ))}
              </div>
            </div>

            {/* Navigation Buttons */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setProductPage((p) => Math.max(1, p - 1))}
                disabled={productPage === 1}
                className="px-2.5 py-1 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer flex items-center gap-1 shadow-2xs"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Anterior</span>
              </button>

              {/* Page Numbers */}
              <div className="flex items-center gap-1 px-1">
                {Array.from({ length: totalProductPages }, (_, i) => i + 1)
                  .filter((p) => p === 1 || p === totalProductPages || Math.abs(p - productPage) <= 1)
                  .map((p, pIdx, arr) => {
                    const prevP = arr[pIdx - 1];
                    const hasGap = prevP && p - prevP > 1;
                    return (
                      <React.Fragment key={p}>
                        {hasGap && <span className="px-1 text-slate-400">...</span>}
                        <button
                          type="button"
                          onClick={() => setProductPage(p)}
                          className={`w-7 h-7 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center justify-center ${
                            productPage === p
                              ? "bg-brand-600 text-white shadow-xs"
                              : "text-slate-600 hover:bg-slate-100"
                          }`}
                        >
                          {p}
                        </button>
                      </React.Fragment>
                    );
                  })}
              </div>

              <button
                type="button"
                onClick={() => setProductPage((p) => Math.min(totalProductPages, p + 1))}
                disabled={productPage === totalProductPages}
                className="px-2.5 py-1 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer flex items-center gap-1 shadow-2xs"
              >
                <span className="hidden sm:inline">Siguiente</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      </>}

      <OrderStatusChart statuses={orderStatusData} />
    </div>
  );
}
