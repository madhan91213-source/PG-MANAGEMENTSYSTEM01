export function getLocalTodayISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseISODate(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) {
    return null;
  }
  return dt;
}

export function addOneMonthISO(iso) {
  const dt = parseISODate(iso);
  if (!dt) return getLocalTodayISO();
  const y = dt.getUTCFullYear();
  const m = dt.getUTCMonth();
  const d = dt.getUTCDate();
  const target = new Date(Date.UTC(y, m + 1, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

export function diffDaysISO(fromISO, toISO) {
  const a = parseISODate(fromISO);
  const b = parseISODate(toISO);
  if (!a || !b) return 0;
  return Math.round((b.getTime() - a.getTime()) / (24 * 60 * 60 * 1000));
}

export function calculateStayDuration(startISO, endISO) {
  const start = parseISODate(startISO);
  const end = parseISODate(endISO);
  if (!start || !end || end < start) {
    return { days: 0, months: 0, label: '0 days' };
  }
  const totalDays = Math.max(0, Math.round((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000)));
  let months =
    (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + (end.getUTCMonth() - start.getUTCMonth());
  let anchor = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + months, start.getUTCDate()));
  if (anchor > end) {
    months -= 1;
    anchor = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + months, start.getUTCDate()));
  }
  const remDays = Math.max(0, Math.round((end.getTime() - anchor.getTime()) / (24 * 60 * 60 * 1000)));
  const parts = [];
  if (months > 0) parts.push(`${months} month${months === 1 ? '' : 's'}`);
  if (remDays > 0 || parts.length === 0) parts.push(`${remDays} day${remDays === 1 ? '' : 's'}`);
  return {
    days: totalDays,
    months,
    label: parts.join(' '),
  };
}

export function enrichTenantWithRentStatus(tenant, alertDays = 7, todayISO = getLocalTodayISO()) {
  const rent = Number(tenant.rent_amount) || 0;
  const paid = Number(tenant.paid_amount) || 0;
  const balance = Math.max(0, Math.round((rent - paid) * 100) / 100);
  const daysLeft = diffDaysISO(todayISO, tenant.cycle_end_date);
  const stayEnd = tenant.status === 'vacated' && tenant.vacated_date ? tenant.vacated_date : todayISO;
  const stay = calculateStayDuration(tenant.joining_date, stayEnd);

  const paymentStatus = balance <= 0 ? 'paid' : 'unpaid';

  let dueUrgency = 'ok';
  if (tenant.status === 'active') {
    if (daysLeft < 0) {
      dueUrgency = 'overdue';
    } else if (daysLeft <= alertDays) {
      dueUrgency = 'due_soon';
    } else if (balance > 0) {
      dueUrgency = 'upcoming';
    }
  }

  return {
    ...tenant,
    rent_amount: rent,
    paid_amount: paid,
    advance_amount: Number(tenant.advance_amount) || 0,
    balance_amount: balance,
    days_left: daysLeft,
    stay_days: stay.days,
    stay_months: stay.months,
    stay_duration: stay.label,
    total_paid_all_time:
      tenant.total_paid_all_time !== undefined ? Number(tenant.total_paid_all_time) || 0 : paid,
    payment_count: tenant.payment_count !== undefined ? Number(tenant.payment_count) || 0 : 0,
    roommates: tenant.roommates || '',
    payment_status: paymentStatus,
    due_urgency: dueUrgency,
    is_due_alert: tenant.status === 'active' && daysLeft <= alertDays,
  };
}
