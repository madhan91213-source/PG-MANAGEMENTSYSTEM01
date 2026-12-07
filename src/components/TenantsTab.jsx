import React, { useMemo, useState } from 'react';
import {
  Clock,
  Edit3,
  History,
  IndianRupee,
  LogOut,
  MessageCircle,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import ModalDialog from './ModalDialog.jsx';
import { apiRequest } from '../api.js';
import { formatDateShort, formatINR, getDaysLabel, openWhatsAppChat } from '../utils.js';
import { RentmateSpinner } from './RentmateEmblem.jsx';

export default function TenantsTab({
  tenants,
  rooms,
  isAdmin = false,
  whatsappTemplate,
  whatsappMode = 'auto',
  onEditPerson,
  onOpenPayment,
  onOpenGroupModal,
  onRefresh,
}) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('active'); // 'active' | 'vacated'
  const [paymentFilter, setPaymentFilter] = useState('all'); // 'all' | 'due' | 'unpaid' | 'paid'
  const [roomFilter, setRoomFilter] = useState('all');
  const [busyId, setBusyId] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null); // { type: 'vacate' | 'delete' | 'clear_vacated', tenant? }
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');

  // Read-only Payment History modal (works for both Active & Vacated residents!)
  const [historyTenant, setHistoryTenant] = useState(null);
  const [historyItems, setHistoryItems] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const activeCount = useMemo(() => tenants.filter((t) => t.status === 'active').length, [tenants]);
  const vacatedCount = useMemo(() => tenants.filter((t) => t.status === 'vacated').length, [tenants]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tenants.filter((t) => {
      if (t.status !== statusFilter) return false;
      if (roomFilter !== 'all' && String(t.room_id) !== roomFilter) return false;
      if (statusFilter === 'active') {
        if (paymentFilter === 'due' && !t.is_due_alert) return false;
        if (paymentFilter === 'unpaid' && t.payment_status !== 'unpaid') return false;
        if (paymentFilter === 'paid' && t.payment_status !== 'paid') return false;
      }
      if (q) {
        const hay = `${t.name} ${t.phone} ${t.room_number} ${t.roommates || ''} ${t.id_proof}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tenants, statusFilter, paymentFilter, roomFilter, query]);

  async function openHistoryModal(tenant) {
    setHistoryTenant(tenant);
    setHistoryItems([]);
    setHistoryLoading(true);
    try {
      const res = await apiRequest(`/api/tenants/${tenant.id}`);
      setHistoryItems(res.payments || []);
    } catch {
      setHistoryItems([]);
    } finally {
      setHistoryLoading(false);
    }
  }

  async function handleConfirmModalSubmit() {
    if (!confirmAction) return;
    setActionError('');
    setActionSuccess('');
    setConfirmLoading(true);
    try {
      if (confirmAction.type === 'vacate') {
        await apiRequest(`/api/tenants/${confirmAction.tenant.id}/vacate`, {
          method: 'POST',
          body: JSON.stringify({}),
        });
      } else if (confirmAction.type === 'clear_vacated') {
        const res = await apiRequest('/api/tenants/vacated', { method: 'DELETE' });
        const cleared = res.deletedCount ?? 0;
        setActionSuccess(
          `Cleared ${cleared} past resident record${cleared === 1 ? '' : 's'} from database.`
        );
      } else {
        await apiRequest(`/api/tenants/${confirmAction.tenant.id}`, { method: 'DELETE' });
      }
      setConfirmAction(null);
      onRefresh();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setConfirmLoading(false);
    }
  }

  async function handleReactivate(tenant) {
    setActionError('');
    setBusyId(tenant.id);
    try {
      await apiRequest(`/api/tenants/${tenant.id}/reactivate`, { method: 'POST', body: JSON.stringify({}) });
      onRefresh();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleWhatsApp(tenant) {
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
      <div className="section-toolbar">
        <div>
          <h2 className="panel-title">Residents &amp; Past Residents History</h2>
          <p className="muted small">
            {isAdmin
              ? 'View active residents, roommates, stay duration, payment history, and past residents who vacated.'
              : 'View-only mode: inspect active residents, past residents history, stay duration, and payment history.'}
          </p>
        </div>
        {isAdmin && statusFilter === 'active' && (
          <button type="button" className="btn btn-wa" onClick={onOpenGroupModal}>
            <MessageCircle size={16} /> PG WhatsApp Group
          </button>
        )}
        {isAdmin && statusFilter === 'vacated' && vacatedCount > 0 && (
          <button
            type="button"
            className="btn btn-danger-outline"
            onClick={() => {
              setActionError('');
              setActionSuccess('');
              setConfirmAction({ type: 'clear_vacated' });
            }}
          >
            <Trash2 size={16} /> Clear All History ({vacatedCount})
          </button>
        )}
      </div>

      {/* Prominent Active vs Past Residents History Pills */}
      <div className="filter-pills" role="tablist" aria-label="Resident status list">
        <button
          type="button"
          role="tab"
          aria-selected={statusFilter === 'active'}
          className={`filter-pill ${statusFilter === 'active' ? 'is-active' : ''}`}
          onClick={() => {
            setStatusFilter('active');
            setActionSuccess('');
          }}
        >
          Active Residents ({activeCount})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={statusFilter === 'vacated'}
          className={`filter-pill ${statusFilter === 'vacated' ? 'is-active' : ''}`}
          onClick={() => {
            setStatusFilter('vacated');
            setActionSuccess('');
          }}
        >
          Past Residents History ({vacatedCount})
        </button>
      </div>

      <section className="panel filter-bar">
        <search className="search-wrap">
          <Search size={18} className="search-icon" />
          <input
            type="search"
            aria-label="Search residents by name, phone, room, or roommates"
            placeholder="Search name, phone, room, or roommates..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </search>

        <div className="filter-controls">
          <select
            aria-label="Room filter"
            className={`filter-select ${roomFilter !== 'all' ? 'is-filtered' : ''}`}
            value={roomFilter}
            onChange={(e) => setRoomFilter(e.target.value)}
          >
            <option value="all">All Rooms</option>
            {rooms.map((r) => (
              <option key={r.id} value={String(r.id)}>
                Room {r.room_number}
              </option>
            ))}
          </select>

          {statusFilter === 'active' && (
            <select
              aria-label="Payment filter"
              className={`filter-select ${paymentFilter !== 'all' ? 'is-filtered' : ''}`}
              value={paymentFilter}
              onChange={(e) => setPaymentFilter(e.target.value)}
            >
              <option value="all">All Payments</option>
              <option value="due">Due in 7 Days / Overdue</option>
              <option value="unpaid">Unpaid</option>
              <option value="paid">Paid</option>
            </select>
          )}
        </div>
      </section>

      {actionSuccess && (
        <div className="form-success" role="status">
          {actionSuccess}
        </div>
      )}

      {actionError && !confirmAction && (
        <div className="form-error" role="alert">
          {actionError}
        </div>
      )}

      {filtered.length === 0 ? (
        <section className="panel empty-state">
          <p>
            {statusFilter === 'vacated'
              ? 'No past residents history recorded yet.'
              : rooms.length === 0
              ? 'Add a room first before adding residents.'
              : 'No matching residents found.'}
          </p>
        </section>
      ) : (
        <div className="tenants-list">
          {filtered.map((t) => {
            const isVacated = t.status === 'vacated';
            return (
              <article key={t.id} className="tenant-card">
                <div className="tenant-card-top">
                  <div>
                    <div className="due-title-row">
                      <h3>{t.name}</h3>
                      <span className="room-pill">Room {t.room_number}</span>
                      {isVacated ? (
                        <span className="badge badge--you">Vacated</span>
                      ) : (
                        <>
                          <span className={`badge badge--${t.payment_status}`}>
                            {t.payment_status === 'paid' ? 'Paid' : 'Unpaid'}
                          </span>
                          {t.is_due_alert && (
                            <span className={`badge ${t.days_left < 0 ? 'badge--overdue' : 'badge--soon'}`}>
                              {getDaysLabel(t.days_left)}
                            </span>
                          )}
                        </>
                      )}
                    </div>
                    <div className="muted small">
                      Phone: <strong>{t.phone}</strong>
                      {t.roommates ? ` • Roommates: ${t.roommates}` : ''}
                      {t.id_proof ? ` • ID: ${t.id_proof}` : ''}
                      {t.emergency_contact ? ` • Emergency: ${t.emergency_contact}` : ''}
                    </div>
                  </div>

                  <div className="tenant-rent-box">
                    {isVacated ? (
                      <>
                        <div className="rent-figures">
                          <span>
                            Vacate Date: <strong>{formatDateShort(t.vacated_date)}</strong>
                          </span>
                          <span className="text-success">
                            Total Paid: <strong>{formatINR(t.total_paid_all_time)}</strong>
                          </span>
                          <span>
                            Payments: <strong>{t.payment_count}</strong>
                          </span>
                        </div>
                        <div className="muted tiny">
                          <Clock size={12} style={{ verticalAlign: 'text-bottom' }} /> Stayed:{' '}
                          <strong>{t.stay_duration}</strong> ({formatDateShort(t.joining_date)} →{' '}
                          {formatDateShort(t.vacated_date)})
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="rent-figures">
                          <span>
                            Rent: <strong>{formatINR(t.rent_amount)}</strong>
                          </span>
                          <span className="text-success">
                            Paid: <strong>{formatINR(t.paid_amount)}</strong>
                          </span>
                          <span className={t.balance_amount > 0 ? 'text-danger' : 'text-success'}>
                            Balance: <strong>{formatINR(t.balance_amount)}</strong>
                          </span>
                        </div>
                        <div className="muted tiny">
                          Rent Period: {formatDateShort(t.cycle_start_date)} → {formatDateShort(t.cycle_end_date)} •{' '}
                          Staying: <strong>{t.stay_duration}</strong> (Joined {formatDateShort(t.joining_date)})
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {t.notes && <p className="muted small tenant-notes">Note: {t.notes}</p>}

                <div className="tenant-card-actions">
                  <button type="button" className="btn btn-sm btn-outline" onClick={() => openHistoryModal(t)}>
                    <History size={16} /> Payment History ({t.payment_count})
                  </button>

                  {isAdmin && !isVacated && (
                    <>
                      <button type="button" className="btn btn-sm btn-primary" onClick={() => onOpenPayment(t)}>
                        <IndianRupee size={16} /> Rent / Payment
                      </button>
                      {(t.balance_amount > 0 || t.is_due_alert) && (
                        <button type="button" className="btn btn-sm btn-wa" onClick={() => handleWhatsApp(t)}>
                          <MessageCircle size={16} /> WhatsApp
                        </button>
                      )}
                      <button type="button" className="btn btn-sm btn-outline" onClick={() => onEditPerson(t)}>
                        <Edit3 size={16} /> Edit Details
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => {
                          setActionError('');
                          setConfirmAction({ type: 'vacate', tenant: t });
                        }}
                      >
                        <LogOut size={16} /> Vacate
                      </button>
                    </>
                  )}

                  {isAdmin && isVacated && (
                    <>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline"
                        disabled={busyId === t.id}
                        onClick={() => handleReactivate(t)}
                      >
                        {busyId === t.id ? <RentmateSpinner size="xs" /> : <RotateCcw size={16} />} Re-join Room
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-danger-outline"
                        onClick={() => {
                          setActionError('');
                          setConfirmAction({ type: 'delete', tenant: t });
                        }}
                      >
                        <Trash2 size={16} /> Delete Record
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Read-Only Payment & Stay History Modal */}
      <ModalDialog
        open={Boolean(historyTenant)}
        onClose={() => setHistoryTenant(null)}
        title={historyTenant ? `Payment History — ${historyTenant.name}` : 'Payment History'}
        titleId="resident-history-title"
        size="lg"
      >
        {historyTenant && (
          <div className="stack-form">
            <div className="payment-summary-strip">
              <div>
                <span className="muted">Room</span>
                <strong>Room {historyTenant.room_number}</strong>
              </div>
              <div>
                <span className="muted">Stay Duration</span>
                <strong>{historyTenant.stay_duration}</strong>
              </div>
              <div>
                <span className="muted">Total Paid</span>
                <strong className="text-success">{formatINR(historyTenant.total_paid_all_time)}</strong>
              </div>
              <div>
                <span className="muted">Status</span>
                <strong>{historyTenant.status === 'vacated' ? 'Vacated' : 'Active'}</strong>
              </div>
            </div>

            {historyLoading ? (
              <div className="loading-panel">
                <RentmateSpinner size="md" label="Loading payment history..." />
              </div>
            ) : historyItems.length === 0 ? (
              <p className="empty-hint">No payments recorded yet for {historyTenant.name}.</p>
            ) : (
              <ol className="history-list history-list--ordered">
                {historyItems.map((p) => (
                  <li key={p.id} className="history-item">
                    <div>
                      <div className="history-amount">
                        {p.amount >= 0 ? `+${formatINR(p.amount)}` : formatINR(p.amount)}{' '}
                        <span className={`badge badge--${p.payment_type === 'adjustment' ? 'adjustment' : 'paid'}`}>
                          {p.payment_type === 'adjustment' ? 'Adjustment' : 'Payment'}
                        </span>
                      </div>
                      <div className="muted small">
                        {formatDateShort(p.payment_date)} • {p.mode}
                        {p.note ? ` • ${p.note}` : ''}
                      </div>
                      <div className="muted tiny">
                        Period: {formatDateShort(p.cycle_start_date)} – {formatDateShort(p.cycle_end_date)}
                        {p.recorded_by_name ? ` • By ${p.recorded_by_name}` : ''}
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            )}

            <div className="dialog-actions">
              <button type="button" className="btn btn-outline" onClick={() => setHistoryTenant(null)}>
                Close
              </button>
            </div>
          </div>
        )}
      </ModalDialog>

      <ModalDialog
        open={Boolean(confirmAction)}
        onClose={() => !confirmLoading && setConfirmAction(null)}
        title={
          confirmAction?.type === 'vacate'
            ? `Vacate ${confirmAction.tenant.name}?`
            : confirmAction?.type === 'clear_vacated'
            ? 'Clear Past Residents History?'
            : confirmAction
            ? `Delete ${confirmAction.tenant.name}?`
            : 'Confirm'
        }
        titleId="tenant-confirm-title"
      >
        <div className="stack-form">
          <p className="muted">
            {confirmAction?.type === 'vacate' ? (
              <>
                Mark <strong>{confirmAction.tenant.name}</strong> as vacated? This frees a bed in{' '}
                <strong>Room {confirmAction.tenant.room_number}</strong> and moves them to{' '}
                <strong>Past Residents History</strong> with their payment history.
              </>
            ) : confirmAction?.type === 'clear_vacated' ? (
              <>
                Permanently clear all <strong>{vacatedCount}</strong> past resident record
                {vacatedCount === 1 ? '' : 's'} and their payment history from the database? Active residents will
                not be affected. This cannot be undone.
              </>
            ) : (
              <>
                Permanently delete <strong>{confirmAction?.tenant.name}</strong> and all their payment history? This cannot be undone.
              </>
            )}
          </p>

          {actionError && (
            <div className="form-error" role="alert">
              {actionError}
            </div>
          )}

          <div className="dialog-actions">
            <button
              type="button"
              className="btn btn-outline"
              autoFocus
              disabled={confirmLoading}
              onClick={() => setConfirmAction(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className={`btn ${
                confirmAction?.type === 'delete' || confirmAction?.type === 'clear_vacated'
                  ? 'btn-danger'
                  : 'btn-primary'
              }`}
              disabled={confirmLoading}
              onClick={handleConfirmModalSubmit}
            >
              {confirmLoading && <RentmateSpinner size="xs" />}
              {confirmLoading
                ? 'Please wait...'
                : confirmAction?.type === 'vacate'
                ? 'Confirm Vacate'
                : confirmAction?.type === 'clear_vacated'
                ? 'Clear All History'
                : 'Delete Record'}
            </button>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}
