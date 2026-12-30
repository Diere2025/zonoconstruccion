"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  FileSpreadsheet,
  Layers,
  Loader2,
  Package,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Terminal,
  Truck,
  X,
} from "lucide-react";
import ErpDateInput from "@/components/ui/ErpDateInput";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import { isImportWarning } from "@/lib/importAlerts";
import { cuotaSimpleInstallments, isRetiredPaymentMethod } from "@/lib/cuotaSimple";
import { createAdaptiveImportBatch } from "@/lib/adaptiveImportBatch";
import {
  activeOrderCodes,
  addSheetAmounts,
  consecutiveOrderCodes,
  hasActiveOrder,
  isHistoricalImportDate,
  mapWithConcurrency,
  oncePerKey,
  syncOutcome,
} from "@/lib/orderSync";

type StageKey = "payments" | "sheets" | "logistics" | "stock";
type StageStatus = "idle" | "pending" | "running" | "success" | "warning" | "error" | "skipped" | "cancelled";

interface StageState {
  key: StageKey;
  title: string;
  subtitle: string;
  status: StageStatus;
  detail: string;
  durationSec?: number;
  error?: string;
}

interface SheetProgressItem {
  name: string;
  status: StageStatus;
  totalRows: number;
  processedRows: number;
  imported: number;
  updated: number;
  items: number;
  durationSec?: number;
  note?: string;
}

interface OrderChangeEntry {
  code: string;
  source: string;
  category: "Planillas" | "Logística";
  changes: string[];
}

interface SyncIssueEntry {
  id: string;
  stage: StageKey;
  stageLabel: string;
  severity: "warning" | "error";
  message: string;
  code?: string;
}

interface TicketRef {
  id: string;
  number: string;
  code: string;
}

const DEFAULT_SELLERS = {
  jazmin: "13430e05-b61a-4a3f-9fc3-152d377c4b0c",
  diego: "381df0d1-183f-4ccb-aaf2-8147c76159a9",
  ludmila: "54b2d319-8f6f-47ff-b794-b7731978410a",
  facundo: "3820a0fe-bb0a-4a84-ad85-79e49868cad7",
};

const STAGE_LABELS: Record<StageKey, string> = {
  payments: "Medios de pago",
  sheets: "Planillas de pedidos",
  logistics: "Conciliación con Logística",
  stock: "Stock físico y reservas",
};

function formatDisplayDate(isoDate?: string | null): string {
  if (!isoDate) return "";
  const match = String(isoDate).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : String(isoDate);
}

function nowArTime(): string {
  return new Date().toLocaleTimeString("es-AR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZone: "America/Argentina/Buenos_Aires",
  });
}

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
}

function createInitialStages(opts: {
  payments: boolean;
  sheets: boolean;
  logistics: boolean;
  stock: boolean;
  sheetCount: number;
}): Record<StageKey, StageState> {
  return {
    payments: {
      key: "payments",
      title: "1. Medios de pago y recargos",
      subtitle: "Actualiza porcentajes y cuotas desde Planilla Central",
      status: opts.payments ? "pending" : "skipped",
      detail: opts.payments ? "En espera" : "Omitida por configuración",
    },
    sheets: {
      key: "sheets",
      title: "2. Planillas de pedidos",
      subtitle: opts.sheets
        ? `${opts.sheetCount} planilla${opts.sheetCount === 1 ? "" : "s"} seleccionada${opts.sheetCount === 1 ? "" : "s"}`
        : "Sin planillas seleccionadas",
      status: opts.sheets ? "pending" : "skipped",
      detail: opts.sheets ? "En espera" : "Omitida por configuración",
    },
    logistics: {
      key: "logistics",
      title: "3. Conciliación con Logística",
      subtitle: "Estados finales, importes, artículos y fechas reales de entrega",
      status: opts.logistics ? "pending" : "skipped",
      detail: opts.logistics ? "En espera" : "Omitida por configuración",
    },
    stock: {
      key: "stock",
      title: "4. Stock físico y reservas",
      subtitle: "Sincroniza existencias desde Planillas y recalcula reservas",
      status: opts.stock ? "pending" : "skipped",
      detail: opts.stock ? "En espera" : "Omitida por configuración",
    },
  };
}

export default function ImportarPedidosPage() {
  // Selection State
  const [importingOrders, setImportingOrders] = useState(false);
  const [retryingStage, setRetryingStage] = useState<StageKey | null>(null);
  const [skipENC, setSkipENC] = useState(true);
  const [skipCAMB, setSkipCAMB] = useState(false);
  const [importJazmin, setImportJazmin] = useState(false);
  const [importDiego, setImportDiego] = useState(false);
  const [importLudmila, setImportLudmila] = useState(false);
  const [importFacundo, setImportFacundo] = useState(false);
  const [importCentral, setImportCentral] = useState(true);
  const [syncPaymentMethods, setSyncPaymentMethods] = useState(false);
  const [syncLogistics, setSyncLogistics] = useState(true);
  const [syncStock, setSyncStock] = useState(true);
  const [logisticsPeriod, setLogisticsPeriod] = useState("3");
  const [logisticsSince, setLogisticsSince] = useState("");

  // Execution & Results State
  const [hasRun, setHasRun] = useState(false);
  const [summaryStatus, setSummaryStatus] = useState<"success" | "partial" | "cancelled" | "error">("success");
  const [importOrdersSummary, setImportOrdersSummary] = useState<string | null>(null);
  const [progressPercent, setProgressPercent] = useState(0);
  const [currentStepText, setCurrentStepText] = useState("");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [stats, setStats] = useState({
    imported: 0,
    updated: 0,
    items: 0,
    logisticsUpdated: 0,
    deliveryDatesSynced: 0,
    stockUpdated: 0,
    sheetsCompleted: 0,
    totalSheets: 0,
  });

  const [stages, setStages] = useState<Record<StageKey, StageState>>(() =>
    createInitialStages({ payments: false, sheets: true, logistics: true, stock: true, sheetCount: 1 })
  );
  const [sheetProgress, setSheetProgress] = useState<SheetProgressItem[]>([]);
  const [orderChanges, setOrderChanges] = useState<OrderChangeEntry[]>([]);
  const [issues, setIssues] = useState<SyncIssueEntry[]>([]);
  const [tickets, setTickets] = useState<TicketRef[]>([]);
  const [alertReportingFailed, setAlertReportingFailed] = useState(false);
  const [importOrdersLogs, setImportOrdersLogs] = useState<string[]>([]);

  // Results Viewer Controls
  const [activeTab, setActiveTab] = useState<"issues" | "changes" | "console">("changes");
  const [changeSearch, setChangeSearch] = useState("");
  const [changeSourceFilter, setChangeSourceFilter] = useState<"all" | "Planillas" | "Logística">("all");
  const [copiedLogs, setCopiedLogs] = useState(false);

  const cancelImportRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  const selectedSheetNames = useMemo(() => {
    const names: string[] = [];
    if (importCentral) names.push("Central/Ruteo");
    if (importJazmin) names.push("Jazmín Sánchez");
    if (importDiego) names.push("Diego Bóveda");
    if (importLudmila) names.push("Ludmila Krenz");
    if (importFacundo) names.push("Facundo Paz");
    return names;
  }, [importCentral, importJazmin, importDiego, importLudmila, importFacundo]);

  const anyActionSelected =
    selectedSheetNames.length > 0 || syncPaymentMethods || syncLogistics || syncStock;

  const logisticsWindowLabel = useMemo(() => {
    if (logisticsPeriod === "3") return "últimos 3 días";
    if (logisticsPeriod === "7") return "últimos 7 días";
    if (logisticsPeriod === "full") return "todo el historial 2026";
    return logisticsSince ? `desde ${formatDisplayDate(logisticsSince)}` : "fecha a definir";
  }, [logisticsPeriod, logisticsSince]);

  const planPreview = useMemo(() => {
    const steps: string[] = [];
    if (syncPaymentMethods) steps.push("Medios de pago");
    if (selectedSheetNames.length > 0) {
      steps.push(
        `${selectedSheetNames.length} planilla${selectedSheetNames.length === 1 ? "" : "s"} (${selectedSheetNames.join(", ")})`
      );
    }
    if (syncLogistics) steps.push(`Logística (${logisticsWindowLabel})`);
    if (syncStock) steps.push("Stock y reservas");
    return steps;
  }, [syncPaymentMethods, selectedSheetNames, syncLogistics, logisticsWindowLabel, syncStock]);

  const filteredChanges = useMemo(() => {
    const q = changeSearch.trim().toLowerCase();
    return orderChanges.filter((item) => {
      if (changeSourceFilter !== "all" && item.category !== changeSourceFilter) return false;
      if (!q) return true;
      return (
        item.code.toLowerCase().includes(q) ||
        item.source.toLowerCase().includes(q) ||
        item.changes.some((c) => c.toLowerCase().includes(q))
      );
    });
  }, [orderChanges, changeSearch, changeSourceFilter]);

  const sanitizeErrorMessage = (err: any): string => {
    if (!err) return "Error desconocido";
    let message = typeof err === "string" ? err : err?.message || String(err);
    try {
      if (message.startsWith("{") && message.endsWith("}")) {
        const parsed = JSON.parse(message);
        if (parsed.error) message = parsed.error;
      }
    } catch (_) {}
    if (
      message.includes("<!DOCTYPE") ||
      message.includes("<html") ||
      message.includes("Error 1027") ||
      message.includes("Error 1101") ||
      (message.includes("Cloudflare") && message.includes("Timeout"))
    ) {
      return "Error de conexión con la base de datos Supabase (Cloudflare / Tiempo de espera agotado). Reintentá esta etapa en unos instantes.";
    }
    if (/canceling statement due to statement timeout|57014/i.test(message)) {
      return "Tiempo de espera agotado en la base de datos (statement timeout).";
    }
    return message;
  };

  const normalizeText = (text: any): string => {
    if (!text) return "";
    return text
      .toString()
      .trim()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  };

  const parseSpanishNumber = (val: any): number => {
    if (!val) return 0;
    let clean = val.toString().trim().replace(/[^0-9.,-]/g, "");
    if (!clean) return 0;

    const hasComma = clean.includes(",");
    const hasDot = clean.includes(".");

    if (hasComma && hasDot) {
      clean = clean.replace(/\./g, "").replace(/,/g, ".");
    } else if (hasComma) {
      clean = clean.replace(/,/g, ".");
    } else if (hasDot) {
      clean = clean.replace(/\./g, "");
    }

    const parsed = parseFloat(clean);
    return isNaN(parsed) ? 0 : parsed;
  };

  const parseCSV = (csvText: string) => {
    const result: string[][] = [];
    let currentWord = "";
    let inQuotes = false;
    let currentRow: string[] = [];

    const text = csvText.replace(/\r\n/g, "\n");
    const firstLine = text.split("\n")[0] || "";
    const delimiter = firstLine.includes(";") ? ";" : ",";

    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      const nextChar = text[i + 1];

      if (inQuotes) {
        if (char === '"' && nextChar === '"') {
          currentWord += '"';
          i++;
        } else if (char === '"') {
          inQuotes = false;
        } else {
          currentWord += char;
        }
      } else {
        if (char === '"') {
          inQuotes = true;
        } else if (char === delimiter) {
          currentRow.push(currentWord.trim());
          currentWord = "";
        } else if (char === "\n") {
          currentRow.push(currentWord.trim());
          if (currentRow.length > 1 || currentRow[0] !== "") {
            result.push(currentRow);
          }
          currentRow = [];
          currentWord = "";
        } else {
          currentWord += char;
        }
      }
    }

    currentRow.push(currentWord.trim());
    if (currentRow.length > 1 || currentRow[0] !== "") {
      result.push(currentRow);
    }

    return result;
  };

  const mergeContiguousSheetRows = (rows: string[][]): string[][] => {
    if (rows.length <= 1) return rows;
    const merged: string[][] = [rows[0]];

    for (let i = 1; i < rows.length; i++) {
      const currentRow = [...rows[i]];
      const prevRow = merged[merged.length - 1];

      const code1 = (prevRow[1] || "").trim().toUpperCase();
      const code2 = (currentRow[1] || "").trim().toUpperCase();
      const isConsecutive = consecutiveOrderCodes(code1, code2);

      const client1 = normalizeText(prevRow[5] || "");
      const client2 = normalizeText(currentRow[5] || "");
      const sameClient = client1 === client2 && client1 !== "";

      const date1 = (prevRow[3] || "").trim();
      const date2 = (currentRow[3] || "").trim();
      const sameDate = date1 === date2 && date1 !== "";

      const addr1 = normalizeText(prevRow[18] || "");
      const addr2 = normalizeText(currentRow[18] || "");
      const sameAddr = addr1 === addr2 && addr1 !== "";

      if (isConsecutive && sameClient && sameDate && sameAddr) {
        prevRow[1] = `${prevRow[1].trim()} / ${currentRow[1].trim()}`;
        prevRow[28] = addSheetAmounts(parseSpanishNumber(prevRow[28]), parseSpanishNumber(currentRow[28]));
        prevRow[27] = addSheetAmounts(parseSpanishNumber(prevRow[27]), parseSpanishNumber(currentRow[27]));
        prevRow[25] = addSheetAmounts(parseSpanishNumber(prevRow[25]), parseSpanishNumber(currentRow[25]));
        prevRow[24] = addSheetAmounts(parseSpanishNumber(prevRow[24]), parseSpanishNumber(currentRow[24]));
        prevRow[29] = addSheetAmounts(parseSpanishNumber(prevRow[29]), parseSpanishNumber(currentRow[29]));

        let emptyIdx = 30;
        while ((prevRow[emptyIdx] || "").trim() !== "" && (prevRow[emptyIdx] || "").trim() !== "0") {
          emptyIdx += 4;
        }

        for (let pIdx = 30; pIdx < currentRow.length; pIdx += 4) {
          const prodName = (currentRow[pIdx] || "").trim();
          const prodQty = (currentRow[pIdx + 1] || "").trim();
          const prodPrice = (currentRow[pIdx + 2] || "").trim();
          const prodSubt = (currentRow[pIdx + 3] || "").trim();

          if (prodName && prodName !== "0" && prodName.toLowerCase() !== "descuento") {
            prevRow[emptyIdx] = prodName;
            prevRow[emptyIdx + 1] = prodQty;
            prevRow[emptyIdx + 2] = prodPrice;
            prevRow[emptyIdx + 3] = prodSubt;
            emptyIdx += 4;
          }
        }
      } else {
        merged.push(currentRow);
      }
    }
    return merged;
  };

  const updateStage = (key: StageKey, patch: Partial<StageState>) => {
    setStages((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }));
  };

  const pushOrderChanges = (
    entries: Array<{ code: string; changes: string[] }>,
    source: string,
    category: "Planillas" | "Logística"
  ) => {
    if (!entries.length) return;
    setOrderChanges((prev) => {
      const next = [...prev];
      for (const entry of entries) {
        const existingIdx = next.findIndex((item) => item.code === entry.code && item.source === source);
        if (existingIdx >= 0) {
          const mergedChanges = [...new Set([...next[existingIdx].changes, ...entry.changes])];
          next[existingIdx] = { ...next[existingIdx], changes: mergedChanges };
        } else {
          next.push({ code: entry.code, source, category, changes: entry.changes });
        }
      }
      return next;
    });
  };

  const buildEnabledSheets = () =>
    [
      {
        name: "Jazmín Sánchez",
        url: "https://docs.google.com/spreadsheets/d/16DPcJEdrTMYvNSaUKQo9ODKClqe1VHLlKOX6O_sELRw/gviz/tq?tqx=out:csv&gid=1414092286",
        defaultSellerId: DEFAULT_SELLERS.jazmin,
        defaultChannel: "web_organica",
        isCentralSheet: false,
        enabled: importJazmin,
      },
      {
        name: "Diego Bóveda",
        url: "https://docs.google.com/spreadsheets/d/1ccs1yPtwSSUf6dcA5XpxhpvPaWmHfJ0zsCfyJvEBvtg/gviz/tq?tqx=out:csv&gid=1414092286",
        defaultSellerId: DEFAULT_SELLERS.diego,
        defaultChannel: "mostrador_minorista",
        isCentralSheet: false,
        enabled: importDiego,
      },
      {
        name: "Ludmila Krenz",
        url: "https://docs.google.com/spreadsheets/d/1tp10RNH7z5VpWL9eVmofpOVrB2HzEpfbSEc1ngKO9_8/gviz/tq?tqx=out:csv&gid=1414092286",
        defaultSellerId: DEFAULT_SELLERS.ludmila,
        defaultChannel: "mostrador_minorista",
        isCentralSheet: false,
        enabled: importLudmila,
      },
      {
        name: "Facundo Paz",
        url: "https://docs.google.com/spreadsheets/d/1c0iswWt2GAv8NhXfNgIlaOul9wanpZHaeMFeN2Pr0ns/gviz/tq?tqx=out:csv",
        defaultSellerId: DEFAULT_SELLERS.facundo,
        defaultChannel: "mostrador_minorista",
        isCentralSheet: false,
        enabled: importFacundo,
      },
      {
        name: "Central/Ruteo",
        url: "https://docs.google.com/spreadsheets/d/1nz545_xNUgdI2LMAGIDCjh6Qs8-vUDHdynzj7jU2wm0/gviz/tq?tqx=out:csv&gid=786380854",
        defaultSellerId: DEFAULT_SELLERS.diego,
        defaultChannel: "mostrador_minorista",
        isCentralSheet: true,
        enabled: importCentral,
      },
    ].filter((s) => s.enabled);

  // Core runner: runs full sync or a single retried stage
  const runSync = async (onlyStage?: StageKey) => {
    const sheets = buildEnabledSheets();
    const runPayments = onlyStage ? onlyStage === "payments" : syncPaymentMethods;
    const runSheets = onlyStage ? onlyStage === "sheets" : sheets.length > 0;
    const runLogistics = onlyStage ? onlyStage === "logistics" : syncLogistics;
    const runStock = onlyStage ? onlyStage === "stock" : syncStock;

    if (!runPayments && !runSheets && !runLogistics && !runStock) {
      setSummaryStatus("error");
      setImportOrdersSummary("Seleccioná al menos una planilla o etapa posterior para sincronizar.");
      return;
    }

    if (runLogistics && logisticsPeriod === "custom" && !logisticsSince) {
      setSummaryStatus("error");
      setImportOrdersSummary("Seleccioná una fecha desde para revisar Logística.");
      return;
    }

    setImportingOrders(true);
    setHasRun(true);
    if (onlyStage) {
      setRetryingStage(onlyStage);
      setIssues((prev) => prev.filter((item) => item.stage !== onlyStage));
      updateStage(onlyStage, { status: "running", detail: "Reintentando etapa...", error: undefined });
    } else {
      setRetryingStage(null);
      setImportOrdersLogs([]);
      setImportOrdersSummary(null);
      setOrderChanges([]);
      setIssues([]);
      setTickets([]);
      setAlertReportingFailed(false);
      setSheetProgress(
        sheets.map((s) => ({
          name: s.name,
          status: "pending",
          totalRows: 0,
          processedRows: 0,
          imported: 0,
          updated: 0,
          items: 0,
        }))
      );
      setStages(
        createInitialStages({
          payments: runPayments,
          sheets: runSheets,
          logistics: runLogistics,
          stock: runStock,
          sheetCount: sheets.length,
        })
      );
      setStats({
        imported: 0,
        updated: 0,
        items: 0,
        logisticsUpdated: 0,
        deliveryDatesSynced: 0,
        stockUpdated: 0,
        sheetsCompleted: 0,
        totalSheets: sheets.length,
      });
    }

    setProgressPercent(5);
    setCurrentStepText(onlyStage ? `Reintentando ${STAGE_LABELS[onlyStage]}...` : "Iniciando conexión...");
    setElapsedSeconds(0);
    cancelImportRef.current = false;

    const importRunId = crypto.randomUUID();
    const pendingAlerts: string[] = [];
    const alertTicketsMap = new Map<string, TicketRef>();
    let alertFailures = 0;
    let problemCount = 0;
    const failedCodes = new Set<string>();

    const startTime = Date.now();
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startTime) / 1000));
    }, 1000);

    const addLog = (msg: string, report = true) => {
      if (report && isImportWarning(msg)) pendingAlerts.push(msg);
      setImportOrdersLogs((prev) => [...prev, `[${nowArTime()}] ${msg}`]);
    };

    const addIssue = (stage: StageKey, message: string, severity: "warning" | "error" = "warning", code?: string) => {
      setIssues((prev) => [
        ...prev,
        {
          id: `${stage}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          stage,
          stageLabel: STAGE_LABELS[stage],
          severity,
          message,
          code,
        },
      ]);
    };

    const readSheet = oncePerKey(async (url: string) => {
      const response = await fetch(`/api/admin/fetch-sheet?url=${encodeURIComponent(url)}`, { cache: "no-store" });
      if (!response.ok) throw new Error(`Error al descargar planilla (HTTP ${response.status})`);
      return mergeContiguousSheetRows(parseCSV(await response.text()));
    });

    let totalImported = 0;
    let totalUpdated = 0;
    let totalItemsImported = 0;
    let logisticsUpdatedCount = 0;
    let deliveryDatesSyncedCount = 0;
    let stockUpdatedCount = 0;

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const importHeaders: Record<string, string> = {
        "Content-Type": "application/json",
        ...(session?.access_token ? { Authorization: "Bearer " + session.access_token } : {}),
      };
      const receiveAlerts = (data: any) => {
        for (const t of data.supportAlerts?.tickets || []) {
          const num = String(t.number);
          alertTicketsMap.set(t.id, { id: t.id, number: num, code: `INC-${num.padStart(6, "0")}` });
        }
        alertFailures += data.supportAlerts?.failed || 0;
      };

      addLog(
        onlyStage
          ? `🔁 Reintentando etapa: ${STAGE_LABELS[onlyStage]}...`
          : `🚀 Iniciando sincronización (${planPreview.join(" → ")})...`
      );

      // 1. Medios de Pago
      if (runPayments && !cancelImportRef.current) {
        const pmStart = Date.now();
        setCurrentStepText("Sincronizando medios de pago...");
        setProgressPercent(10);
        updateStage("payments", { status: "running", detail: "Descargando tabla de medios y recargos..." });
        try {
          const pmRes = await fetch(
            "/api/admin/fetch-sheet?id=1nz545_xNUgdI2LMAGIDCjh6Qs8-vUDHdynzj7jU2wm0&gid=1294713859",
            { cache: "no-store" }
          );
          if (!pmRes.ok) throw new Error(`HTTP ${pmRes.status}`);
          const pmCsv = await pmRes.text();
          const pmRows = parseCSV(pmCsv);
          const { data: currentPms } = await supabase.from("payment_methods").select("*");
          const existingPms = currentPms || [];
          let pmChanged = 0;

          for (const row of pmRows) {
            if (row.length < 2) continue;
            let name = row[0].trim();
            const surchargeStr = row[1].trim();
            if (!name) continue;
            const floatVal = parseFloat(surchargeStr.replace(",", "."));
            if (isNaN(floatVal)) continue;
            const surchargePercentage = floatVal <= 1 ? Math.round(floatVal * 1000) / 10 : floatVal;
            let installments = 1;
            const pwMatch = name.match(/payway\s*(\d+)/i);
            if (pwMatch) {
              installments = parseInt(pwMatch[1], 10);
              name = `Payway${installments} (Sept-26)`;
            } else if (name.toLowerCase().includes("cuota simple")) {
              installments = cuotaSimpleInstallments(name) || 6;
            } else if (name.match(/(\d+)\s*cuota/i)) {
              installments = parseInt(name.match(/(\d+)\s*cuota/i)![1], 10);
            }

            const existing = existingPms.find(
              (pm) =>
                pm.name.toLowerCase() === name.toLowerCase() ||
                (pwMatch && pm.name.toLowerCase().includes(`payway${installments}`)) ||
                (pwMatch && pm.name.toLowerCase().includes(`payway (${installments}`))
            );
            if (existing) {
              if (existing.surcharge_percentage !== surchargePercentage || existing.installments !== installments) {
                const { error } = await supabase
                  .from("payment_methods")
                  .update({ surcharge_percentage: surchargePercentage, installments })
                  .eq("id", existing.id);
                if (error) throw error;
                pmChanged++;
              }
            } else {
              const { error } = await supabase.from("payment_methods").insert({
                name,
                surcharge_percentage: surchargePercentage,
                installments,
                is_active: !isRetiredPaymentMethod(name),
                is_default: false,
              });
              if (error) throw error;
              pmChanged++;
            }
          }
          const sec = Number(((Date.now() - pmStart) / 1000).toFixed(1));
          updateStage("payments", {
            status: "success",
            durationSec: sec,
            detail: pmChanged > 0 ? `${pmChanged} medio(s) creados o actualizados` : "Sin cambios en recargos",
          });
          addLog(`💳 Medios de pago y recargos sincronizados (${pmChanged} cambios en ${sec}s).`);
        } catch (errPm: any) {
          problemCount++;
          const msg = sanitizeErrorMessage(errPm);
          const sec = Number(((Date.now() - pmStart) / 1000).toFixed(1));
          updateStage("payments", { status: "error", durationSec: sec, detail: "Falló la sincronización", error: msg });
          addIssue("payments", msg, "error");
          addLog(`⚠️ Medios de pago: ${msg}`);
        }
      }

      // 2. Planillas de Pedidos
      if (runSheets && !cancelImportRef.current) {
        const sheetsStart = Date.now();
        let sheetProblems = 0;
        let sheetsDone = 0;
        setCurrentStepText("Cargando catálogo y pedidos existentes...");
        setProgressPercent(18);
        updateStage("sheets", { status: "running", detail: "Cargando índice de pedidos del ERP..." });

        try {
          let masterPayload: any = null;
          for (let attempt = 1; attempt <= 3; attempt++) {
            try {
              const res = await fetch("/api/admin/import-master-data?scope=orders");
              if (res.ok) {
                masterPayload = await res.json();
                break;
              }
            } catch (_) {
              if (attempt < 3) await new Promise((r) => setTimeout(r, 1500));
            }
          }
          if (!masterPayload) {
            throw new Error("No se pudieron cargar los datos maestros de la base de datos.");
          }

          const serverOrders = masterPayload.orders || [];
          const activeCodes = activeOrderCodes(serverOrders);
          addLog(`📥 Índice cargado: ${serverOrders.length} pedidos existentes.`);

          setCurrentStepText("Descargando planillas de Google Sheets...");
          updateStage("sheets", {
            status: "running",
            detail: `Descargando ${sheets.length} planilla(s) en paralelo...`,
          });
          addLog(`📥 Descargando ${sheets.length} planilla(s), hasta 3 al mismo tiempo...`);
          const downloadStartedAt = Date.now();
          const downloadedSheets = await mapWithConcurrency(sheets, 3, async (sheet) => {
            if (cancelImportRef.current) return [];
            return readSheet(sheet.url);
          });
          if (cancelImportRef.current) {
            addLog("⏹️ Descarga detenida. No se iniciarán nuevos lotes.");
          } else {
            addLog(`📥 Planillas descargadas en ${((Date.now() - downloadStartedAt) / 1000).toFixed(1)}s.`);
          }

          for (let sIdx = 0; sIdx < sheets.length; sIdx++) {
            if (cancelImportRef.current) break;

            const sheet = sheets[sIdx];
            const sheetStart = Date.now();
            const stepBase = 20 + Math.round((sIdx / sheets.length) * 60);
            setProgressPercent(stepBase);
            setCurrentStepText(`Planilla ${sIdx + 1}/${sheets.length}: ${sheet.name}...`);

            const rows = downloadedSheets[sIdx];
            if (cancelImportRef.current) break;

            const targetRows = rows.filter((row, idx) => {
              if (idx === 0 || isHistoricalImportDate(row[3])) return false;
              const orderCode = (row[1] || "").trim();
              if (!orderCode) return false;
              if (skipENC && orderCode.toUpperCase().startsWith("ENC")) return false;
              if (skipCAMB && orderCode.toUpperCase().startsWith("CAMB")) return false;

              if (sheet.isCentralSheet) {
                const status = (row[0] || "").trim().toLowerCase();
                const isCompleted =
                  status === "entregado" || status === "cancelado" || status === "anulado" || status === "pasado";
                if (isCompleted) {
                  const hasActiveDbOrder = hasActiveOrder(orderCode, activeCodes);
                  if (!hasActiveDbOrder) return false;
                }
                return true;
              } else {
                const estado = (row[0] || "").trim().toLowerCase();
                if (estado === "no esta" || estado === "no está") return true;
                return hasActiveOrder(orderCode, activeCodes);
              }
            });

            let sheetImported = 0;
            let sheetUpdated = 0;
            let sheetItems = 0;
            let sheetHasWarn = false;

            setSheetProgress((prev) =>
              prev.map((item) =>
                item.name === sheet.name
                  ? { ...item, status: "running", totalRows: targetRows.length, processedRows: 0 }
                  : item
              )
            );
            updateStage("sheets", {
              status: "running",
              detail: `${sheet.name}: 0/${targetRows.length} pedidos...`,
            });

            if (targetRows.length > 0) {
              const batching = createAdaptiveImportBatch();
              let processedRows = 0;
              let chunkIdx = 0;
              addLog(`📄 ${sheet.name}: Procesando ${targetRows.length} pedidos en lotes adaptables de 5 a 20...`);

              while (processedRows < targetRows.length) {
                if (cancelImportRef.current) break;

                const chunkRows = targetRows.slice(processedRows, processedRows + batching.size);
                const previousSize = batching.size;
                let batchRetried = false;
                const startProc = Date.now();

                let importRes: Response | null = null;
                for (let retry = 1; retry <= 4; retry++) {
                  if (cancelImportRef.current) break;
                  if (retry > 1) batchRetried = true;
                  try {
                    importRes = await fetch("/api/admin/import-sheet", {
                      method: "POST",
                      headers: importHeaders,
                      body: JSON.stringify({
                        sourceName: sheet.name,
                        sourceUrl: sheet.url,
                        importRunId,
                        sheetName: `${sheet.name} (Lote ${chunkIdx + 1}, ${chunkRows.length} pedidos)`,
                        rows: chunkRows,
                        skipENC,
                        skipCAMB,
                        syncPaymentMethods,
                        defaultSellerId: sheet.defaultSellerId,
                        defaultChannel: sheet.defaultChannel,
                        isCentralSheet: sheet.isCentralSheet,
                      }),
                    });
                    if (importRes && importRes.ok) break;
                    const errorBody = await importRes.clone().text().catch(() => "");
                    if (importRes && (importRes.status === 401 || importRes.status === 403)) {
                      throw new Error(sanitizeErrorMessage(errorBody || `Acceso denegado (HTTP ${importRes.status})`));
                    }
                    if (/statement timeout|57014/i.test(errorBody)) break;
                    if (retry < 4) {
                      const delay = retry * 2000;
                      addLog(
                        `⏳ Reintentando lote ${chunkIdx + 1} de ${sheet.name} (intento ${retry + 1}/4 en ${delay / 1000}s)...`
                      );
                      await new Promise((r) => setTimeout(r, delay));
                    }
                  } catch (fetchErr: any) {
                    if (/Acceso denegado|sesión venció|permisos/i.test(fetchErr?.message || "")) {
                      throw fetchErr;
                    }
                    if (retry < 4) {
                      const delay = retry * 2000;
                      addLog(
                        `⏳ Reintentando lote ${chunkIdx + 1} de ${sheet.name} por microcorte (intento ${retry + 1}/4 en ${delay / 1000}s)...`
                      );
                      await new Promise((r) => setTimeout(r, delay));
                    }
                  }
                }

                if (cancelImportRef.current && (!importRes || !importRes.ok)) break;

                if (!importRes || !importRes.ok) {
                  const errText = (await importRes?.text().catch(() => "")) || "Error de red";
                  addLog(
                    `⚠️ Lote ${chunkIdx + 1} no pudo completarse en bloque (${sanitizeErrorMessage(errText)}). Procesando pedidos individualmente para no detener la importación...`
                  );

                  for (const singleRow of chunkRows) {
                    if (cancelImportRef.current) break;
                    const singleCode = (singleRow[1] || "").trim();
                    try {
                      const singleRes = await fetch("/api/admin/import-sheet", {
                        method: "POST",
                        headers: importHeaders,
                        body: JSON.stringify({
                          sourceName: sheet.name,
                          sourceUrl: sheet.url,
                          importRunId,
                          sheetName: `${sheet.name} (Unitario ${singleCode || "pedido"})`,
                          rows: [singleRow],
                          skipENC,
                          skipCAMB,
                          syncPaymentMethods,
                          defaultSellerId: sheet.defaultSellerId,
                          defaultChannel: sheet.defaultChannel,
                          isCentralSheet: sheet.isCentralSheet,
                        }),
                      });

                      if (singleRes.ok) {
                        const singleData = await singleRes.json();
                        receiveAlerts(singleData);
                        for (const warning of singleData.warnings || []) {
                          problemCount++;
                          sheetProblems++;
                          sheetHasWarn = true;
                          addIssue("sheets", warning, "warning", singleCode);
                          addLog(`⚠️ ${warning}`, false);
                        }
                        totalImported += singleData.totalImported || 0;
                        totalUpdated += singleData.totalUpdated || 0;
                        totalItemsImported += singleData.totalItemsImported || 0;
                        sheetImported += singleData.totalImported || 0;
                        sheetUpdated += singleData.totalUpdated || 0;
                        sheetItems += singleData.totalItemsImported || 0;
                        pushOrderChanges(singleData.updatedOrders || [], sheet.name, "Planillas");
                        for (const update of singleData.updatedOrders || []) {
                          addLog(`  ↳ ${update.code}: ${update.changes.join(", ")}.`);
                        }
                        addLog(`  ↳ ✅ Pedido ${singleCode}: procesado con éxito en modo unitario.`);
                      } else {
                        failedCodes.add(singleCode);
                        sheetProblems++;
                        sheetHasWarn = true;
                        const singleErr = await singleRes.text().catch(() => "");
                        const cleanErr = sanitizeErrorMessage(singleErr);
                        addIssue("sheets", `Pedido ${singleCode}: ${cleanErr}`, "error", singleCode);
                        addLog(`  ↳ ⚠️ Pedido ${singleCode}: no se pudo procesar (${cleanErr}). Queda pendiente para reimportar.`);
                      }
                    } catch (errSingle: any) {
                      failedCodes.add(singleCode);
                      sheetProblems++;
                      sheetHasWarn = true;
                      addIssue("sheets", `Pedido ${singleCode}: microcorte (${errSingle.message})`, "error", singleCode);
                      addLog(`  ↳ ⚠️ Pedido ${singleCode}: microcorte (${errSingle.message}). Queda pendiente para reimportar.`);
                    }
                  }

                  processedRows += chunkRows.length;
                  chunkIdx++;
                  const nextSize = batching.observe(Date.now() - startProc, true, chunkRows.length);
                  if (nextSize !== previousSize) {
                    addLog(`  ↳ Próximo lote: ${nextSize} pedidos, por incidencias en el anterior.`);
                  }
                } else {
                  const importData = await importRes.json();
                  receiveAlerts(importData);
                  for (const warning of importData.warnings || []) {
                    problemCount++;
                    sheetProblems++;
                    sheetHasWarn = true;
                    const codeMatch = String(warning).match(/pedido\s+([A-Z0-9/_-]+)/i)?.[1];
                    addIssue("sheets", warning, "warning", codeMatch);
                    addLog(`⚠️ ${warning}`, false);
                  }
                  totalImported += importData.totalImported || 0;
                  totalUpdated += importData.totalUpdated || 0;
                  totalItemsImported += importData.totalItemsImported || 0;
                  sheetImported += importData.totalImported || 0;
                  sheetUpdated += importData.totalUpdated || 0;
                  sheetItems += importData.totalItemsImported || 0;
                  pushOrderChanges(importData.updatedOrders || [], sheet.name, "Planillas");
                  for (const update of importData.updatedOrders || []) {
                    addLog(`  ↳ ${update.code}: ${update.changes.join(", ")}.`);
                  }

                  const duration = ((Date.now() - startProc) / 1000).toFixed(1);
                  if (importData.metrics) {
                    addLog(
                      `  ↳ Carga ${((importData.metrics.loadMs || 0) / 1000).toFixed(1)}s; procesamiento ${((importData.metrics.processMs || 0) / 1000).toFixed(1)}s.`
                    );
                  }
                  processedRows += chunkRows.length;
                  chunkIdx++;
                  addLog(
                    `  ↳ Lote ${chunkIdx}: ${chunkRows.length} pedidos; ${importData.totalImported || 0} nuevos, ${importData.totalUpdated || 0} actualizados (${duration}s). Avance: ${processedRows}/${targetRows.length}.`
                  );
                  const nextSize = batching.observe(
                    Date.now() - startProc,
                    batchRetried || (importData.warnings || []).length > 0,
                    chunkRows.length
                  );
                  if (nextSize !== previousSize) {
                    addLog(`  ↳ Próximo lote: ${nextSize} pedidos, según el tiempo y resultado del anterior.`);
                  }
                }

                setStats((prev) => ({
                  ...prev,
                  imported: totalImported,
                  updated: totalUpdated,
                  items: totalItemsImported,
                  sheetsCompleted: sheetsDone,
                  totalSheets: sheets.length,
                }));
                setSheetProgress((prev) =>
                  prev.map((item) =>
                    item.name === sheet.name
                      ? {
                          ...item,
                          processedRows,
                          imported: sheetImported,
                          updated: sheetUpdated,
                          items: sheetItems,
                        }
                      : item
                  )
                );
                updateStage("sheets", {
                  status: "running",
                  detail: `${sheet.name}: ${processedRows}/${targetRows.length} pedidos (${totalImported} nuevos, ${totalUpdated} act.)`,
                });
                setProgressPercent(stepBase + Math.round((processedRows / targetRows.length) * (60 / sheets.length)));
              }
            } else {
              addLog(`ℹ️ ${sheet.name}: Sin pedidos nuevos o activos para procesar.`);
            }

            if (cancelImportRef.current) {
              setSheetProgress((prev) =>
                prev.map((item) => (item.name === sheet.name ? { ...item, status: "cancelled" } : item))
              );
              break;
            }

            sheetsDone++;
            const sheetSec = Number(((Date.now() - sheetStart) / 1000).toFixed(1));
            setSheetProgress((prev) =>
              prev.map((item) =>
                item.name === sheet.name
                  ? {
                      ...item,
                      status: sheetHasWarn ? "warning" : "success",
                      durationSec: sheetSec,
                      note: targetRows.length === 0 ? "Sin cambios" : undefined,
                    }
                  : item
              )
            );
            setStats((prev) => ({
              ...prev,
              imported: totalImported,
              updated: totalUpdated,
              items: totalItemsImported,
              sheetsCompleted: sheetsDone,
              totalSheets: sheets.length,
            }));
          }

          const sheetsSec = Number(((Date.now() - sheetsStart) / 1000).toFixed(1));
          updateStage("sheets", {
            status: cancelImportRef.current ? "cancelled" : sheetProblems > 0 ? "warning" : "success",
            durationSec: sheetsSec,
            detail: cancelImportRef.current
              ? `Detenida tras ${sheetsDone}/${sheets.length} planillas`
              : `${sheetsDone}/${sheets.length} planillas · ${totalImported} nuevos · ${totalUpdated} actualizados · ${totalItemsImported} artículos`,
          });
        } catch (sheetErr: any) {
          problemCount++;
          const msg = sanitizeErrorMessage(sheetErr);
          const sheetsSec = Number(((Date.now() - sheetsStart) / 1000).toFixed(1));
          updateStage("sheets", { status: "error", durationSec: sheetsSec, detail: "Error procesando planillas", error: msg });
          addIssue("sheets", msg, "error");
          addLog(`❌ Planillas: ${msg}`);
        }
      }

      // 3. Conciliación con Logística (con reintento adaptable ante timeout)
      if (!cancelImportRef.current && runLogistics) {
        const logiStart = Date.now();
        setProgressPercent(84);
        setCurrentStepText("Conciliando pedidos con Logística...");
        updateStage("logistics", { status: "running", detail: `Consultando entregas (${logisticsWindowLabel})...` });
        addLog("🚚 Comparando estados, importes, medios de pago y artículos con Logística (Entregando/Entregado)...");

        try {
          const logisticsRunId = crypto.randomUUID();
          let reviewOptions: any = {
            reviewMode: logisticsPeriod === "full" ? "full" : "recent",
            reviewDays: logisticsPeriod === "7" ? 7 : 3,
            ...(logisticsPeriod === "custom" ? { reviewSince: logisticsSince } : {}),
          };
          let cursor = 0;
          let done = false;
          let currentBatchSize = 250;
          let totalSkipped = 0;
          let logisticsBatches = 0;
          let logisticsServerMs = 0;
          let reusedSourceBatches = 0;
          let totalOrdersToReview = 0;
          let reviewSummaryText = "";

          while (!done && !cancelImportRef.current) {
            let logiData: any = null;
            let lastErr: Error | null = null;

            for (let attempt = 1; attempt <= 3; attempt++) {
              if (cancelImportRef.current) break;
              try {
                const logiRes = await fetch("/api/admin/audit-deliveries", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    cursor,
                    batchSize: currentBatchSize,
                    syncRunId: logisticsRunId,
                    ...reviewOptions,
                  }),
                });
                const payload = await logiRes.json().catch(() => ({}));
                if (logiRes.ok && payload.success !== false) {
                  logiData = payload;
                  break;
                }
                const errMsg = payload.error || `HTTP ${logiRes.status}`;
                lastErr = new Error(errMsg);
                const isRetryable = /statement timeout|57014|deadlock|40P01|timeout|504|524|502|503/i.test(errMsg);
                if (!isRetryable || attempt === 3) break;
                currentBatchSize = Math.max(50, Math.floor(currentBatchSize / 2));
                addLog(
                  `⏳ Logística demoró más de lo esperado (${sanitizeErrorMessage(errMsg)}). Reintentando lote más chico (${currentBatchSize} pedidos, intento ${attempt + 1}/3)...`
                );
                updateStage("logistics", {
                  status: "running",
                  detail: `Reintentando con lotes de ${currentBatchSize} pedidos...`,
                });
                await new Promise((r) => setTimeout(r, attempt * 1500));
              } catch (netErr: any) {
                lastErr = netErr instanceof Error ? netErr : new Error(String(netErr));
                if (attempt === 3) break;
                currentBatchSize = Math.max(50, Math.floor(currentBatchSize / 2));
                addLog(`⏳ Microcorte en Logística. Reintentando (intento ${attempt + 1}/3)...`);
                await new Promise((r) => setTimeout(r, attempt * 1500));
              }
            }

            if (!logiData) throw lastErr || new Error("No se pudo completar la conciliación con Logística.");

            if (cursor === 0 && logiData.review) {
              totalOrdersToReview = logiData.totalOrders || 0;
              reviewOptions = {
                reviewMode: logiData.review.mode === "full" ? "full" : "resolved-recent",
                reviewSince: logiData.review.since,
                reviewOrderCodes: logiData.reviewOrderCodes,
              };
              const sinceAr = formatDisplayDate(logiData.review.since);
              reviewSummaryText =
                logiData.review.mode === "full"
                  ? `Revisión completa${logiData.review.weeklyDue && logisticsPeriod !== "full" ? " (control semanal)" : ""}`
                  : `Desde ${sinceAr}`;
              addLog(
                logiData.review.mode === "full"
                  ? `📅 Revisión completa${logiData.review.weeklyDue && logisticsPeriod !== "full" ? " por control semanal pendiente" : ""}: ${logiData.totalOrders} pedidos.`
                  : `📅 Revisión desde ${sinceAr}: ${logiData.totalOrders} pedidos; ${logiData.excludedHistoricalOrdersCount || 0} entregados históricos excluidos. Incluye pendientes de estado o fecha.`
              );
            }
            if (logiData.fullReviewRecorded) {
              addLog("📅 Revisión completa registrada correctamente para el control semanal.");
            }

            logisticsUpdatedCount += logiData.syncedOrdersCount || 0;
            deliveryDatesSyncedCount += logiData.syncedDeliveryDatesCount || 0;
            if (logiData.metrics?.reusedSources) reusedSourceBatches++;
            totalSkipped += logiData.skippedOrdersCount || 0;
            logisticsBatches++;
            logisticsServerMs += logiData.metrics?.totalMs || 0;
            done = logiData.done !== false;
            cursor = logiData.nextCursor ?? cursor;

            pushOrderChanges(logiData.updatedOrders || [], "Logística", "Logística");
            for (const update of logiData.updatedOrders || []) {
              addLog(`  ↳ [Logística] ${update.code}: ${update.changes.join(", ")}.`);
            }

            setStats((prev) => ({
              ...prev,
              logisticsUpdated: logisticsUpdatedCount,
              deliveryDatesSynced: deliveryDatesSyncedCount,
            }));
            updateStage("logistics", {
              status: "running",
              detail: `${reviewSummaryText || "Conciliando"} · ${cursor}/${totalOrdersToReview || cursor} revisados · ${logisticsUpdatedCount} actualizados`,
            });
            addLog(
              `  ↳ Logística lote ${logisticsBatches}: carga ${((logiData.metrics?.loadMs || 0) / 1000).toFixed(1)}s, comparación ${((logiData.metrics?.planMs || 0) / 1000).toFixed(1)}s, escritura ${((logiData.metrics?.applyMs || 0) / 1000).toFixed(1)}s${logiData.metrics?.reusedSources ? "; lecturas reutilizadas" : ""}.`
            );
          }

          const logiSec = Number(((Date.now() - logiStart) / 1000).toFixed(1));
          if (!cancelImportRef.current) {
            updateStage("logistics", {
              status: "success",
              durationSec: logiSec,
              detail: `${reviewSummaryText ? `${reviewSummaryText} · ` : ""}${logisticsUpdatedCount} actualizados · ${deliveryDatesSyncedCount} fechas reales · ${totalSkipped} sin cambios`,
            });
            addLog(
              `✅ Logística: ${logisticsUpdatedCount} pedidos actualizados, ${deliveryDatesSyncedCount} fechas reales y ${totalSkipped} sin cambios (${(logisticsServerMs / 1000).toFixed(1)}s en ${logisticsBatches} lote${logisticsBatches === 1 ? "" : "s"}).`
            );
            addLog(`  ↳ Lecturas reutilizadas en ${reusedSourceBatches}/${logisticsBatches} lotes de logística.`);
          } else {
            updateStage("logistics", { status: "cancelled", durationSec: logiSec, detail: "Detenida por el usuario" });
          }
        } catch (syncErr: any) {
          problemCount++;
          const rawMsg = syncErr?.message || String(syncErr);
          const cleanMsg = sanitizeErrorMessage(syncErr);
          const logiSec = Number(((Date.now() - logiStart) / 1000).toFixed(1));
          updateStage("logistics", {
            status: "error",
            durationSec: logiSec,
            detail: "Falló la conciliación con Logística",
            error: cleanMsg,
          });
          addIssue("logistics", cleanMsg, "error");
          addLog(`⚠️ Logística: ${rawMsg}`);
        }
      }

      // 4. Stock físico y reservas (siempre desacoplada de Logística)
      if (!cancelImportRef.current && runStock) {
        const stockStart = Date.now();
        setProgressPercent(94);
        setCurrentStepText("Sincronizando stock físico y reservas...");
        updateStage("stock", { status: "running", detail: "Leyendo existencias y recalculando reservas..." });
        try {
          const stockRes = await fetch("/api/admin/sync-stock", { method: "POST" });
          const stockData = await stockRes.json().catch(() => ({}));
          if (!stockRes.ok || stockData.success === false) {
            throw new Error(stockData.error || `HTTP ${stockRes.status}`);
          }
          stockUpdatedCount = stockData.updatedCount || 0;
          const stockSec = Number(((Date.now() - stockStart) / 1000).toFixed(1));
          setStats((prev) => ({ ...prev, stockUpdated: stockUpdatedCount }));
          updateStage("stock", {
            status: "success",
            durationSec: stockSec,
            detail: `${stockUpdatedCount} producto${stockUpdatedCount === 1 ? "" : "s"} actualizado${stockUpdatedCount === 1 ? "" : "s"}`,
          });
          addLog(`📦 Stock sincronizado: ${stockUpdatedCount} productos actualizados (${stockSec}s).`);
        } catch (stockErr: any) {
          problemCount++;
          const cleanMsg = sanitizeErrorMessage(stockErr);
          const stockSec = Number(((Date.now() - stockStart) / 1000).toFixed(1));
          updateStage("stock", {
            status: "error",
            durationSec: stockSec,
            detail: "Falló la actualización de stock",
            error: cleanMsg,
          });
          addIssue("stock", cleanMsg, "error");
          addLog(`⚠️ Stock: ${cleanMsg}`);
        }
      }

      const outcome = syncOutcome(cancelImportRef.current, problemCount + failedCodes.size);
      setSummaryStatus(outcome);
      if (outcome !== "cancelled") setProgressPercent(100);
      const outcomeLabel =
        outcome === "cancelled"
          ? "Sincronización detenida"
          : outcome === "partial"
          ? "Sincronización completada con incidencias"
          : onlyStage
          ? `${STAGE_LABELS[onlyStage]} completada`
          : "Sincronización completada sin incidencias";
      setCurrentStepText(outcomeLabel);

      const totalTime = ((Date.now() - startTime) / 1000).toFixed(1);
      const summaryParts: string[] = [`${outcomeLabel} en ${totalTime}s.`];
      if (runSheets) {
        summaryParts.push(`Planillas: ${totalImported} nuevos, ${totalUpdated} actualizados, ${totalItemsImported} artículos.`);
      }
      if (runLogistics && logisticsUpdatedCount + deliveryDatesSyncedCount > 0) {
        summaryParts.push(`Logística: ${logisticsUpdatedCount} actualizados, ${deliveryDatesSyncedCount} fechas reales.`);
      }
      if (runStock && stockUpdatedCount > 0) {
        summaryParts.push(`Stock: ${stockUpdatedCount} productos.`);
      }
      if (failedCodes.size > 0) {
        summaryParts.push(`Pedidos pendientes de reimportar: ${[...failedCodes].join(", ")}.`);
      }
      if (problemCount > 0) {
        summaryParts.push(`Etapas/avisos con incidencias: ${problemCount}.`);
      }
      if (outcome === "cancelled") {
        summaryParts.push("Se conservaron los cambios ya procesados.");
      }

      setImportOrdersSummary(summaryParts.join(" "));
      addLog(`🏁 ${outcomeLabel} (${totalTime}s).`);

      if (problemCount > 0 || failedCodes.size > 0) {
        setActiveTab("issues");
      } else {
        setActiveTab("changes");
      }
    } catch (err: any) {
      setSummaryStatus("error");
      setCurrentStepText("Sincronización interrumpida por un error");
      console.error("Error importando pedidos:", err);
      const cleanMsg = sanitizeErrorMessage(err);
      addIssue(onlyStage || "sheets", cleanMsg, "error");
      addLog(`❌ Error: ${cleanMsg}`);
      setImportOrdersSummary(`Error: ${cleanMsg}`);
      setActiveTab("issues");
    } finally {
      try {
        if (pendingAlerts.length > 0) {
          const {
            data: { session },
          } = await supabase.auth.getSession();
          for (let i = 0; i < pendingAlerts.length; i += 30) {
            const response = await fetch("/api/admin/import-alerts", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: "Bearer " + (session?.access_token || ""),
              },
              body: JSON.stringify({
                context: {
                  source: onlyStage ? STAGE_LABELS[onlyStage] : "Sincronización de planillas",
                  runId: importRunId,
                  codes: [...failedCodes],
                },
                warnings: pendingAlerts.slice(i, i + 30),
              }),
            });
            const result = await response.json().catch(() => ({}));
            for (const t of result.tickets || []) {
              const num = String(t.number);
              alertTicketsMap.set(t.id, { id: t.id, number: num, code: `INC-${num.padStart(6, "0")}` });
            }
            if (!response.ok || result.failed) alertFailures += result.failed || 1;
          }
        }
      } catch {
        alertFailures++;
      }

      if (alertTicketsMap.size > 0) {
        const list = [...alertTicketsMap.values()];
        setTickets((prev) => {
          const merged = new Map(prev.map((t) => [t.id, t]));
          for (const t of list) merged.set(t.id, t);
          return [...merged.values()];
        });
        addLog(`🎫 Revisión automática de Soporte TI: ${list.map((t) => t.code).join(", ")}`, false);
      }
      if (alertFailures > 0) {
        setAlertReportingFailed(true);
        setSummaryStatus("partial");
        addLog("❌ No se pudieron registrar todos los avisos en Soporte TI. Conservá el registro.", false);
      }

      if (timerRef.current) clearInterval(timerRef.current);
      setImportingOrders(false);
      setRetryingStage(null);
    }
  };

  const selectAllSellers = (value: boolean) => {
    setImportJazmin(value);
    setImportDiego(value);
    setImportLudmila(value);
    setImportFacundo(value);
  };

  const handleCopyLogs = async () => {
    try {
      await navigator.clipboard.writeText(importOrdersLogs.join("\n"));
      setCopiedLogs(true);
      setTimeout(() => setCopiedLogs(false), 2000);
    } catch (_) {}
  };

  const stageStatusBadge = (status: StageStatus) => {
    switch (status) {
      case "running":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-brand-50 text-brand-700 border border-brand-200">
            <Loader2 className="w-3 h-3 animate-spin" /> En curso
          </span>
        );
      case "success":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-50 text-emerald-700 border border-emerald-200">
            <CheckCircle2 className="w-3 h-3" /> Completada
          </span>
        );
      case "warning":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-50 text-amber-800 border border-amber-200">
            <AlertTriangle className="w-3 h-3" /> Con avisos
          </span>
        );
      case "error":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-red-50 text-red-700 border border-red-200">
            <AlertCircle className="w-3 h-3" /> Error
          </span>
        );
      case "cancelled":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-slate-100 text-slate-600 border border-slate-200">
            Detenida
          </span>
        );
      case "skipped":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-400">
            Omitida
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-500">
            Pendiente
          </span>
        );
    }
  };

  const stageIcon = (key: StageKey) => {
    if (key === "payments") return <CreditCard className="w-4 h-4 text-slate-500" />;
    if (key === "sheets") return <FileSpreadsheet className="w-4 h-4 text-brand-600" />;
    if (key === "logistics") return <Truck className="w-4 h-4 text-indigo-600" />;
    return <Package className="w-4 h-4 text-emerald-600" />;
  };

  const orderedStages: StageState[] = [stages.payments, stages.sheets, stages.logistics, stages.stock];

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-12">
      {/* Header */}
      <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-brand-50 text-brand-600 rounded-2xl">
            <FileSpreadsheet className="w-6 h-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-black text-slate-900 tracking-tight">Sincronizar con Planillas</h1>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-50 text-emerald-700 border border-emerald-200">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                Deduplicación Automática Activa
              </span>
            </div>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              Incorporá pedidos nuevos, conciliá cambios de vendedores, Central, Logística y actualizá el stock físico por etapas independientes.
            </p>
          </div>
        </div>
      </div>

      {/* Configuration Card */}
      <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-4">
          <div className="space-y-0.5">
            <h2 className="text-sm font-black text-slate-900 uppercase tracking-wider flex items-center gap-2">
              <Layers className="w-4 h-4 text-brand-600" />
              1. Planillas de pedidos
            </h2>
            <p className="text-xs text-slate-500 font-medium">
              Elegí las hojas de Google Sheets a comparar contra el ERP (solo pedidos desde 01/01/2026).
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Central Sheet */}
          <div className="space-y-3 p-4 bg-slate-50/70 rounded-2xl border border-slate-100">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
              Planilla Central
            </span>
            <label
              className={cn(
                "flex items-center justify-between p-3.5 rounded-xl border bg-white cursor-pointer transition-all shadow-sm",
                importCentral ? "border-brand-300 ring-2 ring-brand-500/10" : "border-slate-200 opacity-65"
              )}
            >
              <div className="flex items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={importCentral}
                  disabled={importingOrders}
                  onChange={(e) => setImportCentral(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-brand-600 accent-brand-600 cursor-pointer"
                />
                <div>
                  <span className="text-xs font-bold text-slate-900 block">Planilla Central / Ruteo</span>
                  <span className="text-[10px] text-slate-500 font-medium">
                    Pedidos activos, cambios de estado y ruteo
                  </span>
                </div>
              </div>
            </label>
          </div>

          {/* Seller Sheets */}
          <div className="space-y-3 p-4 bg-slate-50/70 rounded-2xl border border-slate-100">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                Planillas de Vendedores
              </span>
              <div className="flex items-center gap-2 text-[10px] font-bold">
                <button
                  type="button"
                  disabled={importingOrders}
                  onClick={() => selectAllSellers(true)}
                  className="text-brand-600 hover:underline disabled:opacity-40 cursor-pointer"
                >
                  Todas
                </button>
                <span className="text-slate-300">·</span>
                <button
                  type="button"
                  disabled={importingOrders}
                  onClick={() => selectAllSellers(false)}
                  className="text-slate-500 hover:underline disabled:opacity-40 cursor-pointer"
                >
                  Ninguna
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {[
                { label: "Jazmín Sánchez", checked: importJazmin, set: setImportJazmin },
                { label: "Diego Bóveda", checked: importDiego, set: setImportDiego },
                { label: "Ludmila Krenz", checked: importLudmila, set: setImportLudmila },
                { label: "Facundo Paz", checked: importFacundo, set: setImportFacundo },
              ].map((seller) => (
                <label
                  key={seller.label}
                  className={cn(
                    "flex items-center gap-2 p-3 rounded-xl border bg-white cursor-pointer transition-all text-xs font-bold",
                    seller.checked
                      ? "border-brand-300 text-slate-900 shadow-sm"
                      : "border-slate-200 text-slate-500 opacity-65"
                  )}
                >
                  <input
                    type="checkbox"
                    checked={seller.checked}
                    disabled={importingOrders}
                    onChange={(e) => seller.set(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 accent-brand-600"
                  />
                  <span>{seller.label}</span>
                </label>
              ))}
            </div>
          </div>
        </div>

        {/* Filters & Payment Methods Row */}
        <div className="bg-slate-50 border border-slate-200/70 p-4 rounded-2xl flex flex-wrap items-center justify-between gap-4 text-xs font-bold text-slate-700">
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={skipENC}
                disabled={importingOrders}
                onChange={(e) => setSkipENC(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 accent-brand-600"
              />
              <span>Omitir ENC</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={skipCAMB}
                disabled={importingOrders}
                onChange={(e) => setSkipCAMB(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 accent-brand-600"
              />
              <span>Omitir CAMB</span>
            </label>
          </div>

          <label className="flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={syncPaymentMethods}
              disabled={importingOrders}
              onChange={(e) => setSyncPaymentMethods(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 accent-brand-600"
            />
            <span>Sincronizar Medios de Pago y Recargos</span>
          </label>
        </div>

        {/* Post-order stages */}
        <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 space-y-3">
          <p className="text-xs font-black uppercase tracking-wider text-slate-700">
            2. Etapas posteriores (independientes entre sí)
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Logistics option */}
            <div className="p-3.5 rounded-xl bg-white border border-slate-200/80 space-y-2.5">
              <label className="flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={syncLogistics}
                  disabled={importingOrders}
                  onChange={(e) => setSyncLogistics(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 accent-brand-600"
                />
                <Truck className="w-4 h-4 text-indigo-600" />
                <span>Conciliar entregas e importes de Logística</span>
              </label>

              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 pl-6">
                <label htmlFor="logistics-period" className="font-semibold">
                  Revisar entregados:
                </label>
                <select
                  id="logistics-period"
                  value={logisticsPeriod}
                  disabled={importingOrders || !syncLogistics}
                  onChange={(e) => setLogisticsPeriod(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700"
                >
                  <option value="3">Últimos 3 días</option>
                  <option value="7">Últimos 7 días</option>
                  <option value="custom">Desde una fecha</option>
                  <option value="full">Todo el historial 2026</option>
                </select>
                {logisticsPeriod === "custom" && (
                  <ErpDateInput
                    type="date"
                    aria-label="Revisar entregados desde"
                    value={logisticsSince}
                    disabled={importingOrders || !syncLogistics}
                    onChange={(e) => setLogisticsSince(e.target.value)}
                    className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
                  />
                )}
              </div>
              <p className="text-[11px] text-slate-500 pl-6 leading-relaxed">
                Siempre revisa pedidos en reparto, cancelaciones pendientes y entregados sin fecha conciliada. Cada 7 días hace una revisión completa automáticamente.
              </p>
            </div>

            {/* Stock option */}
            <div className="p-3.5 rounded-xl bg-white border border-slate-200/80 space-y-2">
              <label className="flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={syncStock}
                  disabled={importingOrders}
                  onChange={(e) => setSyncStock(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 accent-brand-600"
                />
                <Package className="w-4 h-4 text-emerald-600" />
                <span>Actualizar stock físico y recalcular reservas</span>
              </label>
              <p className="text-[11px] text-slate-500 pl-6 leading-relaxed">
                Corre de forma independiente: aunque Logística tenga una incidencia, el stock físico y las reservas igual se actualizan.
              </p>
            </div>
          </div>
        </div>

        {/* Pre-flight summary strip */}
        <div className="rounded-2xl bg-brand-50/60 border border-brand-100 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="text-slate-700 font-medium">
            <span className="font-black text-brand-700">Plan de ejecución: </span>
            {planPreview.length > 0 ? planPreview.join(" → ") : "Ninguna etapa seleccionada."}
          </div>
          <span className="text-[11px] text-slate-500 font-medium">Mantené esta pestaña abierta mientras corre.</span>
        </div>

        {/* Action Button & Stop */}
        <div className="space-y-3 pt-1">
          <div className="flex flex-col sm:flex-row gap-3">
            <Button
              onClick={() => runSync()}
              disabled={
                importingOrders ||
                !anyActionSelected ||
                (syncLogistics && logisticsPeriod === "custom" && !logisticsSince)
              }
              className="flex-1 py-6 text-base font-black rounded-2xl shadow-xl shadow-brand-600/10 bg-brand-600 hover:bg-brand-700 text-white flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {importingOrders ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  {retryingStage ? `Reintentando ${STAGE_LABELS[retryingStage]}...` : "Sincronizando en vivo..."}
                </>
              ) : (
                <>
                  <RefreshCw className="w-5 h-5" />
                  Iniciar sincronización
                </>
              )}
            </Button>

            {importingOrders && (
              <button
                type="button"
                onClick={() => {
                  cancelImportRef.current = true;
                  setImportOrdersLogs((prev) => [...prev, `[${nowArTime()}] ⏳ Solicitando detención...`]);
                }}
                className="px-6 py-4 bg-red-600 hover:bg-red-700 text-white rounded-2xl font-black uppercase tracking-widest text-xs transition-all flex items-center justify-center gap-2 shadow-xl shadow-red-600/20 shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
                Detener
              </button>
            )}
          </div>

          {/* Outcome Banner */}
          {importOrdersSummary && (
            <div
              className={cn(
                "p-4 border rounded-2xl text-xs font-bold space-y-2 shadow-sm",
                summaryStatus === "success"
                  ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                  : summaryStatus === "error"
                  ? "bg-red-50 border-red-200 text-red-900"
                  : "bg-amber-50 border-amber-200 text-amber-900"
              )}
            >
              <div className="flex items-start gap-2.5">
                {summaryStatus === "success" ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <div className="space-y-1.5 flex-1">
                  <p className="leading-relaxed">{importOrdersSummary}</p>

                  {tickets.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <span className="text-[11px] font-semibold opacity-85">
                        Aviso automático registrado para Soporte TI:
                      </span>
                      {tickets.map((t) => (
                        <Link
                          key={t.id}
                          href={`/incidencias/${t.id}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/90 hover:bg-white border border-amber-300 text-amber-900 font-black text-[11px] shadow-xs transition-colors"
                        >
                          {t.code}
                          <ExternalLink className="w-3 h-3" />
                        </Link>
                      ))}
                    </div>
                  )}

                  {alertReportingFailed && (
                    <p className="text-[11px] font-semibold text-red-700">
                      ATENCIÓN: no se pudieron registrar todos los avisos en Soporte TI. Copiá el registro técnico antes de salir.
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Live Pipeline & Structured Results */}
      {hasRun && (
        <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-sm space-y-6">
          {/* Top Status + Timer + Progress Bar */}
          <div className="space-y-4 border-b border-slate-100 pb-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  {importingOrders ? (
                    <Loader2 className="w-4 h-4 text-brand-600 animate-spin" />
                  ) : summaryStatus === "success" ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                  )}
                  <span className="text-xs font-black text-slate-900 uppercase tracking-wider">
                    {currentStepText || (importingOrders ? "Procesando..." : "Finalizado")}
                  </span>
                </div>
                <span className="text-[11px] font-semibold text-slate-500">
                  Seguimiento por etapa en tiempo real
                </span>
              </div>

              <div className="flex items-center gap-2 bg-slate-900 text-white px-4 py-2 rounded-2xl text-xs font-mono font-black shadow-sm self-start sm:self-auto">
                <Clock className="w-3.5 h-3.5 text-brand-400" />
                <span>Tiempo: {formatTimer(elapsedSeconds)}</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-[11px] font-black text-slate-500">
                <span>Progreso global</span>
                <span className="text-brand-600 font-mono">{progressPercent}%</span>
              </div>
              <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden p-0.5 border border-slate-200/50">
                <div
                  className={cn(
                    "h-full rounded-full transition-all duration-300",
                    summaryStatus === "error"
                      ? "bg-red-500"
                      : summaryStatus === "partial" && !importingOrders
                      ? "bg-amber-500"
                      : "bg-gradient-to-r from-brand-600 to-indigo-600"
                  )}
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>

            {/* Key Metrics */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-1">
              <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100">
                <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 block">
                  Nuevos creados
                </span>
                <div className="text-xl font-black text-emerald-600 font-mono mt-0.5">{stats.imported}</div>
              </div>
              <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100">
                <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 block">
                  Act. planillas
                </span>
                <div className="text-xl font-black text-indigo-600 font-mono mt-0.5">{stats.updated}</div>
              </div>
              <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100">
                <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 block">
                  Artículos
                </span>
                <div className="text-xl font-black text-slate-900 font-mono mt-0.5">{stats.items}</div>
              </div>
              <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100">
                <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 block">
                  Act. logística
                </span>
                <div className="text-xl font-black text-brand-600 font-mono mt-0.5">
                  {stats.logisticsUpdated}
                  {stats.deliveryDatesSynced > 0 && (
                    <span className="text-[11px] font-bold text-slate-500 ml-1">
                      +{stats.deliveryDatesSynced} fechas
                    </span>
                  )}
                </div>
              </div>
              <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100 col-span-2 sm:col-span-1">
                <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 block">
                  Stock act.
                </span>
                <div className="text-xl font-black text-slate-800 font-mono mt-0.5">{stats.stockUpdated}</div>
              </div>
            </div>
          </div>

          {/* Stage-by-Stage Pipeline Cards */}
          <div className="space-y-3">
            <h3 className="text-xs font-black text-slate-700 uppercase tracking-wider">Estado por etapa</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {orderedStages.map((stage) => {
                const canRetry =
                  !importingOrders && (stage.status === "error" || stage.status === "warning" || stage.status === "cancelled");
                return (
                  <div
                    key={stage.key}
                    className={cn(
                      "p-4 rounded-2xl border transition-all space-y-2",
                      stage.status === "error"
                        ? "bg-red-50/50 border-red-200"
                        : stage.status === "warning"
                        ? "bg-amber-50/50 border-amber-200"
                        : stage.status === "running"
                        ? "bg-brand-50/40 border-brand-200 ring-1 ring-brand-500/10"
                        : stage.status === "success"
                        ? "bg-emerald-50/30 border-emerald-200/80"
                        : "bg-slate-50/60 border-slate-200/70"
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {stageIcon(stage.key)}
                        <div className="min-w-0">
                          <div className="text-xs font-black text-slate-900 truncate">{stage.title}</div>
                          <div className="text-[11px] text-slate-500 truncate">{stage.subtitle}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {stage.durationSec != null && (
                          <span className="text-[10px] font-mono font-bold text-slate-500">{stage.durationSec}s</span>
                        )}
                        {stageStatusBadge(stage.status)}
                      </div>
                    </div>

                    <p className="text-xs font-medium text-slate-700">{stage.detail}</p>

                    {stage.error && (
                      <div className="text-[11px] font-semibold text-red-700 bg-white/80 border border-red-200 rounded-xl px-3 py-2">
                        {stage.error}
                      </div>
                    )}

                    {/* Per-sheet breakdown inside Stage 2 */}
                    {stage.key === "sheets" && sheetProgress.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        {sheetProgress.map((sp) => (
                          <div
                            key={sp.name}
                            className="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-white/90 border border-slate-200/70 rounded-xl px-2.5 py-1.5"
                          >
                            <span className="font-bold text-slate-800">{sp.name}</span>
                            <span className="text-slate-600 font-mono">
                              {sp.note
                                ? sp.note
                                : `${sp.processedRows}/${sp.totalRows} · ${sp.imported} nuevos · ${sp.updated} act.${sp.durationSec != null ? ` · ${sp.durationSec}s` : ""}`}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {canRetry && (
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() => runSync(stage.key)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-xs font-bold text-slate-800 shadow-xs cursor-pointer transition-colors"
                        >
                          <RotateCcw className="w-3.5 h-3.5 text-brand-600" />
                          Reintentar solo esta etapa
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Structured Results Tabs */}
          <div className="space-y-3 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex p-1 rounded-2xl bg-slate-100 border border-slate-200/70 gap-1">
                <button
                  type="button"
                  onClick={() => setActiveTab("issues")}
                  className={cn(
                    "px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer",
                    activeTab === "issues"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  <AlertTriangle className={cn("w-3.5 h-3.5", issues.length > 0 ? "text-amber-600" : "text-slate-400")} />
                  Incidencias y avisos
                  <span
                    className={cn(
                      "px-1.5 py-0.5 rounded-full text-[10px] font-black",
                      issues.length > 0 ? "bg-amber-100 text-amber-800" : "bg-slate-200 text-slate-600"
                    )}
                  >
                    {issues.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("changes")}
                  className={cn(
                    "px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer",
                    activeTab === "changes"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-indigo-600" />
                  Cambios aplicados
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-indigo-100 text-indigo-800">
                    {orderChanges.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("console")}
                  className={cn(
                    "px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer",
                    activeTab === "console"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  <Terminal className="w-3.5 h-3.5 text-slate-500" />
                  Registro técnico
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-slate-200 text-slate-700">
                    {importOrdersLogs.length}
                  </span>
                </button>
              </div>
            </div>

            {/* Tab 1: Issues */}
            {activeTab === "issues" && (
              <div className="space-y-2.5">
                {issues.length === 0 ? (
                  <div className="p-6 rounded-2xl bg-emerald-50/50 border border-emerald-200/70 text-center space-y-1">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 mx-auto" />
                    <p className="text-xs font-bold text-emerald-900">No se detectaron incidencias ni advertencias.</p>
                    <p className="text-[11px] text-emerald-700">Todas las etapas ejecutadas finalizaron limpiamente.</p>
                  </div>
                ) : (
                  issues.map((issue) => (
                    <div
                      key={issue.id}
                      className={cn(
                        "p-3.5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs",
                        issue.severity === "error"
                          ? "bg-red-50/70 border-red-200 text-red-900"
                          : "bg-amber-50/70 border-amber-200 text-amber-900"
                      )}
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-black bg-white/80 border border-current/20">
                            {issue.stageLabel}
                          </span>
                          {issue.code && (
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-black bg-slate-900 text-white">
                              {issue.code}
                            </span>
                          )}
                        </div>
                        <p className="font-semibold leading-relaxed">{issue.message}</p>
                      </div>
                      {!importingOrders && (
                        <button
                          type="button"
                          onClick={() => runSync(issue.stage)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-slate-300 text-[11px] font-bold text-slate-800 hover:bg-slate-50 shrink-0 self-start sm:self-center cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3 text-brand-600" />
                          Reintentar etapa
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Tab 2: Applied Changes */}
            {activeTab === "changes" && (
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={changeSearch}
                      onChange={(e) => setChangeSearch(e.target.value)}
                      placeholder="Buscar por código de pedido o campo modificado (ej. JS27603, estado, descuento)..."
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                    />
                  </div>
                  <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-xs font-bold shrink-0">
                    {(["all", "Planillas", "Logística"] as const).map((src) => (
                      <button
                        key={src}
                        type="button"
                        onClick={() => setChangeSourceFilter(src)}
                        className={cn(
                          "px-3 py-1.5 rounded-lg transition-colors cursor-pointer",
                          changeSourceFilter === src ? "bg-white text-slate-900 shadow-xs" : "text-slate-500 hover:text-slate-800"
                        )}
                      >
                        {src === "all" ? "Todos" : src}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredChanges.length === 0 ? (
                  <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200/70 text-center text-xs text-slate-500 font-medium">
                    {orderChanges.length === 0
                      ? "Todavía no hubo cambios registrados en pedidos durante esta ejecución."
                      : "Ningún cambio coincide con el filtro ingresado."}
                  </div>
                ) : (
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 rounded-2xl border border-slate-200/80">
                    {filteredChanges.map((item, idx) => (
                      <div key={`${item.code}-${item.source}-${idx}`} className="p-3 hover:bg-slate-50/70 flex flex-col sm:flex-row sm:items-center gap-2">
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="px-2 py-0.5 rounded-lg bg-slate-900 text-white font-mono text-[11px] font-black">
                            {item.code}
                          </span>
                          <span
                            className={cn(
                              "px-2 py-0.5 rounded-lg text-[10px] font-bold border",
                              item.category === "Logística"
                                ? "bg-indigo-50 text-indigo-700 border-indigo-200"
                                : "bg-slate-100 text-slate-700 border-slate-200"
                            )}
                          >
                            {item.source}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {item.changes.map((chg, cIdx) => (
                            <span
                              key={cIdx}
                              className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-900 border border-emerald-200/70 text-[11px] font-medium"
                            >
                              {chg}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Tab 3: Technical Console */}
            {activeTab === "console" && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-500">
                    Eventos técnicos con hora de Argentina (24h)
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={handleCopyLogs}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-brand-600 hover:text-brand-700 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      {copiedLogs ? "¡Copiado!" : "Copiar registro"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportOrdersLogs([])}
                      className="text-[11px] font-bold text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      Limpiar
                    </button>
                  </div>
                </div>
                <div className="bg-slate-950 text-emerald-400 font-mono text-[11px] p-4 rounded-2xl max-h-72 overflow-y-auto space-y-1.5 shadow-inner leading-relaxed border border-slate-800">
                  {importOrdersLogs.length === 0 ? (
                    <div className="text-slate-500">Sin eventos en consola.</div>
                  ) : (
                    importOrdersLogs.map((log, lIdx) => (
                      <div key={lIdx} className="font-mono break-words">
                        {log}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
