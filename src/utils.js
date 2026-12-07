export function formatINR(value) {
  const num = Number(value) || 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(num);
}

export function formatDateShort(iso) {
  if (!iso) return '-';
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  const dt = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatDateTimeShort(iso) {
  if (!iso) return '-';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function todayISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addMonthsISO(iso, months = 1) {
  const parts = String(iso || '').split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return todayISO();
  const [y, m, d] = parts;
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

export function addOneMonthISO(iso) {
  return addMonthsISO(iso, 1);
}

const LEGACY_DEFAULT_TEMPLATE =
  'Hi {{name}}, your PG rent for Room {{room}} ({{start_date}} to {{end_date}}) is due. Total: ₹{{rent}}, Paid: ₹{{paid}}, Balance Due: ₹{{balance}}. Please pay by {{end_date}}. Thank you!';

export function getDueTimingPhrase(daysLeft) {
  const days = Number(daysLeft ?? 0);
  if (days < 0) {
    const abs = Math.abs(days);
    return `overdue by ${abs} day${abs === 1 ? '' : 's'}`;
  }
  if (days === 0) return 'due today';
  if (days === 1) return 'due in 1 day (tomorrow)';
  return `due in ${days} days`;
}

export function buildReminderMessage(tenant, template) {
  const daysLeft = Number(tenant.days_left ?? 0);
  const duePhrase = getDueTimingPhrase(daysLeft);
  const hasBalance = Number(tenant.balance_amount ?? 0) > 0;

  const balanceTemplate =
    daysLeft < 0
      ? 'Hi {{name}}, your PG rent for Room {{room}} ({{start_date}} to {{end_date}}) is {{due_status}} (ended {{end_date}}). Total: ₹{{rent}}, Paid: ₹{{paid}}, Balance Due: ₹{{balance}}. Please pay at the earliest. Thank you!'
      : 'Hi {{name}}, reminder: your PG rent for Room {{room}} ({{start_date}} to {{end_date}}) is {{due_status}} on {{end_date}}. Total: ₹{{rent}}, Paid: ₹{{paid}}, Balance Due: ₹{{balance}}. Please pay on time. Thank you!';

  const renewalTemplate =
    daysLeft < 0
      ? 'Hi {{name}}, your PG rent period for Room {{room}} ({{start_date}} to {{end_date}}) is {{due_status}} (ended {{end_date}}). Next month rent (₹{{rent}}) is due. Please renew at the earliest. Thank you!'
      : 'Hi {{name}}, reminder: your PG rent period for Room {{room}} ({{start_date}} to {{end_date}}) is {{due_status}} on {{end_date}}. Next month rent (₹{{rent}}) will be due soon. Thank you!';

  const isCustomTemplate = Boolean(template && template.trim() && template.trim() !== LEGACY_DEFAULT_TEMPLATE);
  const raw = !hasBalance && !isCustomTemplate
    ? renewalTemplate
    : isCustomTemplate
    ? template
    : balanceTemplate;

  return raw
    .replaceAll('{{name}}', tenant.name || '')
    .replaceAll('{{room}}', tenant.room_number || '')
    .replaceAll('{{start_date}}', formatDateShort(tenant.cycle_start_date))
    .replaceAll('{{end_date}}', formatDateShort(tenant.cycle_end_date))
    .replaceAll('{{rent}}', String(tenant.rent_amount ?? 0))
    .replaceAll('{{paid}}', String(tenant.paid_amount ?? 0))
    .replaceAll('{{balance}}', String(tenant.balance_amount ?? 0))
    .replaceAll('{{days_left}}', String(daysLeft))
    .replaceAll('{{due_status}}', duePhrase);
}

export function isMobileDevice() {
  return typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
}

export function buildWhatsAppUrl(tenant, template, options = {}) {
  const digits = String(tenant.phone || '').replace(/\D/g, '');
  const waPhone = digits.length === 10 ? `91${digits}` : digits;
  const encodedMsg = encodeURIComponent(buildReminderMessage(tenant, template));
  const mode = options.mode || 'auto';
  const mobile = options.isMobile !== undefined ? options.isMobile : isMobileDevice();

  if (mode === 'app' || (mode === 'auto' && mobile)) {
    return `whatsapp://send?phone=${waPhone}&text=${encodedMsg}`;
  }
  return `https://web.whatsapp.com/send?phone=${waPhone}&text=${encodedMsg}`;
}

export function openWhatsAppChat(tenant, template, mode = 'auto') {
  const url = buildWhatsAppUrl(tenant, template, { mode });
  if (url.startsWith('whatsapp://')) {
    const digits = String(tenant.phone || '').replace(/\D/g, '');
    const waPhone = digits.length === 10 ? `91${digits}` : digits;
    const encodedMsg = encodeURIComponent(buildReminderMessage(tenant, template));
    const fallbackUrl =
      mode === 'app' && !isMobileDevice()
        ? `https://web.whatsapp.com/send?phone=${waPhone}&text=${encodedMsg}`
        : `https://api.whatsapp.com/send?phone=${waPhone}&text=${encodedMsg}`;

    let leftPage = false;
    const onBlurOrHide = () => {
      leftPage = true;
    };
    window.addEventListener('blur', onBlurOrHide, { once: true });
    document.addEventListener('visibilitychange', onBlurOrHide, { once: true });
    window.location.href = url;

    setTimeout(() => {
      window.removeEventListener('blur', onBlurOrHide);
      document.removeEventListener('visibilitychange', onBlurOrHide);
      if (!leftPage && document.visibilityState === 'visible') {
        window.open(fallbackUrl, '_blank', 'noopener,noreferrer');
      }
    }, 1200);
    return;
  }

  window.open(url, '_blank', 'noopener,noreferrer');
}

export function formatResidentNumbersList(tenants = []) {
  const seen = new Set();
  const lines = [];
  for (const t of tenants) {
    if (t.status && t.status !== 'active') continue;
    const digits = String(t.phone || '').replace(/\D/g, '');
    if (!digits || seen.has(digits)) continue;
    seen.add(digits);
    const formatted = digits.length === 10 ? `+91 ${digits}` : `+${digits}`;
    lines.push(`${t.name} (Room ${t.room_number || '-'}): ${formatted}`);
  }
  return lines;
}

export function getDaysLabel(daysLeft) {
  if (daysLeft < 0) {
    const abs = Math.abs(daysLeft);
    return `Overdue by ${abs} day${abs === 1 ? '' : 's'}`;
  }
  if (daysLeft === 0) return 'Ends today';
  if (daysLeft === 1) return 'Ends tomorrow (1 day left)';
  return `${daysLeft} days left`;
}

export function getDeviceLabel() {
  const ua = navigator.userAgent || '';
  if (/Android/i.test(ua)) return 'Android Phone';
  if (/iPhone|iPad/i.test(ua)) return 'iPhone / iPad';
  if (/Windows/i.test(ua)) return 'Windows PC';
  if (/Mac/i.test(ua)) return 'Mac';
  return 'Web Browser';
}
