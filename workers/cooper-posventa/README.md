# Posventa de termotanques Cooper

El Worker de producción `zono-cooper-posventa` consulta las entregas confirmadas en el ERP a las 08:30 de Buenos Aires de lunes a sábado (`30 11 * * MON-SAT`), con ventana de recupero de hasta 6 días hacia atrás (desde el `14/12/2026`). Prioriza el link de Whaticket del pedido para enviar el mensaje de WhatsApp; si la conversación linkeada tiene la ventana de respuesta cerrada, intenta responder en una conversación más reciente del mismo contacto o mediante envío por línea original. Para ventas sin link de Whaticket, envía al grupo de Telegram Optimización de Ventas un enlace wa.me para el vendedor.

Al finalizar cada corrida con pedidos procesados, envía un resumen con los envíos realizados y su estado al grupo de Telegram **Informe de Ventas** (`-5320088914`).

`cooper_posventa_log` guarda una fila por pedido. La reserva atómica impide que dos ejecuciones envíen el mismo mensaje. Un estado `review` o `sending` requiere verificar el chat o el grupo antes de reenviar. El registro `sent` de Telegram confirma la derivación al vendedor. El registro de Whaticket conserva el ID del mensaje en la conversación original.

El cron inicia una instancia de Cloudflare Workflows por ventana de entrega. Whaticket procesa un pedido a la vez. Tras cada intento de envío, el flujo agrega una pausa aleatoria de 15 a 60 segundos antes de seguir con los demás chats. La confirmación del proveedor puede sumar tiempo. El identificador del pedido selecciona una de tres variantes del texto, que comparten las condiciones de instalación y garantía. El mismo formato se usa en el enlace wa.me.

Aplicar la migración con `node --use-system-ca scripts/setup-cooper-posventa.cjs apply-db`. Configurar las credenciales del Worker `CONTROL_TOKEN`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `WHATICKET_TOKEN` y `TELEGRAM_TOKEN`. El Worker recibe una credencial dedicada al RPC de posventa, cuyo hash queda en el ERP. No necesita la clave de servicio de Supabase.

Para comprobar el despliegue sin enviar mensajes, ejecutar `node --use-system-ca scripts/setup-cooper-posventa.cjs preview URL YYYY-MM-DD`. Para ver los últimos 100 registros ejecutar el mismo script con `status URL`. Ambos requieren la credencial del Worker guardada localmente. Consultar los eventos programados y sus errores en los registros de Workers.
