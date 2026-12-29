# Automatización de Leads Iniciales en ZTicket (`zono-lead-responder`)

Worker orquestador para responder leads nuevos en ZTicket en **2 mensajes**, aplicar etiqueta de línea, ejecutar **Insistencia 1** e **Insistencia 2 (con valor útil)** en horario comercial y **auto-cerrar en silencio** si el lead nunca responde.

## Reglas clave
- **Piloto inicial:** `Línea 8386` (`whatsappId = 4`), inicia en `dry_run = true` y `enabled = false`.
- **2 mensajes:**
  1. `¡Hola! 👋` (+ respuesta puntual si consultó una medida disponible) + foto/ficha desde respuesta guardada de ZTicket.
  2. Firma por turno (08:00–17:30 AR **Jazmín**, 17:30–22:00 AR **Ludmila**, 22:00–08:00 AR y domingos **equipo de Zono Construcción**) + condiciones de pago + `Envios1`.
- **Localidad / dirección → derivación directa a asesor:** si el lead menciona su localidad, provincia o dirección en el primer mensaje, el bot NO estima envíos; deriva directo a la asesora de turno.
- **Insistencias solo en horario comercial (08:30–20:30 AR, lunes a sábado):**
  - Insistencia 1 a las ~4 h.
  - Insistencia 2 a las ~28 h aportando ficha/foto de medidas y recordatorio de pago contra entrega sin seña.
  - Auto-cierre silencioso a las 24 h de Insistencia 2 (`status: "closed"` + tag `Sin respuesta auto`).

## Comandos locales
```bash
# 1. Validar migración SQL en transacción con rollback
node --use-system-ca scripts/setup-lead-responder.cjs check-db

# 2. Aplicar migración SQL en Supabase (queda apagado y en dry_run=true)
node --use-system-ca scripts/setup-lead-responder.cjs apply-db

# 3. Correr dry-run en vivo contra ZTicket (0 mensajes enviados)
node --use-system-ca scripts/setup-lead-responder.cjs dry-run

# 4. Tests unitarios
node --test tests/lead-responder.test.mjs
```
