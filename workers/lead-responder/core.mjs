// Pure decision, scheduling and message-building logic for ZTicket automated lead responder.
export const TIME_ZONE = 'America/Argentina/Buenos_Aires';

export const DEFAULT_CONFIG = {
  enabled: false,
  dry_run: true,
  enabled_whatsapp_ids: [4],
  debounce_seconds: 30,
  insist1_delay_hours: 3,
  insist2_delay_hours: 8,
  auto_close_delay_hours: 24,
  jazmin_user_id: 3,
  ludmila_user_id: 4,
  bot_user_id: 6,
  bot_queue_id: 9,
  sales_queue_id: 6,
  shift_cutoff_minute: 17 * 60 + 30, // 17:30 AR
  night_start_minute: 22 * 60,       // 22:00 AR
  day_start_minute: 8 * 60 + 30,     // 08:30 AR (firma personal / asesora conectada)
  insist_start_minute: 9 * 60,       // 09:00 AR (insistencias)
  insist_end_minute: 20 * 60 + 30,   // 20:30 AR
  insist_min_spacing_seconds: 60,
  insist_max_per_cycle: 1,
  insist_max_total_per_cycle: 8,
  insist_inter_line_delay_ms: 3000,
  welcome_max_per_line_per_cycle: 2,
  welcome_inter_ticket_delay_ms: 10000,
  welcome_inter_line_delay_ms: 2000,
  line_hold_until: {},
  close_on_insist1: true,
  manual_insist2_enabled: true,
  manual_followup_tag: 'En seguimiento',
  auto_close_tag: 'Sin respuesta auto',
  ai_enabled: true,
  ai_model: 'gemini-3-flash-preview',
  ai_min_confidence: 0.85,
  holiday_dates: ['2027-01-01'],
  special_close_minutes: { '2026-12-31': 17 * 60 },
};

const localPartsFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  weekday: 'short',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const WEEKDAY_MAP = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function getLocalParts(ms = Date.now()) {
  const parts = Object.fromEntries(localPartsFmt.formatToParts(new Date(ms)).map(p => [p.type, p.value]));
  const hour = Number(parts.hour);
  const minute = Number(parts.minute);
  return {
    weekday: WEEKDAY_MAP[parts.weekday] ?? 0,
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour,
    minute,
    minuteOfDay: hour * 60 + minute,
    isoDate: `${parts.year}-${parts.month}-${parts.day}`,
    dateLabel: `${parts.day}/${parts.month}/${parts.year}`,
    shortDateLabel: `${parts.day}/${parts.month}`,
    stamp: `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}`,
  };
}

const WEEKDAY_NAMES_ES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

function isHolidayDate(isoDate, cfg) {
  const list = Array.isArray(cfg?.holiday_dates) ? cfg.holiday_dates : DEFAULT_CONFIG.holiday_dates;
  return list.includes(isoDate);
}

function getSpecialCloseMinute(isoDate, cfg) {
  const map = cfg?.special_close_minutes && typeof cfg.special_close_minutes === 'object'
    ? cfg.special_close_minutes
    : DEFAULT_CONFIG.special_close_minutes;
  const val = map?.[isoDate];
  return Number.isFinite(Number(val)) ? Number(val) : null;
}

function findNextBusinessResumeLabel(nowMs, cfg) {
  const c = { ...DEFAULT_CONFIG, ...cfg };
  const nowP = getLocalParts(nowMs);
  const nowIsHoliday = isHolidayDate(nowP.isoDate, c);
  const nowSpecialClose = getSpecialCloseMinute(nowP.isoDate, c);
  const isSpecialOrSunday =
    nowP.weekday === 0 ||
    nowIsHoliday ||
    (nowSpecialClose !== null && nowP.minuteOfDay >= nowSpecialClose) ||
    (nowP.weekday === 6 && nowP.minuteOfDay >= c.night_start_minute);
  if (!isSpecialOrSunday) return null;

  const nextMs = nextInsistWindow(nowMs + 60000, c);
  const nextP = getLocalParts(nextMs);
  const dayName = WEEKDAY_NAMES_ES[nextP.weekday] || 'próximo día hábil';
  const startH = Math.floor(c.day_start_minute / 60);
  const startM = c.day_start_minute % 60;
  const startLabel = startM === 0 ? `${startH} hs` : `${startH}:${String(startM).padStart(2, '0')} hs`;
  if (nowIsHoliday || (nowSpecialClose !== null && nowP.minuteOfDay >= nowSpecialClose)) {
    return `el ${dayName} ${nextP.shortDateLabel} desde las ${startLabel}`;
  }
  return `el ${dayName} desde las ${startLabel}`;
}

export function resolveShift(nowMs = Date.now(), cfg = DEFAULT_CONFIG, onlineUsers = null) {
  const c = { ...DEFAULT_CONFIG, ...cfg };
  const p = getLocalParts(nowMs);
  const holidayToday = isHolidayDate(p.isoDate, c);
  const specialClose = getSpecialCloseMinute(p.isoDate, c);

  // Outside personal-signature window (before 08:30, after 22:00, Sunday, holiday, or past special early closing) ->
  // ALWAYS neutral team signature, even if a seller opened ZTicket early or left a tab open.
  const isOffHours =
    p.weekday === 0 ||
    holidayToday ||
    p.minuteOfDay < c.day_start_minute ||
    p.minuteOfDay >= c.night_start_minute ||
    (specialClose !== null && p.minuteOfDay >= specialClose);
  if (isOffHours) {
    return {
      mode: 'team',
      sellerName: null,
      userId: c.jazmin_user_id,
      isPersonal: false,
      resumeLabel: findNextBusinessResumeLabel(nowMs, c),
    };
  }

  // From 08:30 to 22:00 on business days, if ZTicket reports a sole online sales agent in sales_queue_id, prefer that agent!
  if (Array.isArray(onlineUsers) && onlineUsers.length) {
    const salesOnline = onlineUsers.filter(u =>
      u?.online === true &&
      [Number(c.jazmin_user_id), Number(c.ludmila_user_id)].includes(Number(u.numericId ?? u.id)) &&
      (!Array.isArray(u.queueIds) || !c.sales_queue_id || u.queueIds.includes(Number(c.sales_queue_id)))
    );
    if (salesOnline.length === 1) {
      const uid = Number(salesOnline[0].numericId ?? salesOnline[0].id);
      const isJaz = uid === Number(c.jazmin_user_id);
      return {
        mode: isJaz ? 'jazmin' : 'ludmila',
        sellerName: salesOnline[0].name || (isJaz ? 'Jazmín' : 'Ludmila'),
        userId: uid,
        isPersonal: true,
        fromOnline: true,
      };
    }
  }
  if (p.minuteOfDay >= c.day_start_minute && p.minuteOfDay < c.shift_cutoff_minute) {
    return { mode: 'jazmin', sellerName: 'Jazmín', userId: c.jazmin_user_id, isPersonal: true };
  }
  if (p.minuteOfDay >= c.shift_cutoff_minute && p.minuteOfDay < c.night_start_minute) {
    return { mode: 'ludmila', sellerName: 'Ludmila', userId: c.ludmila_user_id, isPersonal: true };
  }
  return {
    mode: 'team',
    sellerName: null,
    userId: c.jazmin_user_id,
    isPersonal: false,
    resumeLabel: findNextBusinessResumeLabel(nowMs, c),
  };
}

export function isInsistBusinessHours(nowMs = Date.now(), cfg = DEFAULT_CONFIG) {
  const c = { ...DEFAULT_CONFIG, ...cfg };
  const p = getLocalParts(nowMs);
  if (p.weekday === 0 || isHolidayDate(p.isoDate, c)) return false;
  const specialClose = getSpecialCloseMinute(p.isoDate, c);
  const endMinute = specialClose !== null ? Math.min(c.insist_end_minute, specialClose) : c.insist_end_minute;
  return p.minuteOfDay >= c.insist_start_minute && p.minuteOfDay < endMinute;
}

// Shifts a target UTC timestamp forward into the next valid Mon-Sat business-hours window (AR, default 09:00-20:30),
// skipping Sundays, configured holidays, and respecting special early-closing days (e.g. 31/12 17:00).
// Optional jitterSeed staggers overnight/queued follow-ups across 0-44 minutes from insist_start_minute so they don't all fire at once.
export function nextInsistWindow(targetMs, cfg = DEFAULT_CONFIG, jitterSeed = null) {
  const c = { ...DEFAULT_CONFIG, ...cfg };
  const jitterMin = jitterSeed !== null && jitterSeed !== undefined ? (Math.abs(Number(jitterSeed) || 0) % 45) : 0;
  let cursor = targetMs;
  let shifted = false;
  for (let guard = 0; guard < 14; guard++) {
    const p = getLocalParts(cursor);
    if (p.weekday === 0 || isHolidayDate(p.isoDate, c)) {
      const remainingMin = (24 * 60 - p.minuteOfDay) + c.insist_start_minute;
      cursor += remainingMin * 60000;
      shifted = true;
      continue;
    }
    const specialClose = getSpecialCloseMinute(p.isoDate, c);
    const endMinute = specialClose !== null ? Math.min(c.insist_end_minute, specialClose) : c.insist_end_minute;
    if (p.minuteOfDay < c.insist_start_minute) {
      cursor += (c.insist_start_minute - p.minuteOfDay) * 60000;
      shifted = true;
      return cursor + jitterMin * 60000;
    }
    if (p.minuteOfDay >= endMinute) {
      const remainingMin = (24 * 60 - p.minuteOfDay) + c.insist_start_minute;
      cursor += remainingMin * 60000;
      shifted = true;
      continue;
    }
    return shifted ? cursor + jitterMin * 60000 : cursor;
  }
  return cursor;
}

const KNOWN_AD_BOILERPLATE_PATTERNS = [
  /¡?hola!\s*quiero\s+consultar\s+precios\s+y\s+env[ií]o\s+de\s+los\s+termotanques\s+el[eé]ctricos\s+will\.?\s*🚿?/gi,
  /¡?hola!\s*(?:necesito|quiero)\s+consultar\s+por\s+(?:un\s+termotanque|los\s+termotanques)\s+cooper(?:\s+(?:con\s+entrega|y\s+env[ií]os?)\s+en\s+el\s+d[ií]a)?\.?\s*⚡?/gi,
  /¡?hola!\s*quiero\s+consultar\s+por\s+el\s+combo\s+biofort\s+(?:500|700)\s*l(?:\s+de\s+\$[\d.]+)?\.?\s*🌱?/gi,
  /¡?hola!\s*👋?\s*quiero\s+el\s+kit\s+biodigestor\s+de\s+700\s*l\s+con\s+descuento\.?/gi,
  /¡?hola!\s*vi\s+el\s+reel\s+del\s+biofort\s+700\s*l\.?\s*¿?me\s+pasan\s+precio\s+y\s+plazo\s+de\s+entrega\??/gi,
  /¿?cu[aá]l\s+es\s+el\s+plazo\s+de\s+entrega\??/gi,
  /¡?hola!\s*quiero\s+info\s+de\s+las\s+promos\s+del\s+aquafort\s+500\s*l?(?:\s+beige)?(?:\s*\+\s*base\s+mallada)?\.?/gi,
  /¡?hola!\s*vi\s+la\s+promo\s+kit\s+anti-?cortes:\s*cisterna\s+500\s*l\.?/gi,
  /¡?hola!\s*vi\s+la\s+promo\s+tanque\s+1000\s*l\s+beige\s+base\s+mallada\.?\s*(?:consulto\s+entrega\s+en\s+mi\s+zona\.?)?/gi,
  /consulto\s+entrega\s+en\s+mi\s+zona\.?/gi,
  /\/\s*consultar\s+env[ií]o/gi,
  /¡?hola!\s*quiero\s+consultar\s+por\s+el\s+aquafort\s+de\s+(?:500|750|1000)\s*l(?:\s+con\s+flotante)?\.?/gi,
  /¡?hola!\s*quiero\s+m[aá]s\s+informaci[oó]n\.?/gi,
  /¡?hola!\s*me\s+gustar[ií]a\s+conseguir\s+m[aá]s\s+informaci[oó]n\s+sobre\s+esto\.?/gi,
  /quiero\s+precios\s+de\s+packs?\s+x2,\s*x4\s+y\s+x6\.?/gi,
  /link:\s*https?:\/\/\S+/gi,
];

export function stripAdBoilerplate(text) {
  let out = String(text || '');
  for (const re of KNOWN_AD_BOILERPLATE_PATTERNS) {
    out = out.replace(re, ' ');
  }
  return out.replace(/\s+/g, ' ').trim();
}

const LOCALITY_PHRASE_RE = /\b(?:soy\s+de|vivo\s+en|estoy\s+en|para\s+(?:la\s+)?zona\s+de|zona\s+(?:norte|sur|oeste|este)|llegan\s+(?:a|hasta)|env[ií]an?\s+(?:a|hasta)|env[ií]os?\s+(?:a|hasta)|entregan?\s+(?:en|hasta)|entrega\s+en|mandan\s+(?:a|hasta)|despachan\s+(?:a|hasta)|c[oó]digo\s+postal|cp\s*\d{4}|partido\s+de\s+la\s+costa)\b/i;

const KNOWN_PLACES_RE = /(?<![a-záéíóúñ])(?:caba|capital\s+federal|gba|buenos\s+aires|bs\s*as|mor[oó]n|castelar|haedo|ramos\s+mej[ií]a|ituzaing[oó]|merlo|moreno|paso\s+del\s+rey|san\s+miguel|mu[ñn]iz|bella\s+vista|jos[eé]\s+c\.?\s*paz|malvinas\s+argentinas|los\s+polvorines|polvorines|tortuguitas|grand\s+bourg|pilar|escobar|gar[ií]n|maschwitz|tigre|pacheco|don\s+torcuato|san\s+fernando|san\s+isidro|mart[ií]nez|vicente\s+l[oó]pez|olivos|munro|san\s+mart[ií]n|villa\s+ballester|ballester|caseros|ciudadela|tres\s+de\s+febrero|hurlingham|la\s+matanza|san\s+justo|laferrere|gonz[aá]lez\s+cat[aá]n|cat[aá]n|isidro\s+casanova|virrey\s+del\s+pino|tapiales|aldo\s+bonzi|lomas\s+de\s+zamora|banfield|temperley|lan[uú]s|avellaneda|quilmes|bernal|ezpeleta|berazategui|florencio\s+varela|varela|almirante\s+brown|adrogu[eé]|burzaco|longchamps|claypole|glew|ezeiza|canning|monte\s+grande|esteban\s+echeverr[ií]a|trist[aá]n\s+su[aá]rez|ca[ñn]uelas|san\s+vicente|alejandro\s+korn|guernica|la\s+plata|berisso|ensenada|city\s+bell|villa\s+elisa|los\s+hornos|lisandro\s+olmos|abasto|campana|z[aá]rate|luj[aá]n|general\s+rodr[ií]guez|rodr[ií]guez|mercedes|marcos\s+paz|mar\s+del\s+plata|miramar|necochea|bah[ií]a\s+blanca|tandil|olavarr[ií]a|pinamar|villa\s+gesell|c[oó]rdoba|rosario|santa\s+fe|mendoza|tucum[aá]n|salta|jujuy|neuqu[eé]n|bariloche|r[ií]o\s+negro|chubut|tierra\s+del\s+fuego|ushuaia|misiones|corrientes|chaco|entre\s+r[ií]os|san\s+juan|san\s+luis|la\s+pampa|la\s+rioja|catamarca|formosa|santiago\s+del\s+estero|caballito|palermo|belgrano|n[uú][ñn]ez|barracas|recoleta|almagro|villa\s+urquiza|devoto|mataderos|liniers|lugano|pompeya|boedo|chacarita|colegiales|saavedra|flores|floresta)(?![a-záéíóúñ])/i;

// Street address like "Finochietto 990" or "Av Rivadavia 4500", excluding prices/liters/models
const STREET_ADDRESS_RE = /\b(?:av\.?\s+|calle\s+)?(?!de\b|el\b|la\b|los\b|las\b|por\b|para\b|hasta\b|un\b|uno\b|con\b|sin\b|en\b|es\b|son\b|del\b|will\b|cooper\b|universal\b|biofort\b|aquafort\b|tu\b|tue\b|termo\w*\b|litros?\b|lts?\b|cuotas?\b)[a-záéíóúñ]{4,}\s+\d{3,5}\b(?!(?:\s*(?:l\b|lt|litro|pesos|mil|w\b|watt)))/i;

export function mentionsLocalityOrAddress(rawText) {
  const extra = stripAdBoilerplate(rawText);
  if (!extra) return { matched: false, detail: null };
  const phrase = extra.match(LOCALITY_PHRASE_RE);
  if (phrase) return { matched: true, detail: `frase:${phrase[0]}` };
  const place = extra.match(KNOWN_PLACES_RE);
  if (place) return { matched: true, detail: `lugar:${place[0]}` };
  const addr = extra.match(STREET_ADDRESS_RE);
  if (addr) return { matched: true, detail: `direccion:${addr[0]}` };
  return { matched: false, detail: null };
}

const MANUAL_QUERY_RE = /\b(?:instalan|instalaci[oó]n(?:es)?|colocan|colocaci[oó]n|llave\s+en\s+mano|zanjeo|se\s+vac[ií]a|vaciado|mantenimiento|teniendo\s+po[sz]o|(?:con|sin)\s+po[sz]o|po[sz]o\s+ciego|napas?|caba[ñn]a|alcanza\b|para\s+(?:cu[aá]ntas|\d+|dos|tres|cuatro|cinco|seis|siete|ocho)\s+personas|familia\s+de\s+\d+|integrantes|otros?\s+tama[ñn]os?|otras?\s+medidas?|otros?\s+litros?|otros?\s+modelos?|c[oó]mo\s+lo\s+reservo|reservar|reunirnos|proyecto|(?:de\s+)?a?d[oó]nde\s+(?:son|som|sos|est[aá]n|se\s+encuentran|quedan)|(?:de\s+)?qu[eé]\s+[sz]ona\s+(?:son|som|est[aá]n)|ubicaci[oó]n|direcci[oó]n(?:\s+del\s+local)?|procedencia|origen|m[aá]s\s+grandes?\s+de\s+(?:100|1000)|tiro\s+balanceado|alta\s+recuperaci[oó]n|cone[xc]{1,2}i[oó]n\s+de\s+abajo|autom[aá]tico|sherman|escorial|rheem|se[ñn]orial|saiar|calef[oó]n|tarjeta\s+naranja|en\s+cuotas|cuotas?\s+(?:con|ser[ií]a)|recargo|cambio\s+del\s+termotanque|reclamo|garant[ií]a\s+falla|no\s+calienta|pierde\s+agua|factura\s+a|mayorista|por\s+mayor|tanque\s+chato|patag[oó]nico|slim|bicapa|cuatricapa|enterrar|es\s+lo\s+mismo\s+que|tienen\s+bomba|\bbomba\b|color\s+marr[oó]n|otros?\s+colores?|agrego\s+\d+\s+sill\w*|[3-9]\s+sill(?:ones?|as?)|llegar\s+ma[ñn]ana|para\s+ma[ñn]ana|cu[aá]ndo\s+pueden\s+entregar|qu[eé]\s+ancho|todo\s+es\s+de\s+700|solo\s+el\s+biodigestor|busco\s+\d+\s+equipos|12\s+escalones)\b/i;

const WILL_PRICES = {
  '25': { price: '$229.000', extra: 'ideal para 1 a 2 personas · mide 45 × 37 cm · doble conexión superior o inferior' },
  '50': { price: '$249.900', extra: 'ideal para 2 a 3 personas · mide 73 × 37 cm · doble conexión superior o inferior' },
  '80': { price: '$284.900', extra: 'ideal para 3 a 4 personas · mide 105 × 37 cm · doble conexión superior o inferior' },
  '100': { price: '$309.900', extra: 'ideal para 4 a 5 personas · mide 120 × 37 cm · doble conexión superior o inferior' },
};

const BIGAS_PRICES = {
  '55': { price: '$319.000', model: 'TU55', extra: 'mide 82 cm alto × 43 cm diámetro · apto gas natural o envasado' },
  '80': { price: '$345.000', model: 'TU80', extra: 'mide 110 cm alto × 43 cm diámetro · apto gas natural o envasado' },
};

const UNIVERSAL_ELECTRICO_PRICES = {
  '40': { price: '$279.000', model: 'TUE-40', extra: 'mide 41,5 cm alto × 43 cm diámetro · salida superior · colgar o apoyar' },
  '60': { price: '$289.000', model: 'TUE-60', extra: 'mide 56 cm alto × 43 cm diámetro · salida superior · colgar o apoyar' },
  '90': { price: '$315.000', model: 'TUE-90', extra: 'mide 77 cm alto × 43 cm diámetro · salida superior · colgar o apoyar' },
  '130': { price: '$390.000', model: 'TUE-130', extra: 'mide 109,5 cm alto × 43 cm diámetro · salida superior · colgar o apoyar' },
};

const AQUAFORT_BEIGE_PRICES = {
  '300': { price: '$121.900', extra: 'mide 68 cm diámetro × 85 cm alto · con flotante incluido' },
  '500': { price: '$133.900', extra: 'mide 82 cm diámetro × 100 cm alto · con flotante incluido' },
  '600': { price: '$147.900', extra: 'mide 84 cm diámetro × 120 cm alto · con flotante incluido' },
  '750': { price: '$174.900', extra: 'mide 105 cm diámetro × 100 cm alto · con flotante incluido' },
  '1000': { price: '$229.900', extra: 'mide 105 cm diámetro × 147 cm alto · con flotante incluido' },
};

const AQUAFORT_GRIS_PRICES = {
  '300': { price: '$121.900', extra: 'mide 68 cm diámetro × 85 cm alto · con flotante incluido' },
  '500': { price: '$133.900', extra: 'mide 82 cm diámetro × 100 cm alto · con flotante incluido' },
  '600': { price: '$147.900', extra: 'mide 84 cm diámetro × 120 cm alto · con flotante incluido' },
  '750': { price: '$174.900', extra: 'mide 105 cm diámetro × 100 cm alto · con flotante incluido' },
  '1000': { price: '$214.900', extra: 'mide 105 cm diámetro × 147 cm alto · con flotante incluido' },
};

const BIOFORT_PRICES = {
  '500': { price: '$258.600', extra: 'mide 84 cm diámetro × 105 cm alto · 5 años de garantía' },
  '600': { price: '$274.900', extra: 'mide 84 cm diámetro × 120 cm alto · 5 años de garantía' },
  '700': { price: '$489.600', extra: 'modelo Autolimpiante · mide 87 cm diámetro × 150 cm alto · 5 años de garantía' },
  '750': { price: '$303.800', extra: 'mide 105 cm diámetro × 100 cm alto · 5 años de garantía' },
  '1000': { price: '$336.300', extra: 'mide 99 cm diámetro × 147 cm alto · 5 años de garantía' },
};

const SEPTICA_BIOFORT_PRICES = {
  '300': { price: '$108.400', extra: 'mide 71 cm ancho × 86 cm alto · 5 años de garantía' },
  '500': { price: '$129.900', extra: 'mide 84 cm ancho × 100 cm alto · 5 años de garantía' },
  '600': { price: '$151.900', extra: 'mide 84 cm ancho × 120 cm alto · 5 años de garantía' },
  '750': { price: '$166.700', extra: 'mide 105 cm ancho × 100 cm alto · 5 años de garantía' },
  '1000': { price: '$221.000', extra: 'mide 99 cm ancho × 147 cm alto · 5 años de garantía' },
};

const FIXED_SIZE_PRODUCT_KEYS = new Set([
  'cisterna_anticortes',
  'promo_1000_beige',
  'promo_750_beige',
  'promo_500_beige',
  'biokit_500',
  'biokit_600',
  'biokit_700',
  'biokit_750',
  'biokit_1000',
  'miami_combo',
  'escalera_16',
  'sillas_tolix',
  'latex_zono',
  'mep_equilibrio',
]);

const BIOKIT_FIXED_SIZE_MAP = {
  biokit_500: '500',
  biokit_600: '600',
  biokit_700: '700',
  biokit_750: '750',
  biokit_1000: '1000',
};

export function extractRequestedCapacity(rawText, productKey) {
  const extra = stripAdBoilerplate(rawText);
  if (!extra) return { capacity: null, unsupported: false };

  // Special case: "El de 229000 cual es" -> 25L
  if (productKey === 'will_cooper' && /\b229\.?000\b/.test(extra)) {
    return { capacity: '25', unsupported: false };
  }
  // Special case: "cámara séptica más chica" -> 300L
  if (productKey === 'septica_biofort' && /\bm[aá]s\s+chic[ao]\b/i.test(extra)) {
    return { capacity: '300', unsupported: false };
  }

  // Strip currency prices like "$279.000" so digits in prices are never mistaken for liters
  const withoutPrices = extra.replace(/\$\s*\d[\d.]*/g, ' ');
  const normalizedWords = withoutPrices
    .replace(/\bcuarenta\b/gi, '40')
    .replace(/\bsesenta\b/gi, '60')
    .replace(/\bnoventa\b/gi, '90');

  const isTankProduct = [
    'tanque_aquafort_beige',
    'tanque_aquafort_gris',
    'promo_1000_beige',
    'promo_750_beige',
    'promo_500_beige',
    'cisterna_anticortes',
    'biokit_500',
    'biokit_600',
    'biokit_700',
    'biokit_750',
    'biokit_1000',
    'biofort_catalogo',
    'septica_biofort',
  ].includes(productKey);
  const matches = isTankProduct
    ? [...normalizedWords.matchAll(/\b(\d{1}\.?\d{3}|\d{3})\s*(?:l\b|lts?\b|litros?\b)?/gi)]
        .map(m => m[1].replace(/\./g, ''))
        .filter(n => {
          const v = Number(n);
          return v >= 200 && v <= 5000;
        })
    : [...normalizedWords.matchAll(/\b(\d{2,3})\s*(?:l\b|lts?\b|litros?\b)?/gi)]
        .map(m => m[1])
        .filter(n => {
          const v = Number(n);
          return v >= 15 && v <= 200;
        });

  if (!matches.length) return { capacity: null, unsupported: false };
  const unique = [...new Set(matches)];

  if (productKey === 'will_cooper') {
    const supported = unique.filter(c => WILL_PRICES[c]);
    const unsupported = unique.filter(c => !WILL_PRICES[c]);
    if (unsupported.length > 0) return { capacity: null, unsupported: true, requested: unique.join('/') };
    return { capacity: supported.join('/'), unsupported: false };
  }

  if (productKey === 'universal_bigas') {
    const supported = unique.filter(c => BIGAS_PRICES[c]);
    const unsupported = unique.filter(c => !BIGAS_PRICES[c]);
    if (unsupported.length > 0) return { capacity: null, unsupported: true, requested: unique.join('/') };
    return { capacity: supported.join('/'), unsupported: false };
  }

  if (productKey === 'universal_electrico') {
    const supported = unique.filter(c => UNIVERSAL_ELECTRICO_PRICES[c]);
    const unsupported = unique.filter(c => !UNIVERSAL_ELECTRICO_PRICES[c]);
    if (unsupported.length > 0) return { capacity: null, unsupported: true, requested: unique.join('/') };
    return { capacity: supported.join('/'), unsupported: false };
  }

  if (productKey === 'tanque_aquafort_beige' || productKey === 'tanque_aquafort_gris') {
    const table = productKey === 'tanque_aquafort_gris' ? AQUAFORT_GRIS_PRICES : AQUAFORT_BEIGE_PRICES;
    const supported = unique.filter(c => table[c]);
    const unsupported = unique.filter(c => !table[c]);
    if (unsupported.length > 0) return { capacity: null, unsupported: true, requested: unique.join('/') };
    return { capacity: supported.join('/'), unsupported: false };
  }

  if (productKey === 'promo_1000_beige') {
    const unsupported = unique.filter(c => c !== '1000');
    if (unsupported.length > 0) return { capacity: null, unsupported: true, requested: unique.join('/') };
    return { capacity: '1000', unsupported: false };
  }

  if (productKey === 'promo_750_beige') {
    const unsupported = unique.filter(c => c !== '750');
    if (unsupported.length > 0) return { capacity: null, unsupported: true, requested: unique.join('/') };
    return { capacity: '750', unsupported: false };
  }

  if (productKey === 'promo_500_beige') {
    const unsupported = unique.filter(c => c !== '500');
    if (unsupported.length > 0) return { capacity: null, unsupported: true, requested: unique.join('/') };
    return { capacity: '500', unsupported: false };
  }

  if (productKey === 'cisterna_anticortes') {
    const unsupported = unique.filter(c => c !== '500');
    if (unsupported.length > 0) return { capacity: null, unsupported: true, requested: unique.join('/') };
    return { capacity: '500', unsupported: false };
  }

  if (BIOKIT_FIXED_SIZE_MAP[productKey]) {
    const expected = BIOKIT_FIXED_SIZE_MAP[productKey];
    const unsupported = unique.filter(c => c !== expected);
    if (unsupported.length > 0) return { capacity: null, unsupported: true, requested: unique.join('/') };
    return { capacity: expected, unsupported: false };
  }

  if (productKey === 'biofort_catalogo') {
    const supported = unique.filter(c => BIOFORT_PRICES[c]);
    const unsupported = unique.filter(c => !BIOFORT_PRICES[c]);
    if (unsupported.length > 0) return { capacity: null, unsupported: true, requested: unique.join('/') };
    return { capacity: supported.join('/'), unsupported: false };
  }

  if (productKey === 'septica_biofort') {
    const supported = unique.filter(c => SEPTICA_BIOFORT_PRICES[c]);
    const unsupported = unique.filter(c => !SEPTICA_BIOFORT_PRICES[c]);
    if (unsupported.length > 0) return { capacity: null, unsupported: true, requested: unique.join('/') };
    return { capacity: supported.join('/'), unsupported: false };
  }

  return { capacity: null, unsupported: false };
}

export function isLineOnHold(whatsappId, nowMs = Date.now(), cfg = DEFAULT_CONFIG) {
  const holds = cfg?.line_hold_until;
  if (!holds || typeof holds !== 'object') return false;
  const raw = holds[String(whatsappId)];
  if (!raw) return false;
  const untilMs = Date.parse(raw);
  return Number.isFinite(untilMs) && nowMs < untilMs;
}

export function isNativeAutoResponderMessage(m) {
  if (!m || !m.fromMe) return false;
  if (m.userId != null) return false; // Never ignore real messages sent by a ZTicket user
  const body = String(m.body || '').trim();
  if (!body) return false;
  return (
    /cat[aá]logo\s+de\s+whatsapp:\s*wa\.me\/c\//i.test(body) ||
    /\*mensaje\s+autom[aá]tico:\*\s*las\s+llamadas\s+de\s+voz\s+y\s+video\s+est[aá]n\s+deshabil/i.test(body)
  );
}

export function isSystemOrHiddenMessage(m) {
  return (
    !m ||
    m.isDeleted ||
    m.isNote ||
    m.mediaType === 'systemEvent' ||
    /^sys-/i.test(String(m.id || '')) ||
    isNativeAutoResponderMessage(m)
  );
}

export function classifyLead({ ticket, messages, rules, nowMs = Date.now(), config = DEFAULT_CONFIG }) {
  const c = { ...DEFAULT_CONFIG, ...config };
  if (!ticket || ticket.isGroup) return { action: 'skip', reason: 'group_or_invalid' };
  if (!ticket.whatsapp?.active || ticket.whatsapp?.status !== 'CONNECTED') {
    return { action: 'skip', reason: 'line_inactive_or_disconnected' };
  }
  if (Array.isArray(c.enabled_whatsapp_ids) && c.enabled_whatsapp_ids.length && !c.enabled_whatsapp_ids.includes(Number(ticket.whatsappId))) {
    return { action: 'skip', reason: 'line_not_enabled' };
  }
  if (isLineOnHold(ticket.whatsappId, nowMs, c)) {
    return { action: 'skip', reason: 'line_on_hold' };
  }

  const allTags = [...(ticket.tags || []), ...(ticket.contact?.tags || [])]
    .map(t => String(t?.name || t || '').trim().toLowerCase());
  if (allTags.some(t => t === 'cliente' || t === 'reclamos' || t === 'nuevo cliente')) {
    return { action: 'handoff', reason: 'existing_customer_or_claim' };
  }

  const visible = (messages || []).filter(m => !isSystemOrHiddenMessage(m));
  const fromMe = visible.filter(m => m.fromMe);
  const fromCli = visible.filter(m => !m.fromMe);
  if (fromCli.length === 0) {
    return { action: 'skip', reason: 'no_client_messages' };
  }

  const inBotQueue = Boolean(c.bot_queue_id && Number(ticket.queueId) === Number(c.bot_queue_id));
  if (fromMe.length > 0) {
    // If a returning contact reopened an old ticket inside Automatizaciones (pending with unanswered client message),
    // NEVER leave it trapped in Automatizaciones — hand it off to Ventas immediately!
    const lastVisible = visible[visible.length - 1];
    if (inBotQueue && ticket.status === 'pending' && lastVisible && !lastVisible.fromMe) {
      const lastCliAt = Date.parse(lastVisible.createdAt);
      if (Number.isFinite(lastCliAt) && (nowMs - lastCliAt) < c.debounce_seconds * 1000) {
        return { action: 'wait_debounce', reason: 'debounce_active', waitUntilMs: lastCliAt + c.debounce_seconds * 1000 };
      }
      return { action: 'handoff', reason: 'returning_contact_history' };
    }
    return { action: 'skip', reason: 'already_has_outgoing_messages' };
  }

  const lastCliAt = Date.parse(fromCli[fromCli.length - 1].createdAt);
  if (Number.isFinite(lastCliAt) && (nowMs - lastCliAt) < c.debounce_seconds * 1000) {
    return { action: 'wait_debounce', reason: 'debounce_active', waitUntilMs: lastCliAt + c.debounce_seconds * 1000 };
  }

  const hasAudio = fromCli.some(m => /audio|ptt/i.test(m.mediaType || ''));
  const hasDocumentOrVideo = fromCli.some(m => /^(?:video|application|document)$/i.test(m.mediaType || ''));
  const hasBase64OrPhoto = fromCli.some(m =>
    /^data:image\//i.test(String(m.body || '').trim()) ||
    (m.mediaType === 'image' && !m.adReferral && !/^¡?hola!/i.test(String(m.body || '').trim()) && !/link:\s*https?:\/\//i.test(String(m.body || '')))
  );
  const combinedText = fromCli
    .map(m => String(m.body || '').trim())
    .filter(b => b && !/^data:image\//i.test(b))
    .join(' | ');
  const adReferral = fromCli.find(m => m.adReferral?.sourceId || m.adReferral?.title)?.adReferral || null;

  if (!combinedText && !adReferral) {
    return { action: 'handoff', reason: hasAudio ? 'audio_only' : 'media_without_text' };
  }
  if (hasAudio) {
    return { action: 'handoff', reason: 'contains_audio' };
  }
  if (hasBase64OrPhoto || hasDocumentOrVideo) {
    // Still tag product if recognizable, then hand off so human sees the photo/video/PDF the customer sent
    const activeRules = (rules || [])
      .filter(r => r.enabled)
      .filter(r => !r.whatsapp_ids?.length || r.whatsapp_ids.includes(Number(ticket.whatsappId)))
      .sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100));
    const haystack = [combinedText, adReferral?.title || '', adReferral?.body || ''].join(' ');
    const tagRule = activeRules.find(r =>
      (adReferral?.sourceId && Array.isArray(r.ad_source_ids) && r.ad_source_ids.includes(String(adReferral.sourceId))) ||
      (Array.isArray(r.trigger_patterns) && r.trigger_patterns.some(pat => new RegExp(pat, 'i').test(haystack)))
    ) || null;
    return { action: 'handoff', reason: hasBase64OrPhoto ? 'contains_client_image' : 'contains_client_media', rule: tagRule };
  }

  // Strict locality / address rule: hand off to human so shipping is answered with 100% accuracy
  const loc = mentionsLocalityOrAddress(combinedText);
  if (loc.matched) {
    // Still identify product rule (if clear) so we can tag the ticket before handoff!
    const activeRules = (rules || [])
      .filter(r => r.enabled)
      .filter(r => !r.whatsapp_ids?.length || r.whatsapp_ids.includes(Number(ticket.whatsappId)))
      .sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100));
    const haystack = [combinedText, adReferral?.title || '', adReferral?.body || ''].join(' ');
    const tagRule = activeRules.find(r =>
      (adReferral?.sourceId && Array.isArray(r.ad_source_ids) && r.ad_source_ids.includes(String(adReferral.sourceId))) ||
      (Array.isArray(r.trigger_patterns) && r.trigger_patterns.some(pat => new RegExp(pat, 'i').test(haystack)))
    ) || null;
    return { action: 'handoff', reason: 'mentions_locality', detail: loc.detail, rule: tagRule };
  }

  // Complex, off-catalog or store-location questions -> human (still preserving product tag if recognizable!)
  const extraText = stripAdBoilerplate(combinedText);
  if (extraText && MANUAL_QUERY_RE.test(extraText)) {
    const activeRulesForTag = (rules || [])
      .filter(r => r.enabled)
      .filter(r => !r.whatsapp_ids?.length || r.whatsapp_ids.includes(Number(ticket.whatsappId)))
      .sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100));
    const haystack = [combinedText, adReferral?.title || '', adReferral?.body || ''].join(' ');
    const tagRule = activeRulesForTag.find(r =>
      (adReferral?.sourceId && Array.isArray(r.ad_source_ids) && r.ad_source_ids.includes(String(adReferral.sourceId))) ||
      (Array.isArray(r.trigger_patterns) && r.trigger_patterns.some(pat => new RegExp(pat, 'i').test(haystack)))
    ) || null;
    return { action: 'handoff', reason: 'manual_query', detail: extraText.slice(0, 120), rule: tagRule };
  }

  // Match against ordered enabled rules:
  // 1) Exact ad_source_id match first (line-scoped, then cross-line) so exact Meta Ad IDs beat looser regexes.
  // 2) Line-scoped regex patterns on client text + ad title.
  // 3) Fallback regex patterns on adReferral title+body across all enabled rules (when Meta routes an ad to another active line).
  const allEnabledRules = (rules || [])
    .filter(r => r.enabled)
    .sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100));
  const activeRules = allEnabledRules
    .filter(r => !r.whatsapp_ids?.length || r.whatsapp_ids.includes(Number(ticket.whatsappId)));

  let matchedRule = null;
  if (adReferral?.sourceId) {
    const srcId = String(adReferral.sourceId);
    matchedRule =
      activeRules.find(r => Array.isArray(r.ad_source_ids) && r.ad_source_ids.includes(srcId)) ||
      allEnabledRules.find(r => Array.isArray(r.ad_source_ids) && r.ad_source_ids.includes(srcId)) ||
      null;
  }
  if (!matchedRule) {
    const triggerHaystack = [combinedText, adReferral?.title || ''].join(' ');
    for (const rule of activeRules) {
      const patterns = Array.isArray(rule.trigger_patterns) ? rule.trigger_patterns : [];
      if (patterns.some(pat => new RegExp(pat, 'i').test(triggerHaystack))) {
        matchedRule = rule;
        break;
      }
    }
  }
  if (!matchedRule && adReferral) {
    const adOnlyHaystack = [adReferral.title || '', adReferral.body || ''].join(' ');
    if (adOnlyHaystack.trim()) {
      for (const rule of allEnabledRules) {
        const patterns = Array.isArray(rule.trigger_patterns) ? rule.trigger_patterns : [];
        if (patterns.some(pat => new RegExp(pat, 'i').test(adOnlyHaystack))) {
          matchedRule = rule;
          break;
        }
      }
    }
  }

  if (!matchedRule) {
    if (!adReferral && isGenericLooseInquiry(combinedText)) {
      return {
        action: 'generic_greeting',
        reason: 'generic_loose_inquiry',
        detail: combinedText.slice(0, 120),
      };
    }
    return { action: 'handoff', reason: 'unmatched_query', detail: combinedText.slice(0, 120), needsAiReview: true, extraText };
  }

  let cap = extractRequestedCapacity(combinedText, matchedRule.product_key);
  if (cap.unsupported && (matchedRule.product_key === 'promo_1000_beige' || matchedRule.product_key === 'promo_750_beige' || matchedRule.product_key === 'promo_500_beige')) {
    const generalBeigeRule = activeRules.find(r => r.product_key === 'tanque_aquafort_beige');
    if (generalBeigeRule) {
      const beigeCap = extractRequestedCapacity(combinedText, generalBeigeRule.product_key);
      if (!beigeCap.unsupported && beigeCap.capacity) {
        matchedRule = generalBeigeRule;
        cap = beigeCap;
      }
    }
  }
  if (cap.unsupported && (matchedRule.product_key === 'biokit_500' || matchedRule.product_key === 'biokit_700') && cap.requested) {
    const targetRule = activeRules.find(r => r.product_key === `biokit_${cap.requested}`);
    if (targetRule) {
      matchedRule = targetRule;
      cap = { capacity: cap.requested, unsupported: false };
    }
  }
  if (cap.unsupported) {
    return { action: 'handoff', reason: 'unsupported_capacity', detail: cap.requested, rule: matchedRule };
  }

  const questionMsg = [...fromCli].reverse().find(m => stripAdBoilerplate(m.body || '').length > 0) || fromCli[fromCli.length - 1];
  const hasMeaningfulExtraText = Boolean(extraText && !isGenericLooseInquiry(extraText));

  return {
    action: 'welcome',
    rule: matchedRule,
    matchedSize: cap.capacity,
    adSourceId: adReferral?.sourceId || null,
    questionMsgId: questionMsg?.id || null,
    hasExtraText: hasMeaningfulExtraText,
    extraText: hasMeaningfulExtraText ? extraText : '',
  };
}

const GENERIC_LOOSE_TOKENS_RE = /(?:^|\s)(?:hola+|buenas?\s+(?:tardes?|noches?|d[ií]as?)|buen\s+d[ií]a|buenas|qu[eé]\s+tal|c[oó]mo\s+(?:est[aá]s?|est[aá]n|andan?|va)|hello|hi|saludos?|disculp[aáe]n?|perd[oó]n|por\s+favor|porfa|xfa|gracias|me\s+interesa|interesa|me\s+gustar[ií]a\s+(?:conseguir\s+)?m[aá]s\s+info(?:rmaci[oó]n)?(?:\s+sobre\s+esto)?|m[aá]s\s+info(?:rmaci[oó]n)?|info(?:rmaci[oó]n)?|lista\s+de\s+precios|precios?|valores?|presupuestos?|cat[aá]logos?|hacer\s+una\s+consulta|consultas?|consulto|quisiera\s+(?:consultar|saber(?:\s+el|\s+los)?)|quer[ií]a\s+(?:consultar|saber(?:\s+el|\s+los)?)|quiero\s+(?:consultar|saber(?:\s+el|\s+los)?)|necesito\s+(?:consultar|saber(?:\s+el|\s+los)?)|quisiera|quer[ií]a|quiero|necesito|me\s+podr[ií]a[sn]?\s+(?:pasar|dar|decir)|pueden\s+pasar(?:me)?|me\s+pas[aá][sn]?|cu[aá]nto\s+(?:sale|salen|cuesta|cuestan|est[aá]|est[aá]n|vale|valen)|a\s+cu[aá]nto(?:\s+est[aá]n?)?|qu[eé]\s+(?:precio|valor)\s+(?:tiene|tienen|est[aá]n?)|el|la|los|las|de|un|una|y|o)(?=\s|$)/gi;

export function isGenericLooseInquiry(rawText) {
  const cleaned = String(rawText || '')
    .replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}]/gu, ' ')
    .replace(/[¡!¿?.,;:|()[\]"'`~*_/-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned.length > 120) return false;
  let remaining = cleaned;
  for (let i = 0; i < 6; i++) {
    const next = remaining.replace(GENERIC_LOOSE_TOKENS_RE, ' ').replace(/\s+/g, ' ').trim();
    if (next === remaining) break;
    remaining = next;
  }
  return remaining.length === 0;
}

export const GENERIC_GREETING_FALLBACK = [
  '¡Hola! 👋 Soy *{{userName}}* de Zono Construcción. ¡Es un gusto!',
  '',
  'Para asesorarte rápido y pasarte las promos vigentes, comentame, qué estabas necesitando para tu obra?',
  '',
  '♻️ *Biodigestores y Cloacas*',
  '💧 *Tanques de Agua y Cisternas*',
  '🎨 *Pinturas Látex, Membranas*',
  '🛠️ *Escaleras y Termotanques*',
  '💡 *Otro*',
  '',
  '👇 Escribime tu consulta así te paso los precios directos.',
].join('\n');

export function buildGenericGreetingMessage({ shift, quickMessages = [] }) {
  const qm = findQuickMessage(quickMessages, 'saludos2');
  const raw = String(qm?.message || GENERIC_GREETING_FALLBACK).trim();
  const body = shift?.isPersonal
    ? raw.replace(/\{\{\s*userName\s*\}\}/gi, shift.sellerName).trim()
    : raw
        .replace(/Soy\s+\*?\{\{\s*userName\s*\}\}\*?\s+de\s+Zono\s+Construcci[oó]n/gi, 'Somos el equipo de *Zono Construcción*')
        .replace(/\{\{\s*userName\s*\}\}/gi, 'el equipo')
        .trim();
  const message1 = { body, mediaPath: null, fileName: null };
  return {
    source: qm ? `quick_message:/${String(qm.shortcut || 'saludos2').replace(/^\/+/, '')}` : 'generic_greeting_fallback',
    msg2Source: null,
    message1,
    message2: null,
    messages: [message1],
  };
}

function findQuickMessage(quickMessages, shortcut) {
  if (!shortcut || !Array.isArray(quickMessages)) return null;
  const norm = String(shortcut).replace(/^\/+/, '').trim().toLowerCase();
  return quickMessages.find(q => String(q.shortcut || '').replace(/^\/+/, '').trim().toLowerCase() === norm) || null;
}

function buildCapacitySpecText(productKey, matchedSize) {
  if (!matchedSize) return null;
  const sizes = String(matchedSize).split('/').filter(Boolean);
  if (!sizes.length) return null;

  if (productKey === 'will_cooper') {
    if (sizes.length === 1 && WILL_PRICES[sizes[0]]) {
      const s = sizes[0];
      const info = WILL_PRICES[s];
      return `El *Termotanque Eléctrico WILL de ${s} Litros* está *${info.price}* de contado contra entrega _(${info.extra})_ 💧`;
    }
    const parts = sizes.filter(s => WILL_PRICES[s]).map(s => `*${s} L:* *${WILL_PRICES[s].price}* _(${WILL_PRICES[s].extra})_`);
    if (parts.length) {
      return `En *Termotanque Eléctrico WILL* (contado contra entrega):\n• ${parts.join('\n• ')}`;
    }
  }

  if (productKey === 'universal_bigas') {
    if (sizes.length === 1 && BIGAS_PRICES[sizes[0]]) {
      const s = sizes[0];
      const info = BIGAS_PRICES[s];
      return `El *Termotanque a Gas Universal BIGAS de ${s} Litros* está *${info.price}* de contado contra entrega _(${info.extra} · 5% OFF incluido)_ 🔥`;
    }
    const parts = sizes.filter(s => BIGAS_PRICES[s]).map(s => `*${s} L:* *${BIGAS_PRICES[s].price}* _(${BIGAS_PRICES[s].extra})_`);
    if (parts.length) {
      return `En *Termotanque a Gas Universal BIGAS* (contado contra entrega, 5% OFF incluido):\n• ${parts.join('\n• ')}`;
    }
  }

  if (productKey === 'universal_electrico') {
    if (sizes.length === 1 && UNIVERSAL_ELECTRICO_PRICES[sizes[0]]) {
      const s = sizes[0];
      const info = UNIVERSAL_ELECTRICO_PRICES[s];
      return `El *Termotanque Eléctrico Universal de ${s} Litros* está *${info.price}* de contado contra entrega _(${info.extra})_ 💧`;
    }
    const parts = sizes.filter(s => UNIVERSAL_ELECTRICO_PRICES[s]).map(s => `*${s} L:* *${UNIVERSAL_ELECTRICO_PRICES[s].price}* _(${UNIVERSAL_ELECTRICO_PRICES[s].extra})_`);
    if (parts.length) {
      return `En *Termotanque Eléctrico Universal* (contado contra entrega):\n• ${parts.join('\n• ')}`;
    }
  }

  if (productKey === 'tanque_aquafort_beige' || productKey === 'tanque_aquafort_gris') {
    const table = productKey === 'tanque_aquafort_gris' ? AQUAFORT_GRIS_PRICES : AQUAFORT_BEIGE_PRICES;
    const label = productKey === 'tanque_aquafort_gris' ? 'AquaFort Tricapa Gris' : 'AquaFort Tricapa Beige';
    if (sizes.length === 1 && table[sizes[0]]) {
      const s = sizes[0];
      const info = table[s];
      return `El *Tanque ${label} de ${s} Litros* está *${info.price}* de contado contra entrega _(${info.extra})_ 💧`;
    }
    const parts = sizes.filter(s => table[s]).map(s => `*${s} L:* *${table[s].price}* _(${table[s].extra})_`);
    if (parts.length) {
      return `En *Tanques ${label}* (contado contra entrega):\n• ${parts.join('\n• ')}`;
    }
  }

  if (productKey === 'biofort_catalogo') {
    if (sizes.length === 1 && BIOFORT_PRICES[sizes[0]]) {
      const s = sizes[0];
      const info = BIOFORT_PRICES[s];
      return `El *Biodigestor BioFort de ${s} Litros* está *${info.price}* de contado contra entrega _(${info.extra})_ ♻️`;
    }
    const parts = sizes.filter(s => BIOFORT_PRICES[s]).map(s => `*${s} L:* *${BIOFORT_PRICES[s].price}* _(${BIOFORT_PRICES[s].extra})_`);
    if (parts.length) {
      return `En *Biodigestores BioFort* (contado contra entrega):\n• ${parts.join('\n• ')}`;
    }
  }

  if (productKey === 'septica_biofort') {
    if (sizes.length === 1 && SEPTICA_BIOFORT_PRICES[sizes[0]]) {
      const s = sizes[0];
      const info = SEPTICA_BIOFORT_PRICES[s];
      return `La *Cámara Séptica Reforzada BioFort de ${s} Litros* está *${info.price}* de contado contra entrega _(${info.extra})_ ♻️`;
    }
    const parts = sizes.filter(s => SEPTICA_BIOFORT_PRICES[s]).map(s => `*${s} L:* *${SEPTICA_BIOFORT_PRICES[s].price}* _(${SEPTICA_BIOFORT_PRICES[s].extra})_`);
    if (parts.length) {
      return `En *Cámaras Sépticas BioFort* (contado contra entrega):\n• ${parts.join('\n• ')}`;
    }
  }

  return null;
}

function sanitizeLegacyWarrantyText(text) {
  return String(text || '')
    .replace(/12 meses en el tanque interno\s*\(3 meses en componentes el[eé]ctricos\)\.?/gi, '12 meses de garantía oficial.')
    .replace(/\n?🛡️\s*Garant[ií]a:\s*\*?12 meses\*?\s*en el tanque interno\s*[·•|-]\s*\*?3 meses\*?\s*en componentes el[eé]ctricos\.?/gi, '')
    .trim();
}

const PAYMENT_FOOTER_LINE = '💳 *Medios de Pago:* Aceptamos Efectivo, Transferencia y Tarjetas Bancarias (3 o 6 cuotas).';

function polishMessage2(text, matchedSize) {
  let out = String(text || '').trim();
  // Avoid repeating "¡Hola!" right after Message 1 already greeted with "¡Hola! 👋"
  out = out.replace(/^¡?hola[!,.]?\s*(?:👋\s*)?/i, '');
  // If the lead already specified a capacity (e.g. 50L), don't ask "y cuántos litros buscás" again
  if (matchedSize) {
    out = out
      .replace(/\s+y\s+cu[aá]ntos\s+litros\s+busc[aá]s\?/gi, '?')
      .replace(/\s+y\s+cu[aá]ntos\s+litros\s+busc[aá]s/gi, '');
  }
  return out.trim();
}

const TANK_PROMO_SHORTCUTS = {
  tanque_aquafort_beige: { '500': 'promo500beige', '750': 'promo750beige', '1000': 'promo1000beige' },
  tanque_aquafort_gris: { '500': 'promo500', '750': 'promo750', '1000': 'promo1000' },
};

const TANK_DIMENSIONS = {
  '500': '82 cm diámetro × 100 cm alto',
  '750': '105 cm diámetro × 100 cm alto',
  '1000': '105 cm diámetro × 147 cm alto',
};

export function buildWelcomeMessages({ rule, matchedSize, quotedMsgId = null, shift, quickMessages = [] }) {
  const singleSize = matchedSize && !String(matchedSize).includes('/') ? String(matchedSize) : null;
  const tankPromoShortcut = singleSize ? TANK_PROMO_SHORTCUTS[rule.product_key]?.[singleSize] || null : null;
  const tankPromoQm = tankPromoShortcut ? findQuickMessage(quickMessages, tankPromoShortcut) : null;

  const productQm = tankPromoQm || findQuickMessage(quickMessages, rule.quick_message_shortcut);
  const saludoEnvioQm = findQuickMessage(quickMessages, 'saludoenvio');

  const productBody = sanitizeLegacyWarrantyText(productQm?.message || rule.fallback_body || '');
  const productMediaPath = productQm?.mediaPath || rule.fallback_media_path || null;
  const productFileName = productQm?.mediaName || rule.fallback_file_name || null;

  const alreadyOpensWithIntro = /^(?:💧\s*)?te\s+(?:paso|comparto)/i.test(productBody);
  const leadIn = alreadyOpensWithIntro ? '¡Hola! 👋' : '¡Hola! 👋 Te paso precios e info:';
  const needsPaymentLine = !/medios\s+de\s+pago/i.test(productBody) && !/3\s*(?:o|y)\s*6\s*cuotas/i.test(productBody);
  const msg1Body = [leadIn, productBody, needsPaymentLine ? PAYMENT_FOOTER_LINE : ''].filter(Boolean).join('\n\n').trim();
  const message1 = {
    body: msg1Body,
    mediaPath: productMediaPath,
    fileName: productFileName,
  };

  const offHoursWhen = shift.resumeLabel
    ? `retomamos ${shift.resumeLabel}, y un asesor`
    : 'apenas ingrese un asesor';

  // When a tank lead specifically asks for 500L, 750L, or 1000L, upgrade Message 1 directly to the
  // dedicated 3-option promo card (Solo / + Flotante / Combo con Base Mallada) and follow up with
  // a single quoted Message 2 giving dimensions + asking which of the 3 options and locality.
  if (tankPromoQm && singleSize) {
    const dimText = TANK_DIMENSIONS[singleSize] ? ` El de *${singleSize} Litros* mide *${TANK_DIMENSIONS[singleSize]}*.` : '';
    const msg2Body = shift.isPersonal
      ? `Soy *${shift.sellerName}* de Zono Construcción 😊${dimText}\n¿Cuál de las 3 opciones te sirve más y de qué localidad sos? Así chequeo si entra con envío gratis 🚚👇`
      : `Somos el equipo de *Zono Construcción* 😊${dimText}\nEn este momento estamos fuera de horario de atención (${shift.resumeLabel ? `retomamos ${shift.resumeLabel}` : 'apenas ingrese un asesor te respondemos'}). Dejanos qué opción te interesa y tu *localidad* así te confirmamos si entra con envío gratis 🚚👇`;
    const message2 = {
      body: msg2Body,
      ...(quotedMsgId ? { quotedMsgId } : {}),
    };
    return {
      source: `quick_message:/${String(tankPromoQm.shortcut || tankPromoShortcut).replace(/^\/+/, '')}`,
      msg2Source: 'quoted_tank_promo_options',
      message1,
      message2,
      messages: [message1, message2],
    };
  }

  // If the lead requested a specific capacity supported by the catalog, send 3 crisp messages:
  //   1) Clean card + full list
  //   2) Quoted reply with seller intro ("Soy Jazmín...") + exact spec & dimensions of requested size
  //   3) Short 1-line locality CTA (no repeated seller intro!)
  const specText = buildCapacitySpecText(rule.product_key, matchedSize);
  if (specText) {
    const intro = shift.isPersonal
      ? `Soy *${shift.sellerName}* de Zono Construcción 😊`
      : 'Somos el equipo de *Zono Construcción* 😊';
    const message2 = {
      body: `${intro} ${specText}`.trim(),
      ...(quotedMsgId ? { quotedMsgId } : {}),
    };
    const message3 = {
      body: shift.isPersonal
        ? '¿De qué localidad sos? Así chequeo si entra con envío gratis 🚚👇'
        : `En este momento estamos fuera de horario de atención, pero mientras podés ir chusmeando la info. Dejanos tu *localidad* así ${offHoursWhen} chequea si entra con envío gratis 🚚👇`,
    };
    return {
      source: productQm ? `quick_message:/${String(productQm.shortcut || '').replace(/^\/+/, '')}` : 'rule_fallback',
      msg2Source: 'quoted_spec_with_intro',
      message1,
      message2,
      message3,
      messages: [message1, message2, message3],
    };
  }

  // Fixed-size promo rules (e.g. Cisterna 500L, Promo 1000L Beige, Promo 750L Beige) already know the capacity,
  // so Message 2 doesn't ask "y cuántos litros buscás?" redundantly.
  const hasKnownSize = Boolean(matchedSize || FIXED_SIZE_PRODUCT_KEYS.has(rule.product_key));

  // If the product quick message already asks for locality directly, keep Message 2 crisp and ALWAYS in question format.
  const productAlreadyAsksLocality = /env[ií]o\s+gratis/i.test(productBody) && /localidad/i.test(productBody);
  const isMiamiCombo = rule.product_key === 'miami_combo';

  let msg2Body;
  let msg2Source;
  if (isMiamiCombo && shift.isPersonal) {
    msg2Body = `Soy *${shift.sellerName}* de Zono Construcción 😊\n¿Qué opción y color preferís, y de qué localidad sos? Así chequeo si entra con envío gratis 🚚👇`;
    msg2Source = 'short_saludo_template';
  } else if (productAlreadyAsksLocality) {
    msg2Body = shift.isPersonal
      ? `Soy *${shift.sellerName}* de Zono Construcción 😊\n${hasKnownSize ? '¿De qué localidad sos? Así chequeo si entra con envío gratis 🚚👇' : '¿De qué localidad sos y cuántos litros buscás? Así chequeo si entra con envío gratis 🚚👇'}`
      : hasKnownSize
        ? `Somos el equipo de *Zono Construcción* 😊\nEn este momento estamos fuera de horario de atención, pero mientras podés ir chusmeando las opciones y precios. Dejanos tu *localidad* así ${offHoursWhen} chequea si entra con envío gratis 🚚👇`
        : `Somos el equipo de *Zono Construcción* 😊\nEn este momento estamos fuera de horario de atención, pero mientras podés ir chusmeando el listado de precios y litrajes. Dejanos tu *localidad* y *cuántos litros* buscás así ${offHoursWhen} chequea si entra con envío gratis 🚚👇`;
    msg2Source = 'compact_intro';
  } else if (saludoEnvioQm?.message && shift.isPersonal) {
    msg2Body = saludoEnvioQm.message
      .replace(/\{\{\s*userName\s*\}\}/gi, shift.sellerName)
      .trim();
    msg2Source = `quick_message:/${String(saludoEnvioQm.shortcut || 'saludoenvio').replace(/^\/+/, '')}`;
  } else {
    const offHoursAsk = hasKnownSize
      ? `En este momento estamos fuera de horario de atención, pero mientras podés ir chusmeando las opciones y precios. Dejanos tu *localidad* así ${offHoursWhen} chequea si entra con envío gratis 🚚👇`
      : `En este momento estamos fuera de horario de atención, pero mientras podés ir chusmeando el listado de precios y litrajes. Dejanos tu *localidad* y *cuántos litros* buscás así ${offHoursWhen} chequea si entra con envío gratis 🚚👇`;
    msg2Body = shift.isPersonal
      ? `Soy *${shift.sellerName}* de Zono Construcción 😊\n${hasKnownSize ? '¿De qué localidad sos? Así chequeo si entra con envío gratis 🚚👇' : '¿De qué localidad sos y cuántos litros buscás? Así chequeo si entra con envío gratis 🚚👇'}`
      : `Somos el equipo de *Zono Construcción* 😊\n${offHoursAsk}`;
    msg2Source = 'short_saludo_template';
  }
  msg2Body = polishMessage2(msg2Body, hasKnownSize);
  const message2 = { body: msg2Body };

  return {
    source: productQm ? `quick_message:/${String(productQm.shortcut || '').replace(/^\/+/, '')}` : 'rule_fallback',
    msg2Source,
    message1,
    message2,
    messages: [message1, message2],
  };
}

export function resolveSpintax(text, seed = 0) {
  let step = Math.abs(Number(seed) || 0);
  return String(text || '').replace(/\{([^{}]+)\}/g, (_m, group) => {
    const opts = group.split('|').map(s => s.trim()).filter(Boolean);
    if (!opts.length) return '';
    const pick = opts[step % opts.length];
    step += 7;
    return pick;
  });
}

const INSIST1_VARIANTS = [
  '¡Hola! ¿Tuviste oportunidad de ver la propuesta?\n\nSi me comentás de qué localidad sos, te confirmo si tenés *envío gratis* y qué días pasamos 🚚',
  '¡Buenas! Paso por acá para ver si pudiste mirar la info.\n\n¿Te quedó alguna duda puntual o querés que chequeemos envío sin cargo a tu localidad? 👇',
  '¡Hola nuevamente! ¿Pudiste ver los precios que te pasé?\n\nDecime de qué localidad sos y te confirmo si entra con *envío gratis* 🚚',
];

export function buildInsist1Message({ numericId, shift, quickMessages = [], signedSellerName = null, nowMs = Date.now() }) {
  // If the welcome was sent off-hours as neutral "Equipo Zono" and now a personal seller is on shift,
  // introduce the seller warmly by name instead of sending a cold generic /Insistencia1!
  const wasOffHoursWelcome = /^equipo\s+zono$/i.test(String(signedSellerName || '').trim());
  if (wasOffHoursWelcome && shift?.isPersonal && shift?.sellerName) {
    const seller = shift.sellerName;
    const localHour = getLocalParts(nowMs).hour;
    const morningGreet = localHour < 12 ? '¡Buen día!' : '¡Hola!';
    const variants = [
      `¡Hola! Soy *${seller}* de Zono Construcción 😊 ¿Pudiste ver la info que te dejamos? Decime de qué localidad sos así te confirmo si entrás con *envío gratis* 🚚👇`,
      `${morningGreet} Te escribe *${seller}* de Zono Construcción 😊 ¿Llegaste a ver los precios que te pasamos? Pasame tu localidad y chequeo si tenés *envío gratis* 🚚👇`,
      `¡Hola! Soy *${seller}* de Zono Construcción 🙌 ¿Pudiste chusmear la info que te enviamos? Si me decís de qué localidad sos, te confirmo si entra con *envío sin cargo* 🚚👇`,
    ];
    return variants[Math.abs(Number(numericId) || 0) % variants.length];
  }

  const qm = findQuickMessage(quickMessages, 'Insistencia1');
  if (qm?.message) {
    const expanded = resolveSpintax(qm.message, numericId).replace(/\{\{\s*userName\s*\}\}/gi, shift?.sellerName || 'Zono Construcción');
    return expanded.trim();
  }
  const idx = Math.abs(Number(numericId) || 0) % INSIST1_VARIANTS.length;
  const text = INSIST1_VARIANTS[idx];
  if (shift?.isPersonal && idx === 0) {
    return `¡Hola! Te habla *${shift.sellerName}* de Zono Construcción 😊 ¿Tuviste oportunidad de ver la propuesta?\n\nSi me comentás de qué localidad sos, te confirmo si tenés *envío gratis* y qué días pasamos 🚚`;
  }
  return text;
}

const MANUAL_INSIST1_PATTERNS = [
  /tuviste\s+oportunidad\s+de\s+ver\s+la\s+propuesta/i,
  /pudiste\s+chusmear\s+la\s+propuesta/i,
  /llegaste\s+a\s+revisar\s+la\s+propuesta/i,
  /pudiste\s+darle\s+una\s+mirada\s+a\s+la\s+propuesta/i,
  /tuviste\s+un\s+ratito\s+para\s+ver\s+la\s+propuesta/i,
  /pudiste\s+ver\s+la\s+info\s+que\s+te\s+dejamos/i,
  /llegaste\s+a\s+ver\s+los\s+precios\s+que\s+te\s+pasamos/i,
  /pudiste\s+chusmear\s+la\s+info\s+que\s+te\s+enviamos/i,
];

// Detects whether an outgoing seller message matches ZTicket's /Insistencia1 template (including live spintax options).
export function matchesInsist1Message(body, quickMessages = []) {
  const clean = String(body || '').replace(/\s+/g, ' ').trim();
  if (!clean || clean.length > 420) return false;
  if (MANUAL_INSIST1_PATTERNS.some(re => re.test(clean))) return true;

  const qm = findQuickMessage(quickMessages, 'Insistencia1');
  if (qm?.message) {
    const groups = [...qm.message.matchAll(/\{([^{}]+)\}/g)]
      .map(m => m[1].split('|').map(s => s.trim()).filter(s => s.length >= 16));
    // Require matching at least one distinctive non-greeting phrase group (e.g. proposal/follow-up question)
    const distinctiveGroups = groups.filter(opts => !opts.every(o => /^(?:¡?hola|¡?buenas|qu[eé]\s+tal)/i.test(o)));
    if (distinctiveGroups.length && distinctiveGroups.some(opts => opts.some(o => clean.toLowerCase().includes(o.toLowerCase())))) {
      return true;
    }
  }
  return false;
}

export function buildInsist2Message({ rule, numericId = 0, quickMessages = [], manualMode = false }) {
  if (manualMode || !rule) {
    const qm2 = findQuickMessage(quickMessages, 'Insistencia2');
    const body = qm2?.message
      ? resolveSpintax(qm2.message, numericId).trim()
      : '¡Hola nuevamente! ¿Pudiste ver la info que te pasé? Cualquier duda acá estoy para ayudarte 😊';
    return { body, mediaPath: qm2?.mediaPath || null, fileName: qm2?.mediaName || null };
  }
  const qm = findQuickMessage(quickMessages, rule?.insist2_quick_message_shortcut);
  const rawBody = sanitizeLegacyWarrantyText(
    qm?.message || rule?.insist2_body || '¡Hola de nuevo! 😊 Cualquier duda con medidas, instalación o entrega, acá estamos para ayudarte. Recordá que abonás al recibir (sin seña).'
  );
  const isCroquis = /^croquis/i.test(String(rule?.insist2_quick_message_shortcut || ''));
  const intro = isCroquis
    ? '¡Hola de nuevo! 😊 Te dejo a mano el croquis de instalación para que veas qué simple es conectarlo:'
    : '¡Hola de nuevo! 😊 Te dejo a mano las medidas por si estabas midiendo el lugar:';
  const body = qm?.message
    ? `${intro}\n\n${rawBody}\n\nRecordá que *abonás recién al recibir en tu domicilio (sin señas)* 🚚 Cualquier duda acá estoy 👇`
    : rawBody;
  const mediaPath = qm?.mediaPath || rule?.insist2_media_path || null;
  const fileName = qm?.mediaName || rule?.insist2_file_name || null;
  return { body, mediaPath, fileName };
}

// Inspects live messages of an already-tracked ticket to detect client reply or human intervention AFTER sinceMs.
export function inspectTrackedConversation({ messages, botMessageIds = [], sinceMs }) {
  const botSet = new Set(botMessageIds || []);
  const visible = (messages || []).filter(m => !isSystemOrHiddenMessage(m));

  const clientReplied = visible.some(m => !m.fromMe && Date.parse(m.createdAt) > sinceMs);
  if (clientReplied) return { status: 'client_replied' };

  const humanIntervened = visible.some(m => m.fromMe && !botSet.has(m.id) && Date.parse(m.createdAt) > sinceMs);
  if (humanIntervened) return { status: 'human_intervened' };

  return { status: 'silent' };
}

export function formatDailyReport(summary, nowMs = Date.now()) {
  const { stamp } = getLocalParts(nowMs);
  const modeLabel = summary.dryRun ? 'MODO SOMBRA (dry-run)' : 'EN VIVO';
  return [
    `🤖 Automatización Leads ZTicket · ${stamp}`,
    `Modo: ${modeLabel}`,
    `• Evaluados: ${summary.scanned}`,
    `• Bienvenidas (2 msgs): ${summary.welcomed}`,
    `• Insistencia 1: ${summary.insist1Sent}`,
    `• Insistencia 2 (valor): ${summary.insist2Sent}`,
    `• Derivados a asesor: ${summary.handedOff} (localidad: ${summary.handedOffLocality || 0}, respondieron: ${summary.handedOffReplied || 0})`,
    `• Auto-cerrados sin respuesta: ${summary.autoClosed}`,
    `• En espera debounce: ${summary.waitingDebounce} · Errores: ${summary.errors}`,
  ].join('\n');
}
