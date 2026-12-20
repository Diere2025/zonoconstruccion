import os, subprocess, pathlib

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "output" / "pdf"
OUT_DIR.mkdir(parents=True, exist_ok=True)
SCRATCH = ROOT / "tmp" / "pdf-html"
SCRATCH.mkdir(parents=True, exist_ok=True)

CHROME = "/mnt/c/Program Files/Google/Chrome/Application/chrome.exe"

BASE_CSS = """
@page {
  size: A4 portrait;
  margin: 10mm 12mm 11mm 12mm;
}
* { box-sizing: border-box; }
body {
  font-family: 'Segoe UI', Arial, sans-serif;
  color: #14243e;
  font-size: 9.1pt;
  line-height: 1.34;
  margin: 0;
  padding: 0;
}
.top-bar {
  height: 5px;
  background: linear-gradient(90deg, #1558ee 0%, #0f3fb3 100%);
  border-radius: 3px;
  margin-bottom: 9px;
}
.header {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  border-bottom: 1.5px solid #dce4ef;
  padding-bottom: 7px;
  margin-bottom: 10px;
}
.brand {
  font-size: 8pt;
  font-weight: 800;
  color: #1558ee;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.title {
  font-size: 16pt;
  font-weight: 800;
  color: #0f172a;
  margin: 2px 0 1px 0;
  line-height: 1.15;
}
.subtitle {
  font-size: 8.8pt;
  color: #52647c;
  margin: 0;
}
.meta-pill {
  background: #edf3fc;
  color: #1558ee;
  border: 1px solid #c6d6f0;
  border-radius: 14px;
  padding: 3px 9px;
  font-size: 8pt;
  font-weight: 700;
  white-space: nowrap;
}
h2 {
  font-size: 11pt;
  font-weight: 800;
  color: #0f3fb3;
  margin: 10px 0 5px 0;
  padding-bottom: 2px;
  border-bottom: 1px solid #e2e8f0;
  page-break-after: avoid;
}
p { margin: 3px 0 5px 0; }
ul, ol { margin: 3px 0 6px 0; padding-left: 17px; }
li { margin-bottom: 3px; }
.callout {
  border-radius: 7px;
  padding: 7px 10px;
  margin: 7px 0;
  font-size: 8.7pt;
  page-break-inside: avoid;
}
.callout-info {
  background: #edf3fc;
  border-left: 4px solid #1558ee;
  color: #14243e;
}
.callout-warn {
  background: #fffbeb;
  border-left: 4px solid #d97706;
  color: #78350f;
}
.callout-ok {
  background: #ecfdf5;
  border-left: 4px solid #059669;
  color: #065f46;
}
.callout-danger {
  background: #fef2f2;
  border-left: 4px solid #dc2626;
  color: #7f1d1d;
}
table {
  width: 100%;
  border-collapse: collapse;
  margin: 5px 0 8px 0;
  font-size: 8.4pt;
  page-break-inside: avoid;
}
th {
  background: #14243e;
  color: #ffffff;
  text-align: left;
  padding: 4.5px 7px;
  font-weight: 700;
  font-size: 8.2pt;
}
td {
  border: 1px solid #dce4ef;
  padding: 4px 7px;
  vertical-align: top;
}
tr:nth-child(even) td { background: #f8fafc; }
.grid-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin: 6px 0 8px 0;
  page-break-inside: avoid;
}
.card {
  border: 1px solid #dce4ef;
  border-radius: 7px;
  padding: 7px 9px;
  background: #ffffff;
}
.card-title {
  font-weight: 800;
  font-size: 9pt;
  color: #1558ee;
  margin-bottom: 3px;
}
.card p { font-size: 8.5pt; margin: 0; color: #334155; }
.steps {
  display: flex;
  flex-direction: column;
  gap: 4.5px;
  margin: 5px 0 7px 0;
}
.step {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 5.5px 9px;
  border: 1px solid #e2e8f0;
  border-radius: 7px;
  background: #f8fafc;
  page-break-inside: avoid;
}
.step-num {
  min-width: 20px;
  height: 20px;
  border-radius: 50%;
  background: #1558ee;
  color: #fff;
  font-weight: 800;
  font-size: 8.8pt;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-top: 1px;
}
.step-body { font-size: 8.7pt; }
.step-body strong { color: #0f172a; }
.flow {
  display: flex;
  align-items: stretch;
  justify-content: space-between;
  gap: 5px;
  margin: 6px 0 9px 0;
  page-break-inside: avoid;
}
.flow-box {
  flex: 1;
  border: 1.5px solid #c6d6f0;
  background: #edf3fc;
  border-radius: 7px;
  padding: 6px 7px;
  text-align: center;
  font-size: 8.1pt;
}
.flow-box strong { display: block; color: #0f3fb3; font-size: 8.5pt; margin-bottom: 2px; }
.flow-arrow {
  display: flex;
  align-items: center;
  font-weight: 900;
  color: #64748b;
  font-size: 12pt;
}
.badge {
  display: inline-block;
  padding: 1px 5px;
  border-radius: 4px;
  font-size: 7.5pt;
  font-weight: 800;
  text-transform: uppercase;
}
.b-blue { background: #dbeafe; color: #1d4ed8; }
.b-green { background: #d1fae5; color: #047857; }
.b-amber { background: #fef3c7; color: #b45309; }
.b-red { background: #fee2e2; color: #b91c1c; }
.page-break { page-break-before: always; }
.footer {
  margin-top: 10px;
  padding-top: 5px;
  border-top: 1px solid #e2e8f0;
  display: flex;
  justify-content: space-between;
  font-size: 7.8pt;
  color: #64748b;
}
code {
  background: #f1f5f9;
  border: 1px solid #e2e8f0;
  border-radius: 4px;
  padding: 0.5px 3.5px;
  font-family: Consolas, monospace;
  font-size: 8.1pt;
  color: #0f172a;
}
"""

HTML_TARIFAS = f"""<!doctype html>
<html lang="es">
<head><meta charset="utf-8"><style>{BASE_CSS}</style></head>
<body>
  <div class="top-bar"></div>
  <div class="header">
    <div>
      <div class="brand">Zono Construcción · ERP · Logística y Distribución</div>
      <h1 class="title">Tarifas de Fleteros: Carga, Aplicación e Impacto</h1>
      <p class="subtitle">Instructivo operativo para gestión del cuadro tarifario y aplicación en salidas (LOG)</p>
    </div>
    <div class="meta-pill">Vigencia: 20/12/2026</div>
  </div>

  <h2>1. Acceso en el ERP y alcance de permisos</h2>
  <p>Todas las tarifas de transporte se administran desde el módulo <strong>Logística y Distribución → Planificación y seguimiento</strong> (<code>/admin/logistica-planificacion</code>), dentro de la pestaña <strong>Tarifas</strong> y el bloque inferior <strong>Cuadro tarifario en el ERP</strong>.</p>

  <div class="callout callout-info">
    <strong>Permisos habilitados:</strong> el personal de <strong>Logística</strong> y <strong>Administradores</strong> tienen permiso para <em>consultar, crear, actualizar y aplicar tarifas</em> en cada salida (<code>LOG</code>). Administración/Tesorería puede consultar las tarifas vigentes para las liquidaciones. Las herramientas de importación histórica desde planillas quedan reservadas a Administrador.
  </div>

  <h2>2. Cómo crear o actualizar una tarifa</h2>
  <p>Cada vez que un fletero o empresa actualiza valores (o cambia condiciones de zona/peajes), se carga una nueva versión con su fecha de vigencia. <strong>El sistema nunca sobrescribe tarifas pasadas</strong>: las anteriores quedan archivadas en la solapa <em>Históricas / próximas</em> como <code>Versión reemplazada</code>.</p>

  <div class="steps">
    <div class="step">
      <div class="step-num">1</div>
      <div class="step-body"><strong>Abrir el editor:</strong> ir a <strong>Planificación y seguimiento → Tarifas</strong>. Para una tarifa nueva tocar <strong>Nueva tarifa</strong> (en el bloque <em>Cuadro tarifario en el ERP</em>); para actualizar una vigente tocar <strong>Editar tarifa</strong> en su fila (esto la vincula como reemplazo de la anterior).</div>
    </div>
    <div class="step">
      <div class="step-num">2</div>
      <div class="step-body"><strong>Completar alcance y vigencia:</strong> elegir el <strong>Fletero o empresa</strong>, la <strong>Zona tarifaria</strong> y la fecha <strong>Vigente desde</strong> (formato <code>DD/MM/YYYY</code>; el campo <em>Hasta</em> es opcional).</div>
    </div>
    <div class="step">
      <div class="step-num">3</div>
      <div class="step-body"><strong>Cargar los importes acordados</strong> (ver tabla de campos abajo) y confirmar con <strong>Guardar nueva tarifa</strong>.</div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th style="width:24%">Campo</th>
        <th style="width:46%">Qué significa y cómo completarlo</th>
        <th style="width:30%">Regla operativa</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><strong>Fletero o empresa</strong></td>
        <td>Elegir chofer individual o empresa compartida (<code>Empresa GyV · todos sus choferes</code> o <code>Empresa Gavaplast</code>).</td>
        <td>GyV comparte tarifa entre Ramallo y Gómez conservando cada chofer por separado.</td>
      </tr>
      <tr>
        <td><strong>Vigente desde / Hasta</strong></td>
        <td>Fecha calendario desde la cual aplica la tarifa (<code>DD/MM/YYYY</code>).</td>
        <td>Si <em>Hasta</em> queda vacío, rige “en adelante” hasta cargar una versión más nueva.</td>
      </tr>
      <tr>
        <td><strong>Zona tarifaria</strong></td>
        <td><code>Regular</code>, <code>La Plata</code> o <code>La Plata / Zárate</code>.</td>
        <td>Permite diferenciar el valor de un mismo fletero según el destino.</td>
      </tr>
      <tr>
        <td><strong>Base diaria ($)</strong></td>
        <td>Importe fijo del servicio por jornada/recorrido.</td>
        <td><strong>$0 significa “A acordar por viaje”</strong>, nunca viaje gratuito.</td>
      </tr>
      <tr>
        <td><strong>Km incluidos / Km extra ($)</strong></td>
        <td>Cantidad de km cubiertos por la base y precio por cada km excedente.</td>
        <td>Los km extras se calculan sobre el <strong>total de km del LOG</strong> (sumando todas sus vueltas R1/R2/R3).</td>
      </tr>
      <tr>
        <td><strong>Acompañante adicional ($)</strong></td>
        <td>Importe extra por acompañante cuando se abona por separado.</td>
        <td>Solo se suma en los fleteros/empresas cuya regla indica <em>Se abona aparte</em>.</td>
      </tr>
      <tr>
        <td><strong>Peajes</strong></td>
        <td><code>Incluidos</code>, <code>No incluidos</code> o <code>A confirmar</code>.</td>
        <td>Si queda <em>A confirmar</em>, el ERP muestra un aviso amarillo en la salida para revisión.</td>
      </tr>
      <tr>
        <td><strong>Horas extras (casilla)</strong></td>
        <td>Al tildarla, habilita <strong>Hora extra ($)</strong> y <strong>Jornada incluida (minutos)</strong>.</td>
        <td>Si no se informa la jornada en minutos, el ERP no inventa una base y pide confirmarla al cerrar.</td>
      </tr>
      <tr>
        <td><strong>Hora ($) y Plus ($)</strong></td>
        <td>Valor horario de referencia y plus sujeto a confirmación.</td>
        <td>No se liquidan solos: requieren confirmación explícita al cerrar el recorrido.</td>
      </tr>
    </tbody>
  </table>

  <div class="page-break"></div>
  <div class="top-bar"></div>

  <h2>3. Dónde impacta una tarifa al crearla (y dónde NO impacta)</h2>

  <div class="flow">
    <div class="flow-box"><strong>1. Cuadro Tarifario ERP</strong>Queda activa por fecha, fletero/empresa y zona.</div>
    <div class="flow-arrow">→</div>
    <div class="flow-box"><strong>2. Nuevas Salidas (LOG)</strong>Disponible en pestaña <em>Tarifa</em>; guarda copia fija en el LOG.</div>
    <div class="flow-arrow">→</div>
    <div class="flow-box"><strong>3. Liquidación de Fletes</strong>Base para pago provisorio y cierre definitivo en Tesorería.</div>
    <div class="flow-arrow">→</div>
    <div class="flow-box"><strong>4. Respaldo Sheets</strong>Se agrega fila espejo en <code>TarifaVehicular</code> automáticamente.</div>
  </div>

  <div class="grid-2">
    <div class="card">
      <div class="card-title">Impacto 1 · Selector en Salidas (LOG)</div>
      <p>Al crear o editar una salida en <strong>Planificación y seguimiento</strong>, el desplegable <em>Tarifa por fecha, fletero / empresa y zona</em> filtra automáticamente las tarifas vigentes para esa fecha y fletero, calculando la estimación: <strong>Base + Acompañante (si aplica) + Km extra</strong>.</p>
    </div>
    <div class="card">
      <div class="card-title">Impacto 2 · Congelado dentro del LOG</div>
      <p>Cuando se guarda una salida, el ERP guarda una <strong>copia inmutable</strong> (<code>tariff_snapshot</code>) dentro del LOG. Si la tarifa sube la semana siguiente, las salidas anteriores mantienen intacto el costo que regía ese día.</p>
    </div>
    <div class="card">
      <div class="card-title">Impacto 3 · Liquidaciones de Fletes</div>
      <p>Al pasar un LOG a <strong>En recorrido</strong>, Administración prepara el pago provisorio usando esa tarifa como guía. Al finalizar y cargar horarios/km reales (<strong>Cerrada</strong>), Tesorería confirma el costo definitivo y calcula diferencias o extras.</p>
    </div>
    <div class="card">
      <div class="card-title">Impacto 4 · Respaldo en Google Sheets</div>
      <p>Cada nueva tarifa guardada en el ERP se escribe automáticamente en <strong>🔴Costo por Entregas - Zono → <code>TarifaVehicular</code></strong>. Así siguen funcionando las fórmulas <code>IMPORTRANGE</code> de <em>Entregas Actual</em> sin cargar doble.</p>
    </div>
  </div>

  <div class="callout callout-danger">
    <strong>Qué NO hace crear una tarifa:</strong><br/>
    • <strong>NO genera pagos ni movimientos de dinero</strong> en Caja, Bancos o Movimientos (los pagos reales siempre los registra Tesorería sobre el LOG).<br/>
    • <strong>NO recalcula ni modifica salidas (LOG) ya creadas o cerradas</strong> ni altera liquidaciones confirmadas.<br/>
    • <strong>NO reemplaza la revisión de extras</strong> (peajes, horas extras o plus siempre se confirman en la liquidación del viaje).
  </div>

  <h2>4. Cómo aplicar la tarifa en una salida diaria (LOG)</h2>
  <div class="steps">
    <div class="step">
      <div class="step-num">1</div>
      <div class="step-body"><strong>Cargar la salida:</strong> en <strong>Salidas → Nueva salida</strong> completar fecha de entrega (<code>DD/MM/YYYY</code>), fletero, vehículo, acompañante, ruteador y las cargas (<code>R1, R2, R3...</code>) con sus kilómetros estimados.</div>
    </div>
    <div class="step">
      <div class="step-num">2</div>
      <div class="step-body"><strong>Elegir la tarifa:</strong> abrir la pestaña <strong>Tarifa</strong> y seleccionar la tarifa vigente en <em>Tarifa por fecha, fletero / empresa y zona</em>. El recuadro azul mostrará la estimación automática y cualquier punto a revisar (ej. peajes a confirmar).</div>
    </div>
    <div class="step">
      <div class="step-num">3</div>
      <div class="step-body"><strong>Caso tarifa negociada / por viaje:</strong> si la tarifa es <code>$0 (A acordar)</code> o se pactó un monto especial para ese día, completar <strong>Importe base acordado del LOG</strong>. Ese monto reemplaza la fórmula de base y km; los extras adicionales se cargan aparte al cierre.</div>
    </div>
    <div class="step">
      <div class="step-num">4</div>
      <div class="step-body"><strong>Paso a recorrido y cierre:</strong> al cambiar el estado a <strong>En recorrido</strong>, el LOG aparece automáticamente en <strong>Liquidaciones de fletes</strong> (importe provisorio). Al terminar el reparto, cargar horarios reales (formato 24h) y <strong>kilómetros totales del LOG</strong> en la pestaña <strong>Realizado</strong> y pasar a <strong>Cerrada</strong> para que Administración haga el cierre definitivo.</div>
    </div>
  </div>

  <div class="callout callout-ok">
    <strong>Regla de oro operativa:</strong> no editar más tarifas a mano en <code>TarifaVehicular</code> ni en <code>BD Fleteros</code>. Cargar siempre en el ERP: el respaldo en Google Sheets se actualiza solo.
  </div>

  <div class="footer">
    <span>Zono Construcción · ERP Modular · Manual Operativo Logística</span>
    <span>Actualizado: 20/12/2026</span>
  </div>
</body>
</html>
"""

HTML_RECLAMOS = f"""<!doctype html>
<html lang="es">
<head><meta charset="utf-8"><style>{BASE_CSS}</style></head>
<body>
  <div class="top-bar"></div>
  <div class="header">
    <div>
      <div class="brand">Zono Construcción · ERP · Ventas y Postventa</div>
      <h1 class="title">Reclamos, Evaluación y Cambios (Flujo en 3 Etapas)</h1>
      <p class="subtitle">Instructivo operativo para Vendedoras, Administración y Logística</p>
    </div>
    <div class="meta-pill">Vigencia: 20/12/2026</div>
  </div>

  <h2>1. Acceso unificado y nuevo procedimiento en 3 etapas</h2>
  <p>Todo el circuito se gestiona desde una sola pantalla en el menú lateral: <strong>Postventa → Reclamos y Postventa</strong> (<code>/vendedores/postventa</code>). Ya no se carga un cambio ni se mueve stock antes de evaluar el caso: primero se abre el reclamo con sus fotos, luego se decide si se acepta o rechaza, y recién ahí se carga el cambio o devolución.</p>

  <div class="flow">
    <div class="flow-box"><strong>Etapa 1 · Abrir Reclamo</strong>Vendedora carga pedido, detalle y fotos. Genera <code>RECxxxx</code> en <b>En evaluación</b>.</div>
    <div class="flow-arrow">→</div>
    <div class="flow-box"><strong>Etapa 2 · Evaluación</strong>Admin / Administración / Logística revisan fotos y deciden <b>Aceptar</b> o <b>Rechazar</b>.</div>
    <div class="flow-arrow">→</div>
    <div class="flow-box"><strong>Etapa 3 · Cargar Resolución</strong>Sólo en reclamos <b>Aceptados</b>: carga Cambio / Devolución / Garantía y crea el <code>CAMB</code>.</div>
    <div class="flow-arrow">→</div>
    <div class="flow-box"><strong>Respaldo y Avisos</strong>Replica en <code>Reclamos general</code> (Sheets) y envía aviso + fotos a Telegram.</div>
  </div>

  <h2>2. Etapa 1 · Cómo abrir un reclamo (Vendedoras)</h2>
  <div class="steps">
    <div class="step">
      <div class="step-num">1</div>
      <div class="step-body"><strong>Abrir el formulario:</strong> en <strong>Postventa → Reclamos y Postventa</strong> tocar el botón azul <strong>+ Nuevo reclamo</strong>.</div>
    </div>
    <div class="step">
      <div class="step-num">2</div>
      <div class="step-body"><strong>Buscar el pedido original:</strong> escribir código (ej. <code>ZON...</code>, <code>M...</code>) o nombre del cliente. Al elegirlo, el ERP completa automáticamente cliente, teléfono, localidad, fechas (<code>DD/MM/YYYY</code>) y productos. Si es un pedido antiguo que no figura, tocar <em>cargar a mano</em>.</div>
    </div>
    <div class="step">
      <div class="step-num">3</div>
      <div class="step-body"><strong>Tildar los productos afectados:</strong> marcar qué artículo(s) del pedido presentan el inconveniente y la cantidad afectada. <strong>En este paso todavía no se carga reposición ni caja.</strong></div>
    </div>
    <div class="step">
      <div class="step-num">4</div>
      <div class="step-body"><strong>Motivo, descripción y fotos:</strong> elegir la categoría (<em>Falla de producto</em>, <em>Error de despacho</em>, <em>Faltante</em>, <em>Daño transporte</em>, <em>Cambio cliente</em>, <em>Devolución</em>), redactar claramente qué pasó, pegar el <strong>Link de Whaticket</strong> y <strong>adjuntar las fotos</strong>.</div>
    </div>
    <div class="step">
      <div class="step-num">5</div>
      <div class="step-body"><strong>Confirmar en “Abrir reclamo para evaluación”:</strong> el ERP asigna el código <code>RECxxxx</code>, respalda la fila en <em>Reclamos general</em> y envía automáticamente el resumen con las fotos al grupo de Telegram (además ofrece el botón <strong>Copiar texto</strong>).</div>
    </div>
  </div>

  <div class="callout callout-info">
    <strong>Sin doble carga ni bloqueos de caja:</strong> en la Etapa 1 no se exige caja abierta ni elegir productos de reemplazo. El reclamo entra limpio a la pestaña <strong>1. En evaluación</strong> en menos de 1 minuto.
  </div>

  <div class="page-break"></div>
  <div class="top-bar"></div>

  <h2>3. Etapa 2 · Evaluación y decisión (Administración, Logística y Admin)</h2>
  <p>Los usuarios con rol <strong>Administrador</strong>, <strong>Administración</strong> o <strong>Logística</strong> revisan la pestaña <strong>1. En evaluación</strong> y tocan <strong>Evaluar</strong> en el reclamo para ver las fotos ampliadas, los datos del pedido y tomar la decisión:</p>

  <div class="grid-2">
    <div class="card">
      <div class="card-title"><span class="badge b-green">Aceptar reclamo</span></div>
      <p>Se elige el tipo de resolución autorizada: <strong>Cambio de mercadería</strong>, <strong>Error de despacho / Faltante</strong>, <strong>Garantía de fábrica</strong>, <strong>Devolución</strong> o <strong>Bonificación / Nota de crédito</strong>, más indicaciones opcionales. El caso pasa a la pestaña <strong>2. Aceptados · Por cargar</strong>, actualiza su fila en Sheets y avisa en Telegram.</p>
    </div>
    <div class="card">
      <div class="card-title"><span class="badge b-red">Rechazar reclamo</span></div>
      <p>Se carga obligatoriamente el <strong>motivo del rechazo</strong> para que la vendedora sepa exactamente qué responder al cliente (ej. mala instalación o fuera de garantía). El reclamo pasa a <strong>Rechazados</strong>, actualiza su estado en Sheets y no permite cargar cambios.</p>
    </div>
  </div>

  <h2>4. Etapa 3 · Cargar Cambio, Devolución o Garantía (sólo Aceptados)</h2>
  <p>Recién cuando un reclamo está en <strong>2. Aceptados · Por cargar</strong>, se habilita el botón <strong>Cargar Cambio / Dev.</strong> con los datos del pedido y los productos afectados ya pre-cargados:</p>
  <table>
    <thead>
      <tr>
        <th style="width:24%">Bloque en Etapa 3</th>
        <th style="width:46%">Qué se completa</th>
        <th style="width:30%">Impacto automático en el ERP</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><strong>Mercadería que vuelve</strong></td>
        <td>Cantidad devuelta y destino físico: <code>Reingresar a stock</code> o <code>Descarte / Merma</code> (con casilla de <em>Garantía de fábrica</em> si corresponde).</td>
        <td>Registra el retorno y, si se marca garantía, crea el expediente en la pestaña <strong>Garantías fábrica</strong>.</td>
      </tr>
      <tr>
        <td><strong>Mercadería de reemplazo</strong></td>
        <td>En Cambios, Errores de despacho o Garantías con reposición: agregar el producto nuevo y confirmar cantidad/precio.</td>
        <td>Calcula automáticamente si hay diferencia de importe (en cambios mano a mano queda <strong>$0</strong>).</td>
      </tr>
      <tr>
        <td><strong>Pedido logístico CAMB</strong></td>
        <td>Casilla <em>Generar pedido logístico CAMB-... listo para ruteo</em> (activada por defecto si hay retiro o entrega).</td>
        <td>Crea el pedido <code>CAMB-...</code> en estado <strong>Listo para Entregar</strong> con instrucciones de retiro/entrega para hoja de ruta.</td>
      </tr>
      <tr>
        <td><strong>Diferencia económica</strong></td>
        <td>Si la diferencia es <strong>$0</strong> no pide nada de caja. Si hay saldo a cobrar o reintegrar, se elige <em>Sin movimiento automático</em>, <em>Cuenta Corriente</em> o <em>Caja diaria</em>.</td>
        <td>Imputa el movimiento sólo cuando corresponde y actualiza el estado del reclamo a <strong>3. Resueltos</strong> + respaldo en Sheets.</td>
      </tr>
    </tbody>
  </table>

  <h2>5. Dónde impacta y buenas prácticas</h2>
  <div class="callout callout-warn">
    <strong>Regla clave para Vendedoras:</strong> mientras un reclamo está en <strong>1. En evaluación</strong> todavía NO existe pedido logístico <code>CAMB</code> ni movimiento de stock/caja. Esperar a que figure en <strong>2. Aceptados</strong> (o <strong>3. Resueltos</strong> con su código <code>CAMB-...</code>) antes de confirmar fecha de retiro/cambio al cliente.
  </div>
  <ul>
    <li><strong>Todo histórico accesible:</strong> los 758 reclamos previos de la planilla están disponibles para consulta en la pestaña <strong>Histórico planilla</strong> sin ensuciar la bandeja diaria.</li>
    <li><strong>Fotos claras desde el inicio:</strong> adjuntar foto general + detalle de la falla + link de Whaticket acelera la aprobación en Etapa 2.</li>
    <li><strong>Cero carga manual en planillas:</strong> crear, aceptar, rechazar y resolver actualizan automáticamente la fila correspondiente en <em>Reclamos general → Pendientes</em>.</li>
  </ul>

  <div class="footer">
    <span>Zono Construcción · ERP Modular · Manual Operativo Ventas / Postventa</span>
    <span>Actualizado: 20/12/2026</span>
  </div>
</body>
</html>
"""

def html_to_pdf(html_str: str, base_name: str):
    html_path = SCRATCH / f"{base_name}.html"
    pdf_path = OUT_DIR / f"{base_name}.pdf"
    html_path.write_text(html_str, encoding="utf-8")
    # Convert WSL path to Windows path for chrome.exe
    win_html = subprocess.check_output(["wslpath", "-w", str(html_path)]).decode().strip()
    win_pdf = subprocess.check_output(["wslpath", "-w", str(pdf_path)]).decode().strip()
    file_url = "file:///" + win_html.replace("\\", "/")
    cmd = [
        CHROME,
        "--headless=new",
        "--disable-gpu",
        "--no-sandbox",
        "--no-pdf-header-footer",
        f"--print-to-pdf={win_pdf}",
        file_url,
    ]
    subprocess.run(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True, timeout=30)
    print(f"GENERATED: {pdf_path} ({pdf_path.stat().st_size} bytes)")

html_to_pdf(HTML_TARIFAS, "Guia_Tarifas_Fleteros_Logistica")
html_to_pdf(HTML_RECLAMOS, "Guia_Reclamos_Postventa_Vendedoras")
