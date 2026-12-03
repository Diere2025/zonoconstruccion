"use client";
import {isImportWarning} from '@/lib/importAlerts';
import ErpDateInput from '@/components/ui/ErpDateInput';

import { cuotaSimpleInstallments, isRetiredPaymentMethod } from "@/lib/cuotaSimple";

import { createAdaptiveImportBatch } from "@/lib/adaptiveImportBatch";

import React, { useState, useRef, useEffect } from "react";
import { Button } from "@/components/ui/Button";
import { 
  Loader2, 
  RefreshCw, 
  X, 
  CheckCircle2, 
  Clock, 
  Database, 
  FileSpreadsheet, 
  ShieldCheck, 
  AlertCircle,
  TrendingUp,
  Package,
  Layers,
  ArrowRight
} from "lucide-react";
import { cn } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import { isHistoricalImportDate, activeOrderCodes, hasActiveOrder, mapWithConcurrency, oncePerKey, syncOutcome , consecutiveOrderCodes, addSheetAmounts } from "@/lib/orderSync";

export default function ImportarPedidosPage() {
  // Import Orders Selection State
  const [importingOrders, setImportingOrders] = useState(false);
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
  const [logisticsPeriod, setLogisticsPeriod] = useState('3');
  const [logisticsSince, setLogisticsSince] = useState('');
  const [summaryStatus, setSummaryStatus] = useState<'success' | 'partial' | 'cancelled' | 'error'>('success');
  const [showRules, setShowRules] = useState(false);
  
  // Real-Time Progress & Time Tracking
  const [progressPercent, setProgressPercent] = useState(0);
  const [currentStepText, setCurrentStepText] = useState("");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [stats, setStats] = useState({
    imported: 0,
    updated: 0,
    items: 0,
    sheetsCompleted: 0,
    totalSheets: 0
  });

  const [importOrdersLogs, setImportOrdersLogs] = useState<string[]>([]);
  const [importOrdersSummary, setImportOrdersSummary] = useState<string | null>(null);
  const cancelImportRef = useRef(false);
  const timerRef = useRef<any>(null);

  // Clean timer on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  const sanitizeErrorMessage = (err: any): string => {
    if (!err) return "Error desconocido";
    let message = typeof err === "string" ? err : err?.message || String(err);
    try {
      if (message.startsWith('{') && message.endsWith('}')) {
        const parsed = JSON.parse(message);
        if (parsed.error) message = parsed.error;
      }
    } catch (_) {}
    if (message.includes("<!DOCTYPE") || message.includes("<html") || message.includes("Error 1027") || message.includes("Error 1101") || (message.includes("Cloudflare") && message.includes("Timeout"))) {
      return "Error de conexión con la base de datos Supabase (Cloudflare / Tiempo de espera agotado). Por favor reintenta en unos instantes.";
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
    let clean = val.toString().trim().replace(/[^0-9.,-]/g, '');
    if (!clean) return 0;
    
    const hasComma = clean.includes(',');
    const hasDot = clean.includes('.');
    
    if (hasComma && hasDot) {
      clean = clean.replace(/\./g, '').replace(/,/g, '.');
    } else if (hasComma) {
      clean = clean.replace(/,/g, '.');
    } else if (hasDot) {
      clean = clean.replace(/\./g, '');
    }
    
    const parsed = parseFloat(clean);
    return isNaN(parsed) ? 0 : parsed;
  };

  const parseCSV = (csvText: string) => {
    const result: string[][] = [];
    let currentWord = '';
    let inQuotes = false;
    let currentRow: string[] = [];
    
    const text = csvText.replace(/\r\n/g, '\n');
    const firstLine = text.split('\n')[0] || '';
    const delimiter = firstLine.includes(';') ? ';' : ',';
    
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
          currentWord = '';
        } else if (char === '\n') {
          currentRow.push(currentWord.trim());
          if (currentRow.length > 1 || currentRow[0] !== '') {
            result.push(currentRow);
          }
          currentRow = [];
          currentWord = '';
        } else {
          currentWord += char;
        }
      }
    }
    
    currentRow.push(currentWord.trim());
    if (currentRow.length > 1 || currentRow[0] !== '') {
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
      
      const isConsecutive = consecutiveOrderCodes(code1,code2);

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
        
        const subtotal1 = parseSpanishNumber(prevRow[28]);
        const subtotal2 = parseSpanishNumber(currentRow[28]);
        prevRow[28] = addSheetAmounts(subtotal1,subtotal2);
        
        const freight1 = parseSpanishNumber(prevRow[27]);
        const freight2 = parseSpanishNumber(currentRow[27]);
        prevRow[27] = addSheetAmounts(freight1,freight2);

        const surcharge1 = parseSpanishNumber(prevRow[25]);
        const surcharge2 = parseSpanishNumber(currentRow[25]);
        prevRow[25] = addSheetAmounts(surcharge1,surcharge2);

        const abonado1 = parseSpanishNumber(prevRow[24]);
        const abonado2 = parseSpanishNumber(currentRow[24]);
        prevRow[24] = addSheetAmounts(abonado1,abonado2);

        const pending1 = parseSpanishNumber(prevRow[29]);
        const pending2 = parseSpanishNumber(currentRow[29]);
        prevRow[29] = addSheetAmounts(pending1,pending2);

        // Concatenate products
        let emptyIdx = 30;
        while ((prevRow[emptyIdx] || "").trim() !== "" && (prevRow[emptyIdx] || "").trim() !== "0") {
          emptyIdx += 4;
        }

        for (let pIdx = 30; pIdx < currentRow.length; pIdx += 4) {
          const prodName = (currentRow[pIdx] || "").trim();
          const prodQty = (currentRow[pIdx+1] || "").trim();
          const prodPrice = (currentRow[pIdx+2] || "").trim();
          const prodSubt = (currentRow[pIdx+3] || "").trim();

          if (prodName && prodName !== "0" && prodName.toLowerCase() !== "descuento") {
            prevRow[emptyIdx] = prodName;
            prevRow[emptyIdx+1] = prodQty;
            prevRow[emptyIdx+2] = prodPrice;
            prevRow[emptyIdx+3] = prodSubt;
            emptyIdx += 4;
          }
        }
      } else {
        merged.push(currentRow);
      }
    }
    return merged;
  };

  // Main Import Process with Live Progress
  const handleImportOrders = async () => {
    if (![importJazmin, importDiego, importLudmila, importFacundo, importCentral].some(Boolean)) {
      setSummaryStatus('error');
      setImportOrdersSummary('Seleccioná al menos una planilla para sincronizar.');
      return;
    }
    setImportingOrders(true);
    setImportOrdersLogs([]);
    setImportOrdersSummary(null);
    setProgressPercent(5);
    setCurrentStepText("Iniciando conexión...");
    setElapsedSeconds(0);
    cancelImportRef.current = false;
    
    setStats({
      imported: 0,
      updated: 0,
      items: 0,
      sheetsCompleted: 0,
      totalSheets: 0
    });

    const importRunId=crypto.randomUUID();
    const pendingAlerts:string[]=[];
    const alertTickets=new Map<string,string>();
    let alertFailures=0;
    const startTime = Date.now();
    timerRef.current = setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startTime) / 1000));
    }, 1000);

    const addLog = (msg: string,report=true) => {
      if(report&&isImportWarning(msg))pendingAlerts.push(msg);
      setImportOrdersLogs(prev => [...prev, `[${new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', second: '2-digit',hour12:false,timeZone:'America/Argentina/Buenos_Aires' })}] ${msg}`]);
    };

    let problemCount = 0;
    const failedCodes = new Set<string>();
    const readSheet = oncePerKey(async (url: string) => {
      const response = await fetch(`/api/admin/fetch-sheet?url=${encodeURIComponent(url)}`, { cache: 'no-store' });
      if (!response.ok) throw new Error(`Error al descargar planilla (HTTP ${response.status})`);
      return mergeContiguousSheetRows(parseCSV(await response.text()));
    });

    try {
      const {data:{session}}=await supabase.auth.getSession();
      const importHeaders:Record<string,string>={'Content-Type':'application/json',...(session?.access_token?{Authorization:'Bearer '+session.access_token}:{})};
      const receiveAlerts=(data:any)=>{for(const t of data.supportAlerts?.tickets||[])alertTickets.set(t.id,String(t.number));alertFailures+=data.supportAlerts?.failed||0;};
      addLog("🚀 Iniciando importación y sincronización de planillas...");

      // 1. Sincronizar Medios de Pago
      if (syncPaymentMethods) {
        setCurrentStepText("Sincronizando medios de pago...");
        setProgressPercent(10);
        try {
          const pmRes = await fetch("/api/admin/fetch-sheet?id=1nz545_xNUgdI2LMAGIDCjh6Qs8-vUDHdynzj7jU2wm0&gid=1294713859", { cache: 'no-store' });
          if (!pmRes.ok) throw new Error(`HTTP ${pmRes.status}`);
          if (pmRes.ok) {
            const pmCsv = await pmRes.text();
            const pmRows = parseCSV(pmCsv);
            const { data: currentPms } = await supabase.from('payment_methods').select('*');
            const existingPms = currentPms || [];
            
            for (const row of pmRows) {
              if (row.length < 2) continue;
              let name = row[0].trim();
              const surchargeStr = row[1].trim();
              if (!name) continue;
              const floatVal = parseFloat(surchargeStr.replace(',', '.'));
              if (isNaN(floatVal)) continue;
              const surchargePercentage = floatVal <= 1 ? (Math.round(floatVal * 1000) / 10) : floatVal;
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
              
              const existing = existingPms.find(pm => 
                pm.name.toLowerCase() === name.toLowerCase() ||
                (pwMatch && pm.name.toLowerCase().includes(`payway${installments}`)) ||
                (pwMatch && pm.name.toLowerCase().includes(`payway (${installments}`))
              );
              if (existing) {
                if (existing.surcharge_percentage !== surchargePercentage || existing.installments !== installments) {
                  const { error } = await supabase.from('payment_methods').update({ surcharge_percentage: surchargePercentage, installments }).eq('id', existing.id);
                  if (error) throw error;
                }
              } else {
                const { error } = await supabase.from('payment_methods').insert({ name, surcharge_percentage: surchargePercentage, installments, is_active: !isRetiredPaymentMethod(name), is_default: false });
                if (error) throw error;
              }
            }
            addLog("💳 Medios de pago y recargos sincronizados.");
          }
        } catch (errPm: any) {
          problemCount++;
          addLog(`⚠️ Medios de pago: ${errPm.message}`);
        }
      }

      // 2. Cargar Datos Maestros y Pedidos Existentes
      setCurrentStepText("Cargando catálogo y pedidos existentes...");
      setProgressPercent(18);
      
      let masterPayload: any = null;
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const res = await fetch("/api/admin/import-master-data?scope=orders");
          if (res.ok) {
            masterPayload = await res.json();
            break;
          }
        } catch (e) {
          if (attempt < 3) await new Promise((r) => setTimeout(r, 1500));
        }
      }

      if (!masterPayload) {
        throw new Error("No se pudieron cargar los datos maestros de la base de datos.");
      }

      const serverOrders = masterPayload.orders || [];
      const activeCodes = activeOrderCodes(serverOrders);
      addLog(`📥 Índice cargado: ${serverOrders.length} pedidos activos desde el 01/01/2026.`);

      const defaultJazminSellerId = "13430e05-b61a-4a3f-9fc3-152d377c4b0c";
      const defaultDiegoSellerId = "381df0d1-183f-4ccb-aaf2-8147c76159a9";
      const defaultLudmilaSellerId = "54b2d319-8f6f-47ff-b794-b7731978410a";
      const defaultFacundoSellerId = "3820a0fe-bb0a-4a84-ad85-79e49868cad7";

      const sheets = [
        {
          name: "Jazmín Sánchez",
          url: "https://docs.google.com/spreadsheets/d/16DPcJEdrTMYvNSaUKQo9ODKClqe1VHLlKOX6O_sELRw/gviz/tq?tqx=out:csv&gid=1414092286",
          defaultSellerId: defaultJazminSellerId,
          defaultChannel: "web_organica",
          isCentralSheet: false,
          isAquafortSheet: false,
          enabled: importJazmin
        },
        {
          name: "Diego Bóveda",
          url: "https://docs.google.com/spreadsheets/d/1ccs1yPtwSSUf6dcA5XpxhpvPaWmHfJ0zsCfyJvEBvtg/gviz/tq?tqx=out:csv&gid=1414092286",
          defaultSellerId: defaultDiegoSellerId,
          defaultChannel: "mostrador_minorista",
          isCentralSheet: false,
          isAquafortSheet: false,
          enabled: importDiego
        },
        {
          name: "Ludmila Krenz",
          url: "https://docs.google.com/spreadsheets/d/1tp10RNH7z5VpWL9eVmofpOVrB2HzEpfbSEc1ngKO9_8/gviz/tq?tqx=out:csv&gid=1414092286",
          defaultSellerId: defaultLudmilaSellerId,
          defaultChannel: "mostrador_minorista",
          isCentralSheet: false,
          isAquafortSheet: false,
          enabled: importLudmila
        },
        {
          name: "Facundo Paz",
          url: "https://docs.google.com/spreadsheets/d/1c0iswWt2GAv8NhXfNgIlaOul9wanpZHaeMFeN2Pr0ns/gviz/tq?tqx=out:csv",
          defaultSellerId: defaultFacundoSellerId,
          defaultChannel: "mostrador_minorista",
          isCentralSheet: false,
          isAquafortSheet: false,
          enabled: importFacundo
        },
        {
          name: "Central/Ruteo",
          url: "https://docs.google.com/spreadsheets/d/1nz545_xNUgdI2LMAGIDCjh6Qs8-vUDHdynzj7jU2wm0/gviz/tq?tqx=out:csv&gid=786380854",
          defaultSellerId: defaultDiegoSellerId,
          defaultChannel: "mostrador_minorista",
          isCentralSheet: true,
          isAquafortSheet: false,
          enabled: importCentral
        }
      ].filter(s => s.enabled);

      if (sheets.length === 0) {
        addLog("⚠️ No se seleccionó ninguna planilla. Operación cancelada.");
        setImportOrdersSummary("Por favor seleccioná al menos una planilla para importar.");
        setImportingOrders(false);
        if (timerRef.current) clearInterval(timerRef.current);
        return;
      }

      setStats(prev => ({ ...prev, totalSheets: sheets.length }));
      setCurrentStepText("Descargando planillas...");
      addLog(`📥 Descargando ${sheets.length} planilla(s), hasta 3 al mismo tiempo...`);
      const downloadStartedAt = Date.now();
      // Read concurrently; apply orders sequentially to preserve seller/Central precedence.
      const downloadedSheets = await mapWithConcurrency(sheets, 3, async sheet => {
        if (cancelImportRef.current) return [];
        return readSheet(sheet.url);
      });
      if (cancelImportRef.current) {
        addLog("⏹️ Descarga detenida. No se iniciarán nuevos lotes.");
      } else {
        addLog(`📥 Planillas descargadas en ${((Date.now() - downloadStartedAt) / 1000).toFixed(1)}s.`);
      }

      let totalImported = 0;
      let totalUpdated = 0;
      let totalItemsImported = 0;
      let sheetsDone = 0;

      for (let sIdx = 0; sIdx < sheets.length; sIdx++) {
        if (cancelImportRef.current) break;

        const sheet = sheets[sIdx];
        const stepBase = 20 + Math.round((sIdx / sheets.length) * 60);
        setProgressPercent(stepBase);
        setCurrentStepText(`Planilla ${sIdx + 1}/${sheets.length}: ${sheet.name}...`);

        const rows = downloadedSheets[sIdx];
        if (cancelImportRef.current) break;

        const targetRows = rows.filter((row, idx) => {
          if (idx === 0 || isHistoricalImportDate(row[3])) return false;
          const orderCode = (row[1] || "").trim();
          if (!orderCode) return false;
          if (skipENC && orderCode.toUpperCase().startsWith('ENC')) return false;
          if (skipCAMB && orderCode.toUpperCase().startsWith('CAMB')) return false;

          if (sheet.isCentralSheet) {

            const status = (row[0] || "").trim().toLowerCase();
            const isCompleted = status === "entregado" || status === "cancelado" || status === "anulado" || status === "pasado";
            if (isCompleted) {
              const hasActiveDbOrder = hasActiveOrder(orderCode, activeCodes);
              if (!hasActiveDbOrder) return false;
            }
            return true;
          } else {
            const estado = (row[0] || "").trim().toLowerCase();
            if (estado === "no esta" || estado === "no está") return true;
            const hasActiveDbOrder = hasActiveOrder(orderCode, activeCodes);
            return hasActiveDbOrder;
          }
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

            let importRes: any = null;
            for (let retry = 1; retry <= 4; retry++) {
              if (cancelImportRef.current) break;
              if (retry > 1) batchRetried = true;
              try {
                importRes = await fetch("/api/admin/import-sheet", {
                  method: "POST",
                  headers: importHeaders,
                  body: JSON.stringify({
                    sourceName:sheet.name,sourceUrl:sheet.url,importRunId,
                    sheetName: `${sheet.name} (Lote ${chunkIdx + 1}, ${chunkRows.length} pedidos)`,
                    rows: chunkRows,
                    skipENC,
                    skipCAMB,
                    syncPaymentMethods,
                    defaultSellerId: sheet.defaultSellerId,
                    defaultChannel: sheet.defaultChannel,
                    isCentralSheet: sheet.isCentralSheet
                  })
                });
                if (importRes && importRes.ok) break;
                // Splitting a timed-out database query helps; repeating it four
                // times only adds minutes before the individual fallback.
                const errorBody = await importRes.clone().text().catch(() => '');
                if (/statement timeout|57014/i.test(errorBody)) break;
                if (retry < 4) {
                  const delay = retry * 2000;
                  addLog(`⏳ Reintentando lote ${chunkIdx + 1} de ${sheet.name} (intento ${retry + 1}/4 en ${delay/1000}s)...`);
                  await new Promise(r => setTimeout(r, delay));
                }
              } catch (e: any) {
                if (retry < 4) {
                  const delay = retry * 2000;
                  addLog(`⏳ Reintentando lote ${chunkIdx + 1} de ${sheet.name} por microcorte (intento ${retry + 1}/4 en ${delay/1000}s)...`);
                  await new Promise(r => setTimeout(r, delay));
                }
              }
            }

            if (cancelImportRef.current && (!importRes || !importRes.ok)) break;

            if (!importRes || !importRes.ok) {
              const errText = await importRes?.text().catch(() => "") || "Error de red";
              addLog(`⚠️ Lote ${chunkIdx + 1} no pudo completarse en bloque (${sanitizeErrorMessage(errText)}). Procesando pedidos individualmente para no detener la importación...`);

              for (const singleRow of chunkRows) {
                if (cancelImportRef.current) break;
                const singleCode = (singleRow[1] || '').trim();
                try {
                  const singleRes = await fetch("/api/admin/import-sheet", {
                    method: "POST",
                    headers: importHeaders,
                    body: JSON.stringify({
                      sourceName:sheet.name,sourceUrl:sheet.url,importRunId,
                    sheetName: `${sheet.name} (Unitario ${singleCode || 'pedido'})`,
                      rows: [singleRow],
                      skipENC,
                      skipCAMB,
                      syncPaymentMethods,
                      defaultSellerId: sheet.defaultSellerId,
                      defaultChannel: sheet.defaultChannel,
                      isCentralSheet: sheet.isCentralSheet
                    })
                  });

                  if (singleRes.ok) {
                    const singleData = await singleRes.json();
                    receiveAlerts(singleData);
                    for (const warning of singleData.warnings || []) {
                      problemCount++;
                      addLog(`⚠️ ${warning}`,false);
                    }
                    totalImported += singleData.totalImported || 0;
                    totalUpdated += singleData.totalUpdated || 0;
                    for (const update of singleData.updatedOrders || []) addLog(`  ↳ ${update.code}: ${update.changes.join(', ')}.`);
                    totalItemsImported += singleData.totalItemsImported || 0;
                    addLog(`  ↳ ✅ Pedido ${singleCode}: procesado con éxito en modo unitario.`);
                  } else {
                    failedCodes.add(singleCode);
                    const singleErr = await singleRes.text().catch(() => "");
                    addLog(`  ↳ ⚠️ Pedido ${singleCode}: no se pudo procesar (${sanitizeErrorMessage(singleErr)}). Queda pendiente para reimportar.`);
                  }
                } catch (errSingle: any) {
                  failedCodes.add(singleCode);
                  addLog(`  ↳ ⚠️ Pedido ${singleCode}: microcorte (${errSingle.message}). Queda pendiente para reimportar.`);
                }
              }

              setStats({
                imported: totalImported,
                updated: totalUpdated,
                items: totalItemsImported,
                sheetsCompleted: sheetsDone,
                totalSheets: sheets.length
              });
              processedRows += chunkRows.length;
              chunkIdx++;
              const nextSize = batching.observe(Date.now() - startProc, true, chunkRows.length);
              if (nextSize !== previousSize) addLog(`  ↳ Próximo lote: ${nextSize} pedidos, por incidencias en el anterior.`);
              setProgressPercent(stepBase + Math.round((processedRows / targetRows.length) * (60 / sheets.length)));
              continue;
            }

            const importData = await importRes.json();
            receiveAlerts(importData);
            for (const warning of importData.warnings || []) {
              problemCount++;
              addLog(`⚠️ ${warning}`,false);
            }
            totalImported += importData.totalImported || 0;
            totalUpdated += importData.totalUpdated || 0;
            for (const update of importData.updatedOrders || []) addLog(`  ↳ ${update.code}: ${update.changes.join(', ')}.`);
            totalItemsImported += importData.totalItemsImported || 0;

            const duration = ((Date.now() - startProc) / 1000).toFixed(1);
            if (importData.metrics) addLog(`  ↳ Carga ${((importData.metrics.loadMs || 0) / 1000).toFixed(1)}s; procesamiento ${((importData.metrics.processMs || 0) / 1000).toFixed(1)}s.`);
            processedRows += chunkRows.length;
            chunkIdx++;
            addLog(`  ↳ Lote ${chunkIdx}: ${chunkRows.length} pedidos; ${importData.totalImported || 0} nuevos, ${importData.totalUpdated || 0} actualizados (${duration}s). Avance: ${processedRows}/${targetRows.length}.`);
            const nextSize = batching.observe(Date.now() - startProc, batchRetried || (importData.warnings || []).length > 0, chunkRows.length);
            if (nextSize !== previousSize) addLog(`  ↳ Próximo lote: ${nextSize} pedidos, según el tiempo y resultado del anterior.`);

            setStats({
              imported: totalImported,
              updated: totalUpdated,
              items: totalItemsImported,
              sheetsCompleted: sheetsDone,
              totalSheets: sheets.length
            });
            setProgressPercent(stepBase + Math.round((processedRows / targetRows.length) * (60 / sheets.length)));
          }
        } else {
          addLog(`ℹ️ ${sheet.name}: Sin pedidos nuevos para procesar.`);
        }

        if (cancelImportRef.current) break;
        sheetsDone++;
        setStats({
          imported: totalImported,
          updated: totalUpdated,
          items: totalItemsImported,
          sheetsCompleted: sheetsDone,
          totalSheets: sheets.length
        });
      }

      // 3. Sincronización de Entregas de Logística
      if (!cancelImportRef.current && syncLogistics) {
        setProgressPercent(88);
        setCurrentStepText("Conciliando pedidos con Logística...");
        addLog("🚚 Comparando estados, importes, medios de pago y artículos con Logística (Entregando/Entregado)...");
        
        try {
          const logisticsRunId = crypto.randomUUID();
          if (logisticsPeriod === 'custom' && !logisticsSince) throw new Error('Seleccioná una fecha desde para revisar Logística.');
          let reviewOptions: any = { reviewMode: logisticsPeriod === 'full' ? 'full' : 'recent', reviewDays: logisticsPeriod === '7' ? 7 : 3,
            ...(logisticsPeriod === 'custom' ? { reviewSince: logisticsSince } : {}) };
          let cursor = 0;
          let done = false;
          let totalSynced = 0;
          let totalSkipped = 0;
          let logisticsBatches = 0;
          let logisticsServerMs = 0;
          let reusedSourceBatches = 0;
          let totalDeliveryDatesSynced = 0;

          while (!done && !cancelImportRef.current) {
            const logiRes = await fetch("/api/admin/audit-deliveries", {
              method: "POST",
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ cursor, batchSize: 250, syncRunId: logisticsRunId, ...reviewOptions })
            });
            const logiData = await logiRes.json();
            if (!logiRes.ok || logiData.success === false) throw new Error(logiData.error || `HTTP ${logiRes.status}`);
            if (cursor === 0 && logiData.review) {
              reviewOptions = { reviewMode: logiData.review.mode === 'full' ? 'full' : 'resolved-recent', reviewSince: logiData.review.since, reviewOrderCodes: logiData.reviewOrderCodes };
              addLog(logiData.review.mode === 'full'
                ? `📅 Revisión completa${logiData.review.weeklyDue && logisticsPeriod !== 'full' ? ' por control semanal pendiente' : ''}: ${logiData.totalOrders} pedidos.`
                : `📅 Revisión desde ${logiData.review.since}: ${logiData.totalOrders} pedidos; ${logiData.excludedHistoricalOrdersCount || 0} entregados históricos excluidos. Incluye pendientes de estado o fecha.`);
            }
            if (logiData.fullReviewRecorded) addLog('📅 Revisión completa registrada correctamente para el control semanal.');

            totalSynced += logiData.syncedOrdersCount || 0;
            totalDeliveryDatesSynced += logiData.syncedDeliveryDatesCount || 0;
            if (logiData.metrics?.reusedSources) reusedSourceBatches++;
            totalSkipped += logiData.skippedOrdersCount || 0;
            logisticsBatches++;
            logisticsServerMs += logiData.metrics?.totalMs || 0;
            done = logiData.done !== false;
            cursor = logiData.nextCursor ?? cursor;
            addLog(`  ↳ Logística: carga ${((logiData.metrics?.loadMs || 0) / 1000).toFixed(1)}s, comparación ${((logiData.metrics?.planMs || 0) / 1000).toFixed(1)}s, escritura ${((logiData.metrics?.applyMs || 0) / 1000).toFixed(1)}s${logiData.metrics?.reusedSources ? "; lecturas reutilizadas" : ""}.`);
          }

          if (!cancelImportRef.current) {
            addLog(`✅ Logística: ${totalSynced} pedidos actualizados, ${totalDeliveryDatesSynced} fechas reales y ${totalSkipped} sin cambios (${(logisticsServerMs / 1000).toFixed(1)}s en ${logisticsBatches} lote${logisticsBatches === 1 ? '' : 's'}).`);

            addLog(`  ↳ Lecturas reutilizadas en ${reusedSourceBatches}/${logisticsBatches} lotes de logística.`);
          }
        } catch (syncErr: any) {
          problemCount++;
          addLog(`⚠️ Logística: ${syncErr.message}`);
        }
      }

      // 4. Sincronización de Stock (desacoplada de Logística para que corra aunque Logística tenga incidencias o esté desactivada)
      if (!cancelImportRef.current) {
        if (syncStock) {
          setProgressPercent(95);
          setCurrentStepText("Sincronizando stock físico y reservas...");
          try {
            const stockRes = await fetch("/api/admin/sync-stock", { method: "POST" });
            const stockData = await stockRes.json();
            if (!stockRes.ok || stockData.success === false) {
              problemCount++;
              addLog(`⚠️ Stock: ${stockData.error || `HTTP ${stockRes.status}`}`);
            } else {
              addLog(`📦 Stock sincronizado: ${stockData.updatedCount || 0} productos actualizados.`);
            }
          } catch (stockErr: any) {
            problemCount++;
            addLog(`⚠️ Stock: ${sanitizeErrorMessage(stockErr)}`);
          }
        } else {
          addLog("📦 Stock: omitido por configuración.");
        }
      }

      const outcome = syncOutcome(cancelImportRef.current, problemCount + failedCodes.size);
      setSummaryStatus(outcome);
      if (outcome !== 'cancelled') setProgressPercent(100);
      const outcomeLabel = outcome === 'cancelled' ? 'Sincronización detenida' : outcome === 'partial' ? 'Sincronización con incidencias' : 'Sincronización completada';
      setCurrentStepText(outcomeLabel);
      
      const totalTime = ((Date.now() - startTime) / 1000).toFixed(1);
      setImportOrdersSummary(`${outcomeLabel} en ${totalTime}s. Nuevos: ${totalImported}; actualizaciones: ${totalUpdated}; artículos: ${totalItemsImported}. ${failedCodes.size ? `Pedidos fallidos: ${[...failedCodes].join(', ')}. ` : ''}${problemCount ? `Etapas con incidencias: ${problemCount}. ` : ''}${outcome === 'cancelled' ? 'Se conservaron los cambios ya procesados.' : ''}`);
      addLog(`🏁 ${outcomeLabel} (${totalTime}s).`);

    } catch (err: any) {
      setSummaryStatus('error');
      setCurrentStepText('Sincronización interrumpida por un error');
      console.error("Error importando pedidos:", err);
      const cleanMsg = sanitizeErrorMessage(err);
      addLog(`❌ Error: ${cleanMsg}`);
      setImportOrdersSummary(`Error: ${cleanMsg}`);
    } finally {
      try {
        if(pendingAlerts.length){const {data:{session}}=await supabase.auth.getSession();
          for(let i=0;i<pendingAlerts.length;i+=30){const response=await fetch('/api/admin/import-alerts',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+(session?.access_token||'')},body:JSON.stringify({context:{source:'Sincronización de planillas',runId:importRunId,codes:[...failedCodes]},warnings:pendingAlerts.slice(i,i+30)})});const result=await response.json();for(const t of result.tickets||[])alertTickets.set(t.id,String(t.number));if(!response.ok||result.failed)alertFailures+=result.failed||1;}}
      }catch{alertFailures++;}
      if(alertTickets.size){const refs=[...alertTickets.values()].map(n=>'INC-'+n.padStart(6,'0')).join(', ');addLog('🎫 Revisión de Soporte TI: '+refs,false);setImportOrdersSummary(previous=>(previous||'')+' Revisión TI: '+refs+'.');}
      if(alertFailures){setSummaryStatus('partial');setImportOrdersSummary(previous=>(previous||'')+' ATENCIÓN: no se pudieron registrar todos los avisos en TI. Conservá el registro y reintentá el reporte.');addLog('❌ No se pudieron registrar todos los avisos en Soporte TI. Conservá el registro.',false);}
      if (timerRef.current) clearInterval(timerRef.current);
      setImportingOrders(false);
    }
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-12">
      {/* Header */}
      <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <div className="p-2.5 bg-brand-50 text-brand-600 rounded-2xl">
              <FileSpreadsheet className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-black text-slate-900 tracking-tight">
                  Sincronizar con Planillas
                </h1>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  Deduplicación Automática Activa
                </span>
              </div>
              <p className="text-xs text-slate-500 font-medium">
                Incorporá pedidos y conciliá cambios de vendedores, Central y Logística.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Sheets Selection Grid (TOP) */}
      <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm space-y-6">
        <div className="flex items-center justify-between border-b pb-4">
          <div className="space-y-0.5">
            <h3 className="text-sm font-black text-slate-900 uppercase tracking-wider flex items-center gap-2">
              <Layers className="w-4 h-4 text-brand-600" />
              Planillas a Sincronizar
            </h3>
            <p className="text-xs text-slate-500 font-semibold">
              Elegí las planillas de Google Sheets que querés descargar y procesar.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Central Sheets */}
          <div className="space-y-3 p-4 bg-slate-50/70 rounded-2xl border border-slate-100">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
              Planilla Central & Logística
            </span>

            <label className={cn("flex items-center justify-between p-3.5 rounded-xl border bg-white cursor-pointer transition-all shadow-sm", importCentral ? "border-brand-300 ring-2 ring-brand-500/10" : "border-slate-200 opacity-60")}>
              <div className="flex items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={importCentral}
                  onChange={(e) => setImportCentral(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500/10 cursor-pointer accent-brand-600"
                />
                <div>
                  <span className="text-xs font-bold text-slate-900 block">Planilla Central / Ruteo</span>
                  <span className="text-[10px] text-slate-500 font-semibold">Pedidos y entregas</span>
                </div>
              </div>
            </label>
          </div>

          {/* Sellers Sheets */}
          <div className="space-y-3 p-4 bg-slate-50/70 rounded-2xl border border-slate-100">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
              Planillas de Vendedores Individuales
            </span>

            <div className="grid grid-cols-2 gap-2">
              <label className={cn("flex items-center gap-2 p-3 rounded-xl border bg-white cursor-pointer transition-all text-xs font-bold", importJazmin ? "border-brand-300 text-slate-900 shadow-sm" : "border-slate-200 text-slate-500 opacity-60")}>
                <input
                  type="checkbox"
                  checked={importJazmin}
                  onChange={(e) => setImportJazmin(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 accent-brand-600"
                />
                <span>Jazmín Sánchez</span>
              </label>

              <label className={cn("flex items-center gap-2 p-3 rounded-xl border bg-white cursor-pointer transition-all text-xs font-bold", importDiego ? "border-brand-300 text-slate-900 shadow-sm" : "border-slate-200 text-slate-500 opacity-60")}>
                <input
                  type="checkbox"
                  checked={importDiego}
                  onChange={(e) => setImportDiego(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 accent-brand-600"
                />
                <span>Diego Bóveda</span>
              </label>

              <label className={cn("flex items-center gap-2 p-3 rounded-xl border bg-white cursor-pointer transition-all text-xs font-bold", importLudmila ? "border-brand-300 text-slate-900 shadow-sm" : "border-slate-200 text-slate-500 opacity-60")}>
                <input
                  type="checkbox"
                  checked={importLudmila}
                  onChange={(e) => setImportLudmila(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 accent-brand-600"
                />
                <span>Ludmila Krenz</span>
              </label>

              <label className={cn("flex items-center gap-2 p-3 rounded-xl border bg-white cursor-pointer transition-all text-xs font-bold", importFacundo ? "border-brand-300 text-slate-900 shadow-sm" : "border-slate-200 text-slate-500 opacity-60")}>
                <input
                  type="checkbox"
                  checked={importFacundo}
                  onChange={(e) => setImportFacundo(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 accent-brand-600"
                />
                <span>Facundo Paz</span>
              </label>
            </div>
          </div>
        </div>

        {/* Configuration Row */}
        <div className="bg-slate-50 border border-slate-100 p-4 rounded-2xl flex flex-wrap items-center justify-between gap-4 text-xs font-bold text-slate-600">
          <div className="flex items-center gap-4">
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={skipENC}
                onChange={(e) => setSkipENC(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 accent-brand-600"
              />
              <span>Omitir ENC</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={skipCAMB}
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
              onChange={(e) => setSyncPaymentMethods(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 accent-brand-600"
            />
            <span>Sincronizar Medios de Pago y Recargos</span>
          </label>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3">
          <p className="text-xs font-bold text-slate-700">Etapas posteriores a los pedidos</p>
          <label className="flex items-center gap-2 text-xs text-slate-600">
            <input type="checkbox" checked={syncLogistics} disabled={importingOrders} onChange={e => setSyncLogistics(e.target.checked)} />
            Sincronizar entregas e importes finales de Logística
          </label>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
            <label htmlFor="logistics-period">Revisar entregados</label>
            <select id="logistics-period" value={logisticsPeriod} disabled={importingOrders || !syncLogistics} onChange={e => setLogisticsPeriod(e.target.value)} className="rounded border border-slate-300 bg-white px-2 py-1">
              <option value="3">Últimos 3 días</option>
              <option value="7">Últimos 7 días</option>
              <option value="custom">Desde una fecha</option>
              <option value="full">Todo el historial</option>
            </select>
            {logisticsPeriod === 'custom' && <ErpDateInput type="date" aria-label="Revisar entregados desde" value={logisticsSince} disabled={importingOrders || !syncLogistics} onChange={e => setLogisticsSince(e.target.value)} className="rounded border border-slate-300 px-2 py-1" />}
          </div>
          <p className="text-[11px] text-slate-500">Siempre se revisan los pedidos en reparto, cancelaciones pendientes y entregados sin estado o fecha conciliados. Cada 7 días, la siguiente sincronización hace una revisión completa automáticamente.</p>
          <label className="flex items-center gap-2 text-xs text-slate-600">
            <input type="checkbox" checked={syncStock} disabled={importingOrders} onChange={e => setSyncStock(e.target.checked)} />
            Actualizar stock físico desde Planillas y recalcular reservas
          </label>
          <p className="text-[11px] text-slate-500">Los pedidos ya cargados en el ERP se comparan con Planillas. Logística puede actualizar sus estados, importes y artículos finales. Mantené esta página abierta durante la sincronización.</p>
        </div>

        {/* Action Button & Controls */}
        <div className="space-y-4 pt-2">
          <div className="flex flex-col sm:flex-row gap-3">
            <Button
              onClick={handleImportOrders}
              disabled={importingOrders || (syncLogistics && logisticsPeriod === 'custom' && !logisticsSince)}
              className="flex-1 py-6 text-base font-black rounded-2xl shadow-xl shadow-brand-600/10 bg-brand-600 hover:bg-brand-700 text-white flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {importingOrders ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  Procesando Planillas en Vivo...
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
                onClick={() => {
                  cancelImportRef.current = true;
                  setImportOrdersLogs(prev => [...prev, `[${new Date().toLocaleTimeString()}] ⏳ Solicitando detención...`]);
                }}
                className="px-6 py-4 bg-red-600 hover:bg-red-700 text-white rounded-2xl font-black uppercase tracking-widest text-xs transition-all flex items-center justify-center gap-2 shadow-xl shadow-red-600/20 shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
                Detener
              </button>
            )}
          </div>

          {importOrdersSummary && (
            <div className={cn("p-4 border rounded-2xl text-xs font-bold flex items-center gap-2.5 shadow-sm animate-in fade-in", summaryStatus === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-amber-50 border-amber-200 text-amber-800')}>
              {summaryStatus === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
              {importOrdersSummary}
            </div>
          )}
        </div>
      </div>

      {/* Progress & Live Time Card (Visible when importing or done) (BOTTOM) */}
      {(importingOrders || stats.sheetsCompleted > 0 || importOrdersLogs.length > 0) && (
        <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm space-y-5 animate-in fade-in">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                {importingOrders ? (
                  <Loader2 className="w-4 h-4 text-brand-600 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                )}
                <span className="text-xs font-black text-slate-900 uppercase tracking-wider">
                  {currentStepText || (importingOrders ? "Procesando..." : "Completado")}
                </span>
              </div>
              <span className="text-[11px] font-bold text-slate-400">
                Planillas completadas: {stats.sheetsCompleted} de {stats.totalSheets}
              </span>
            </div>

            {/* Timer Badge */}
            <div className="flex items-center gap-2 bg-slate-900 text-white px-4 py-2 rounded-2xl text-xs font-mono font-black shadow-sm self-start sm:self-auto">
              <Clock className="w-3.5 h-3.5 text-brand-400" />
              <span>Tiempo: {formatTimer(elapsedSeconds)}</span>
            </div>
          </div>

          {/* Progress Bar */}
          <div className="space-y-1.5">
            <div className="flex justify-between text-[11px] font-black text-slate-500">
              <span>Progreso Global</span>
              <span className="text-brand-600 font-mono">{progressPercent}%</span>
            </div>
            <div className="w-full bg-slate-100 rounded-full h-3 overflow-hidden p-0.5 border border-slate-200/50">
              <div
                className="bg-gradient-to-r from-brand-600 to-indigo-600 h-full rounded-full transition-all duration-300 shadow-sm"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>

          {/* Live Metric Stats Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
            <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-100 space-y-1">
              <span className="text-[9px] font-black uppercase tracking-wider text-slate-400">📥 Nuevos Creados</span>
              <div className="text-xl font-black text-emerald-600 font-mono">{stats.imported}</div>
            </div>
            <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-100 space-y-1">
              <span className="text-[9px] font-black uppercase tracking-wider text-slate-400">🔄 Actualizados</span>
              <div className="text-xl font-black text-indigo-600 font-mono">{stats.updated}</div>
            </div>
            <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-100 space-y-1">
              <span className="text-[9px] font-black uppercase tracking-wider text-slate-400">📦 Artículos</span>
              <div className="text-xl font-black text-slate-900 font-mono">{stats.items}</div>
            </div>
            <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-100 space-y-1">
              <span className="text-[9px] font-black uppercase tracking-wider text-slate-400">⏱️ Tiempo Total</span>
              <div className="text-xl font-black text-slate-700 font-mono">{elapsedSeconds}s</div>
            </div>
          </div>

          {/* Clean Terminal Console Logs */}
          {importOrdersLogs.length > 0 && (
            <div className="space-y-2 pt-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">
                  Consola de Registro Simplificada ({importOrdersLogs.length} eventos):
                </span>
                <button
                  onClick={() => setImportOrdersLogs([])}
                  className="text-[10px] font-bold text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  Limpiar consola
                </button>
              </div>
              <div className="bg-slate-950 text-emerald-400 font-mono text-[11px] p-4 rounded-2xl max-h-56 overflow-y-auto space-y-1.5 shadow-inner leading-relaxed border border-slate-800">
                {importOrdersLogs.map((log, lIdx) => (
                  <div key={lIdx} className="font-mono">
                    {log}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
