# Sueldos de ZONO

El módulo está en **Tesorería y Finanzas → Sueldos**. El acceso y la API están restringidos a administradores. Trabaja en pesos argentinos con una fila por persona y período. El padrón es el mismo de Movimientos. Cada mes conserva sus propios importes y el nombre registrado.

## Liquidar un período

1. Elegí el mes trabajado. Usá **Personal** para dar de alta empleados o eventuales. **Traer fijos** copia los mensuales activos del mes anterior que aún falten, su jornada, área, convenio e importes fijos. No copia novedades, pagos ni cargas.
2. En **Cargar liquidación**, elegí Mensual, Eventual o una carga. Para un eventual registrá cantidad por tarifa. Si hay jornadas con tarifas distintas, registrá el total con cantidad uno y detallá el cálculo en observaciones.
3. Revisá el desglose y guardá. Los borradores muestran el costo previsto. El botón **Copiar detalle de pago** copia la composición para revisión individual.
4. Revisá **Movimientos** antes de cerrar. **Pagar** abre el formulario habitual por el saldo de la persona y admite pagos parciales. Registrar un movimiento afecta la caja del ERP. No ordena una transferencia bancaria.
5. Una vez completa la nómina y las cargas, usá **Confirmar período**. La confirmación no genera movimientos. Podés seguir conciliando pagos. Para corregir importes, reabrí el período, modificá el borrador y volvé a confirmar. Mientras esté abierto vuelven a regir las precargas y el criterio de caja del EERR.

## Cálculo interno

Se usan las reglas de la planilla mensual de referencia, con redondeo por concepto al centavo. El convenio se registra como dato descriptivo. Las escalas, importes y retenciones se cargan manualmente. El desglose es de gestión interna.

- Cada día de ausencia descuenta 1/30 del básico. Cualquier ausencia quita el presentismo. Sin ausencias se duplica el premio base de productividad. El campo Premios suma un importe independiente.
- La hora normal surge de dividir el básico más el presentismo aplicable por 30 y por la jornada. Las horas extra usan factores 1,5 y 2. Cada feriado trabajado suma 1/30 y el plus vacacional diario equivale a la diferencia entre dividir por 25 y por 30.
- La comisión se calcula sobre la facturación personal. Para ingresar una comisión ya calculada se puede usar Otros extras sin duplicarla en el porcentaje.
- El SAC a pagar suma al saldo. Solo la parte indicada como SAC sin provisionar genera gasto adicional. La provisión mensual opcional es 1/12 del neto antes del SAC y de los pagos.
- Las retenciones reducen el neto y se mantienen en el costo. Para SUSS, Autónomos, Prepaga u Otras cargas, cargá el total a pagar e indicá cuánto corresponde a retenciones ya incluidas en la nómina. Solo la diferencia aumenta el costo.
- Los adelantos registrados se descuentan del saldo desde caja. No deben repetirse en Descuentos.

## Conciliación y EERR

Los egresos de Sueldos o Eventuales identificados con persona y período se aplican automáticamente aunque la fecha de caja sea de otro mes. Para egresos sin período, buscá por mes de caja y vinculá manualmente. Para cargas, activá la opción de incluir impuestos y gastos. Cada vínculo aplica un movimiento completo a una única fila. Se excluyen anulaciones, otras unidades de negocio, otras monedas y movimientos con una porción asignada a socios.

El EERR nativo toma los costos confirmados en Sueldos y Eventuales. Cada rubro liquidado reemplaza su precarga completa, que se conserva para una posible reapertura. Las cargas se agrupan en Sueldos. La distribución hasta el corte usa los días de lunes a sábado del mes, como las precargas. Los pagos aplicados a períodos confirmados se excluyen en el mes de caja. Los pagos de personal sin conciliar de un período confirmado dejan el resultado pendiente de revisión. Los impuestos y gastos sin vínculo conservan su tratamiento habitual, por lo que hay que conciliar las cargas.

## Instalación

Aplicar `database/db_migration_20261214_payroll.sql` sobre la base del ERP con Movimientos y Personal instalados. Crea tablas privadas, historial, una vista de conciliación y la función de guardado con control de versión. No importa datos de planillas ni modifica movimientos existentes.

Las pruebas de cálculo, permisos y devengamiento se ejecutan con `node --test tests/payroll.test.cjs tests/eerr-native.test.cjs tests/eerr-native-api.test.cjs`.
