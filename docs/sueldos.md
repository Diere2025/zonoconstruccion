# Sueldos y Liquidaciones de ZONO

El módulo está en **Tesorería y Finanzas → Sueldos** (`/admin/finanzas/sueldos`). El acceso y la API están restringidos a administradores. Trabaja en ARS por período laboral (`MM/YYYY`) e integra la nómina mensual, el personal eventual, las cargas sociales, los pagos/adelantos de Tesorería, los retiros de mercadería y el devengamiento en EERR Sistema.

## Estructura del módulo (5 pestañas)

1. **Liquidación mensual:** nómina de empleados mensuales con dos modos de trabajo:
   - **Resumen:** tabla clara con estructura fija, chips de novedades del mes, neto a cobrar, abonado, saldo pendiente, estado de liquidación (`Pendiente` / `Revisar` / `OK`), botón directo **Pagar** y copia rápida del mensaje de liquidación para WhatsApp.
   - **Grilla rápida:** edición inline tipo planilla de cálculo para cargar novedades (ausencias, horas extra 50% y 100%, feriados, vacaciones, productividad, premios, otros extras, descuentos, retenciones, SAC) en varios empleados a la vez y guardar todo junto.
   - **Panel lateral de detalle:** edición completa con valores por hora/día en vivo, alertas de cuotas de **Retiros de Mercadería** del período, historial de pagos vinculados y mensaje listo para copiar.
2. **Personal eventual:** espacio dedicado a jornales, horas o trabajos eventuales. Permite carga rápida (`cantidad × tarifa`) o detallada por **fechas y tareas**, con pago directo y devengamiento automático en el rubro **Eventuales** del EERR.
3. **Cargas y EERR:** gestión de **SUSS**, **Autónomos**, **Prepaga** y **Otras cargas**, distribución del costo por **Área**, control previo al cierre y botón **Confirmar en EERR / Reabrir período**.
4. **Pagos y conciliación:** separa los movimientos de caja pendientes de vincular (con sugerencia automática de empleado/carga) de los pagos ya aplicados (mostrando fecha `DD/MM/YYYY`, cuenta, código y tipo) e incluye el listado de cuotas de **Retiros de Mercadería** del mes.
5. **Empleados base:** padrón consolidado con la estructura fija vigente de cada empleado (área, convenio, jornada, básico, presentismo, viáticos, extra fijo) y acceso directo a altas/bajas en **Personal**.

## Reglas de cálculo interno

- Cada día de ausencia descuenta `1/30` del básico y quita el presentismo del mes. Sin ausencias se duplica el premio base de productividad.
- La hora normal surge de `(Básico + Presentismo aplicable) / (30 × Jornada)`. Las horas extra usan factores `1,5` (50%) y `2` (100%). Cada feriado trabajado suma `(Básico + Presentismo) / 30` y el plus vacacional diario equivale a `(Básico + Presentismo) × (1/25 - 1/30)`.
- La comisión se calcula como `Facturación personal × % Comisión`.
- El SAC a pagar suma al saldo a abonar. Solo la parte indicada como **SAC sin provisionar** suma gasto adicional al EERR. La provisión mensual opcional suma `1/12` del neto al costo de EERR.
- Las retenciones reducen el neto en mano y se mantienen en el costo laboral. En cargas sociales se indica cuánto corresponde a retenciones ya registradas en la nómina para sumar solo la diferencia patronal al EERR.
- Los adelantos y pagos registrados en Tesorería se descuentan del saldo automáticamente desde **Pagos y conciliación** (no deben repetirse en Descuentos).

## Integración con EERR Sistema

Al confirmar el período, el EERR nativo toma los costos devengados en **Sueldos** (mensuales + provisión SAC + SAC sin provisionar + cargas netas) y **Eventuales**, reemplazando las precargas de cada rubro liquidado y distribuyéndolos de lunes a sábado hasta la fecha de corte. Los pagos aplicados a un período confirmado se excluyen por fecha de caja para no duplicar gasto.

## Pruebas

```bash
node --test tests/payroll.test.cjs tests/eerr-native.test.cjs tests/eerr-native-api.test.cjs tests/financial-people.test.cjs
```
