import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BedDouble,
  BellRing,
  Check,
  IndianRupee,
  MessageCircle,
  Phone,
  ShieldAlert,
  X,
} from 'lucide-react';
import { apiRequest } from '../api.js';
import { formatDateShort, formatDateTimeShort, formatINR, getDaysLabel, openWhatsAppChat } from '../utils.js';
import { RentmateSpinner } from './RentmateEmblem.jsx';

function CircleGauge({ percent, colorClass = 'ring--primary', label, sublabel }) {
  const safePct = Math.max(0, Math.min(100, Math.round(percent || 0)));
  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (safePct / 100) * circumference;

  return (
    <div className="gauge-wrap">
      <svg className="gauge-svg" viewBox="0 0 96 96" role="img" aria-label={`${label}: ${safePct}%`}>
        <circle className="gauge-track" cx="48" cy="48" r={radius} />
        <circle
          className={`gauge-progress ${colorClass}`}
          cx="48"
          cy="48"
          r={radius}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <div className="gauge-center">
        <span className="gauge-pct">{safePct}%</span>
        {sublabel && <span className="gauge-sub">{sublabel}</span>}
      </div>
    </div>
  );
}

export default function DashboardTab({
  dashboard,
  rooms = [],
  tenants = [],
  isAdmin = false,
  whatsappTemplate,
  whatsappMode = 'auto',
  onOpenPayment,
  onAddPersonToRoom,
  onRefresh,
  onGoToTab,
  onOpenGroupModal,
  browserNotifState,
  onEnableBrowserNotif,
}) {
  const [listFilter, setListFilter] = useState('due'); // 'due' | 'unpaid' | 'paid' | 'all'
  const userPickedFilterRef = useRef(false);
  const [actionError, setActionError] = useState('');

  const activeTenants = useMemo(() => tenants.filter((t) => t.status === 'active'), [tenants]);

  const counts = useMemo(() => {
    return {
      due: activeTenants.filter((t) => t.is_due_alert).length,
      unpaid: activeTenants.filter((t) => t.payment_status === 'unpaid').length,
      paid: activeTenants.filter((t) => t.payment_status === 'paid').length,
      all: activeTenants.length,
    };
  }, [activeTenants]);

  useEffect(() => {
    if (userPickedFilterRef.current || activeTenants.length === 0) return;
    if (counts.due > 0) setListFilter('due');
    else if (counts.unpaid > 0) setListFilter('unpaid');
    else setListFilter('all');
  }, [activeTenants.length, counts.due, counts.unpaid]);

  function selectFilter(next) {
    userPickedFilterRef.current = true;
    setListFilter(next);
  }

  const displayedTenants = useMemo(() => {
    if (listFilter === 'due') return dashboard?.dueAlerts || activeTenants.filter((t) => t.is_due_alert);
    if (listFilter === 'unpaid') return activeTenants.filter((t) => t.payment_status === 'unpaid');
    if (listFilter === 'paid') return activeTenants.filter((t) => t.payment_status === 'paid');
    return activeTenants;
  }, [listFilter, dashboard?.dueAlerts, activeTenants]);

  if (!dashboard) {
    return (
      <div className="panel loading-panel">
        <RentmateSpinner size="md" label="Loading dashboard..." />
      </div>
    );
  }

  const { stats, pendingRequests, alertDays } = dashboard;

  const occupancyPct = stats.totalCapacity > 0 ? (stats.totalOccupied / stats.totalCapacity) * 100 : 0;
  const collectionPct = stats.totalExpectedRent > 0 ? (stats.collectedThisCycle / stats.totalExpectedRent) * 100 : 0;
  const dueTotalCount = stats.dueSoonCount + stats.overdueCount;

  async function handleAdminDecision(userId, action) {
    setActionError('');
    try {
      await apiRequest(`/api/admin/users/${userId}/decision`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      onRefresh();
    } catch (err) {
      setActionError(err.message);
    }
  }

  async function handleSendWhatsApp(tenant) {
    openWhatsAppChat(tenant, whatsappTemplate, whatsappMode);
    try {
      await apiRequest(`/api/tenants/${tenant.id}/reminded`, { method: 'POST' });
      onRefresh();
    } catch {
      // non-blocking
    }
  }

  return (
    <div className="stack-lg">
      {!isAdmin && (
        <div className="helper-banner" role="status">
          <strong>View-Only Mode:</strong> You can view all PG rooms, occupancy, residents, and due alerts. Only Admins can add, edit, or delete records.
        </div>
      )}

      {/* Pending Admin Access Requests Banner */}
      {isAdmin && pendingRequests.length > 0 && (
        <section className="alert-banner alert-banner--admin" aria-label="Pending admin access requests">
          <div className="alert-banner-header">
            <div className="alert-title-row">
              <ShieldAlert size={20} />
              <h2>Admin Access Requests ({pendingRequests.length})</h2>
            </div>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => onGoToTab('access')}>
              Open Requests Page <ArrowRight size={15} />
            </button>
          </div>
          {actionError && (
            <div className="form-error" role="alert">
              {actionError}
            </div>
          )}
          <div className="request-list">
            {pendingRequests.map((req) => (
              <div key={req.id} className="request-card">
                <div>
                  <strong>{req.name}</strong> logged in with phone <code>{req.phone}</code>
                  <div className="muted tiny">
                    {req.device_info || 'Web browser'} • {formatDateTimeShort(req.created_at)}
                  </div>
                </div>
                <div className="btn-row">
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => handleAdminDecision(req.id, 'approve')}
                  >
                    <Check size={16} /> Grant Access
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger-outline"
                    onClick={() => handleAdminDecision(req.id, 'reject')}
                  >
                    <X size={16} /> Deny
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Dynamic Circular Gauges + Due Summary */}
      <section className="dash-hero-grid" aria-label="PG live occupancy and rent metrics">
        <article className="gauge-card">
          <CircleGauge
            percent={occupancyPct}
            colorClass="ring--primary"
            label="Room Occupancy"
            sublabel="Full"
          />
          <div className="gauge-info">
            <span className="kpi-label">Bed Occupancy</span>
            <div className="kpi-value">
              {stats.totalOccupied} / {stats.totalCapacity} Beds
            </div>
            <div className="kpi-sub">
              {stats.availableBeds} vacant bed{stats.availableBeds === 1 ? '' : 's'} across {stats.totalRooms} room
              {stats.totalRooms === 1 ? '' : 's'}
            </div>
            <button type="button" className="link-btn small dash-card-link" onClick={() => onGoToTab('rooms')}>
              {isAdmin ? 'Manage Rooms' : 'View Rooms'} <ArrowRight size={14} />
            </button>
          </div>
        </article>

        <article className="gauge-card">
          <CircleGauge
            percent={collectionPct}
            colorClass={collectionPct >= 80 ? 'ring--success' : 'ring--warn'}
            label="Rent Collected"
            sublabel="Paid"
          />
          <div className="gauge-info">
            <span className="kpi-label">Rent Collection</span>
            <div className="kpi-value">{formatINR(stats.collectedThisCycle)}</div>
            <div className="kpi-sub">
              of {formatINR(stats.totalExpectedRent)} • Pending{' '}
              <strong className={stats.totalPendingBalance > 0 ? 'text-danger' : 'text-success'}>
                {formatINR(stats.totalPendingBalance)}
              </strong>
            </div>
            <button type="button" className="link-btn small dash-card-link" onClick={() => onGoToTab('tenants')}>
              View All Residents <ArrowRight size={14} />
            </button>
          </div>
        </article>

        <article className={`gauge-card gauge-card--alert ${dueTotalCount > 0 ? 'is-alerting' : ''}`}>
          <div className="alert-card-body">
            <div className="kpi-top">
              <span className="kpi-label">Due Within {alertDays} Days / Overdue</span>
              <AlertTriangle size={18} className={dueTotalCount > 0 ? 'text-danger' : 'kpi-icon'} />
            </div>
            <div className="kpi-value">
              {dueTotalCount} Person{dueTotalCount === 1 ? '' : 's'}
            </div>
            <div className="kpi-sub">
              {stats.overdueCount} overdue • <strong>{formatINR(stats.dueAlertTotalBalance)}</strong> balance due
            </div>
          </div>
        </article>
      </section>

      {/* Live Room Capacity Strip */}
      {rooms.length > 0 && (
        <section className="panel" aria-labelledby="room-strip-title">
          <div className="panel-header panel-header--compact">
            <div className="alert-title-row">
              <BedDouble size={18} className="kpi-icon" />
              <h2 id="room-strip-title" className="panel-title">
                Live Room Availability
              </h2>
            </div>
            <button type="button" className="link-btn small" onClick={() => onGoToTab('rooms')}>
              All Rooms ({rooms.length}) →
            </button>
          </div>

          <div className="room-strip">
            {rooms.map((r) => {
              const pct = r.capacity > 0 ? Math.round((r.occupied_count / r.capacity) * 100) : 0;
              return (
                <div key={r.id} className={`room-chip ${r.is_full ? 'room-chip--full' : ''}`}>
                  <div className="room-chip-top">
                    <button type="button" className="link-btn" onClick={() => onGoToTab('rooms')}>
                      <strong>Room {r.room_number}</strong>
                    </button>
                    <span className={`badge ${r.is_full ? 'badge--full' : 'badge--vacant'}`}>
                      {r.occupied_count}/{r.capacity}
                    </span>
                  </div>
                  <div className="mini-bar" aria-hidden="true">
                    <div className="mini-bar-fill" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="room-chip-foot">
                    <span className="muted tiny">
                      {r.is_full ? 'Full' : `${r.available_beds} bed${r.available_beds === 1 ? '' : 's'} free`}
                    </span>
                    {isAdmin && !r.is_full && (
                      <button
                        type="button"
                        className="link-btn tiny"
                        onClick={() => onAddPersonToRoom?.(r.id)}
                      >
                        + Add
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Interactive Rent & Due Tracker Panel */}
      <section className="panel" aria-labelledby="due-alerts-heading">
        <div className="panel-header">
          <div>
            <h2 id="due-alerts-heading" className="panel-title">
              Rent Status &amp; {alertDays}-Day Alerts
            </h2>
            <p className="muted small">
              Filter residents by due alerts, unpaid, or paid right from the dashboard.
            </p>
          </div>
          <div className="btn-row">
            {isAdmin && (
              <button type="button" className="btn btn-sm btn-wa" onClick={onOpenGroupModal}>
                <MessageCircle size={16} /> PG WhatsApp Group
              </button>
            )}
            {browserNotifState !== 'granted' && browserNotifState !== 'unsupported' && (
              <button type="button" className="btn btn-sm btn-outline" onClick={onEnableBrowserNotif}>
                <BellRing size={16} /> Enable Device Alerts
              </button>
            )}
          </div>
        </div>

        <div className="filter-pills dash-filter-pills" role="tablist" aria-label="Dashboard resident rent filters">
          <button
            type="button"
            role="tab"
            aria-selected={listFilter === 'due'}
            className={`filter-pill ${listFilter === 'due' ? 'is-active' : ''}`}
            onClick={() => selectFilter('due')}
          >
            Due in {alertDays}d / Overdue ({counts.due})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={listFilter === 'unpaid'}
            className={`filter-pill ${listFilter === 'unpaid' ? 'is-active' : ''}`}
            onClick={() => selectFilter('unpaid')}
          >
            Unpaid ({counts.unpaid})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={listFilter === 'paid'}
            className={`filter-pill ${listFilter === 'paid' ? 'is-active' : ''}`}
            onClick={() => selectFilter('paid')}
          >
            Paid ({counts.paid})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={listFilter === 'all'}
            className={`filter-pill ${listFilter === 'all' ? 'is-active' : ''}`}
            onClick={() => selectFilter('all')}
          >
            All Active ({counts.all})
          </button>
        </div>

        {displayedTenants.length === 0 ? (
          <div className="empty-state">
            <p>
              {listFilter === 'due'
                ? `All caught up! Nobody has rent due in the next ${alertDays} days.`
                : 'No residents match this filter yet.'}
            </p>
            <div className="btn-row">
              <button type="button" className="btn btn-outline" onClick={() => onGoToTab('rooms')}>
                {isAdmin ? 'Manage Rooms' : 'View Rooms'}
              </button>
              <button type="button" className="btn btn-primary" onClick={() => onGoToTab('tenants')}>
                View All Residents
              </button>
            </div>
          </div>
        ) : (
          <div className="due-list">
            {displayedTenants.map((t) => (
              <article
                key={t.id}
                className={`due-card ${
                  t.due_urgency === 'overdue'
                    ? 'due-card--overdue'
                    : t.due_urgency === 'due_soon'
                    ? 'due-card--soon'
                    : ''
                }`}
              >
                <div className="due-card-main">
                  <div className="due-title-row">
                    <strong>{t.name}</strong>
                    <span className="room-pill">Room {t.room_number}</span>
                    <span className={`badge badge--${t.payment_status}`}>
                      {t.payment_status === 'paid' ? 'Paid' : 'Unpaid'}
                    </span>
                    {(t.balance_amount > 0 || t.is_due_alert) && (
                      <span className={`badge ${t.days_left < 0 ? 'badge--overdue' : 'badge--soon'}`}>
                        {getDaysLabel(t.days_left)}
                      </span>
                    )}
                  </div>

                  <div className="due-meta">
                    <span>
                      <Phone size={13} style={{ verticalAlign: 'text-bottom' }} /> {t.phone}
                    </span>
                    <span>
                      Period: {formatDateShort(t.cycle_start_date)} → <strong>{formatDateShort(t.cycle_end_date)}</strong>
                    </span>
                    <span>Rent: {formatINR(t.rent_amount)}</span>
                    <span>Paid: {formatINR(t.paid_amount)}</span>
                    <span className={t.balance_amount > 0 ? 'text-danger' : 'text-success'}>
                      Balance: <strong>{formatINR(t.balance_amount)}</strong>
                    </span>
                  </div>

                  {t.last_reminded_at && (
                    <div className="muted tiny">Last WhatsApp reminder: {formatDateTimeShort(t.last_reminded_at)}</div>
                  )}
                </div>

                {isAdmin && (
                  <div className="due-card-actions">
                    {(t.balance_amount > 0 || t.is_due_alert) && (
                      <button type="button" className="btn btn-sm btn-wa" onClick={() => handleSendWhatsApp(t)}>
                        <MessageCircle size={16} /> WhatsApp
                      </button>
                    )}
                    <button type="button" className="btn btn-sm btn-primary" onClick={() => onOpenPayment(t)}>
                      <IndianRupee size={16} /> Update Payment
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
