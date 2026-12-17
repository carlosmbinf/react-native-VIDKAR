// Utilidades de presentacion compartidas por la UI de chat.

const AVATAR_COLORS = [
  '#0d9488', '#2563eb', '#7c3aed', '#db2777', '#ea580c',
  '#16a34a', '#0891b2', '#9333ea', '#c2410c', '#4f46e5',
];

export function displayName(nameOrJid) {
  return (nameOrJid || '').replace(/@.*/, '') || '?';
}

// Nombre visible de un peer: alias si existe; si no, su numero formateado.
export function peerLabel(name, jid) {
  const n = displayName(name || jid);
  return /^\d{8,15}$/.test(n) ? formatPhone(n) : n;
}

export function initials(nameOrJid) {
  const name = displayName(nameOrJid).trim();
  if (/^\+?[\d\s]+$/.test(name)) return name.replace(/\D/g, "").slice(-2);
  const parts = name.replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return (parts[0] || name).slice(0, 2).toUpperCase();
}

export function avatarColor(key) {
  const s = String(key || '');
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return AVATAR_COLORS[Math.abs(h) % AVATAR_COLORS.length];
}

// Formatea un numero cubano 53XXXXXXXX como +53 5XXX XXXX; otros quedan con +.
export function formatPhone(value) {
  const d = String(value || '').replace(/[^\d]/g, '');
  if (!d) return '';
  if (d.startsWith('53') && d.length === 10) return `+53 ${d.slice(2, 6)} ${d.slice(6)}`;
  return `+${d}`;
}

function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function dayDiff(ts) {
  return Math.round((startOfDay(new Date()) - startOfDay(ts)) / 86400000);
}

export function fmtTime(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

// Hora corta para la lista de conversaciones: hoy -> hora, ayer, dia de semana, fecha.
export function fmtListTime(ts) {
  if (!ts) return '';
  const diff = dayDiff(ts);
  if (diff === 0) return fmtTime(ts);
  if (diff === 1) return 'Ayer';
  if (diff < 7) return new Date(ts).toLocaleDateString('es', { weekday: 'short' });
  return new Date(ts).toLocaleDateString('es', { day: '2-digit', month: '2-digit', year: '2-digit' });
}

// Etiqueta de separador de dia dentro de la conversacion.
export function fmtDayLabel(ts) {
  const diff = dayDiff(ts);
  if (diff === 0) return 'Hoy';
  if (diff === 1) return 'Ayer';
  const d = new Date(ts);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  const label = d.toLocaleDateString('es', {
    weekday: diff < 7 ? 'long' : undefined,
    day: 'numeric',
    month: 'long',
    year: sameYear ? undefined : 'numeric',
  });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

// "últ. vez hoy a las 13:05", "ayer a las 09:12", "el 3 de dic a las 18:40".
export function fmtLastSeen(ts) {
  if (!ts) return '';
  const diff = dayDiff(ts);
  const time = fmtTime(ts);
  if (diff <= 0) return `últ. vez hoy a las ${time}`;
  if (diff === 1) return `últ. vez ayer a las ${time}`;
  const d = new Date(ts);
  const date = d.toLocaleDateString('es', {
    day: 'numeric',
    month: 'short',
    year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
  });
  return `últ. vez el ${date} a las ${time}`;
}

export function sameDay(a, b) {
  return startOfDay(a).getTime() === startOfDay(b).getTime();
}

// Conectado = cualquier presencia distinta de unavailable (incluye ausente / no molestar).
export function isOnline(presence) {
  return !!presence && presence !== 'unavailable';
}

export function presenceLabel(presence) {
  switch (presence) {
    case 'available': return 'en línea';
    case 'away': return 'ausente';
    case 'dnd': return 'no molestar';
    case 'xa': return 'ausente';
    default: return '';
  }
}

export function toJid(input, domain = 'im.todus.cu') {
  const v = String(input || '').trim();
  if (!v) return null;
  if (v.includes('@')) return v;
  const digits = v.replace(/[^\d]/g, '');
  return digits ? `${digits}@${domain}` : null;
}
