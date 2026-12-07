import React, { useEffect, useState } from 'react';
import { CalendarClock, CheckCircle2, History, IndianRupee, MessageCircle } from 'lucide-react';
import ModalDialog from './ModalDialog.jsx';
import { apiRequest } from '../api.js';
import { addMonthsISO, formatDateShort, formatINR, openWhatsAppChat, todayISO } from '../utils.js';
import { RentmateSpinner } from './RentmateEmblem.jsx';

export default function PaymentModal({ tenant, open, onClose, onUpdated, whatsappTemplate, whatsappMode = 'auto' }) {
  const [activeTab, setActiveTab] = useState('add'); // 'add' | 'edit' | 'cycle' | 'history'
  const [payments, setPayments] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Add payment state
  const [addAmount, setAddAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayISO());
  const [mode, setMode] = useState('UPI');
  const [note, setNote] = useState('');

  // Direct edit state (edit rent amount or paid amount)
  const [editRent, setEditRent] = useState('');
  const [editPaid, setEditPaid] = useState('');
  const [editNote, setEditNote] = useState('');

  // Next period state
  const [nextPlan, setNextPlan] = useState('1m');
  const [nextStart, setNextStart] = useState('');
  const [nextEnd, setNextEnd] = useState('');
  const [nextRent, setNextRent] = useState('');

  useEffect(() => {
    if (!open || !tenant) return;
    setError('');
    setActiveTab(tenant.balance_amount <= 0 && tenant.is_due_alert ? 'cycle' : 'add');
    setAddAmount(tenant.balance_amount > 0 ? String(tenant.balance_amount) : '');
    setPaymentDate(todayISO());
    setMode('UPI');
    setNote('');

    setEditRent(String(tenant.rent_amount));
    setEditPaid(String(tenant.paid_amount));
    setEditNote('');

    const suggestedStart = tenant.cycle_end_date;
    setNextPlan('1m');
    setNextStart(suggestedStart);
    setNextEnd(addMonthsISO(suggestedStart, 1));
    setNextRent(String(tenant.rent_amount));

    setHistoryLoading(true);
    apiRequest(`/api/tenants/${tenant.id}`)
      .then((res) => setPayments(res.payments || []))
      .catch(() => setPayments([]))
      .finally(() => setHistoryLoading(false));
  }, [open, tenant]);

  if (!tenant) return null;

  async function handleAddPayment(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest(`/api/tenants/${tenant.id}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(addAmount),
          payment_date: paymentDate,
          mode,
          note,
        }),
      });
      setPayments(res.payments || []);
      onUpdated(res.tenant);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleDirectEdit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest(`/api/tenants/${tenant.id}/paid-amount`, {
        method: 'PUT',
        body: JSON.stringify({
          paid_amount: Number(editPaid),
          rent_amount: Number(editRent),
          mode,
          note: editNote,
        }),
      });
      setPayments(res.payments || []);
      onUpdated(res.tenant);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleStartNextCycle(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest(`/api/tenants/${tenant.id}/next-cycle`, {
        method: 'POST',
        body: JSON.stringify({
          cycle_start_date: nextStart,
          cycle_end_date: nextEnd,
          rent_amount: Number(nextRent),
        }),
      });
      onUpdated(res.tenant);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleWhatsAppClick() {
    openWhatsAppChat(tenant, whatsappTemplate, whatsappMode);
    try {
      await apiRequest(`/api/tenants/${tenant.id}/reminded`, { method: 'POST' });
    } catch {
      // non-blocking
    }
  }

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={`Rent & Payments — ${tenant.name}`}
      titleId="payment-modal-title"
      size="lg"
    >
      <div className="payment-summary-strip">
        <div>
          <span className="muted">Room</span>
          <strong>{tenant.room_number}</strong>
        </div>
        <div>
          <span className="muted">Rent Period</span>
          <strong>
            {formatDateShort(tenant.cycle_start_date)} → {formatDateShort(tenant.cycle_end_date)}
          </strong>
        </div>
        <div>
          <span className="muted">Rent</span>
          <strong>{formatINR(tenant.rent_amount)}</strong>
        </div>
        <div>
          <span className="muted">Paid</span>
          <strong className="text-success">{formatINR(tenant.paid_amount)}</strong>
        </div>
        <div>
          <span className="muted">Balance</span>
          <strong className={tenant.balance_amount > 0 ? 'text-danger' : 'text-success'}>
            {formatINR(tenant.balance_amount)}
          </strong>
        </div>
      </div>

      <div className="segmented-tabs segmented-tabs--4" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'add'}
          className={`segmented-tab ${activeTab === 'add' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('add')}
        >
          <IndianRupee size={15} /> Add Payment
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'edit'}
          className={`segmented-tab ${activeTab === 'edit' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('edit')}
        >
          Edit Rent / Paid
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'cycle'}
          className={`segmented-tab ${activeTab === 'cycle' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('cycle')}
        >
          <CalendarClock size={15} /> Next Month
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'history'}
          className={`segmented-tab ${activeTab === 'history' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('history')}
        >
          <History size={15} /> History ({payments.length})
        </button>
      </div>

      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}

      {activeTab === 'add' && (
        <form onSubmit={handleAddPayment} className="stack-form">
          <div className="quick-chip-row">
            {tenant.balance_amount > 0 && (
              <button
                type="button"
                className="chip-btn"
                onClick={() => setAddAmount(String(tenant.balance_amount))}
              >
                Full Balance ({formatINR(tenant.balance_amount)})
              </button>
            )}
            {(tenant.balance_amount > 0 || tenant.is_due_alert) && (
              <button type="button" className="chip-btn chip-btn--wa" onClick={handleWhatsAppClick}>
                <MessageCircle size={15} /> Send WhatsApp Reminder
              </button>
            )}
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label htmlFor="pay-amount">Amount Paid Now (₹) *</label>
              <input
                id="pay-amount"
                type="text"
                inputMode="decimal"
                required
                placeholder="e.g. 3000 or 6500"
                value={addAmount}
                onChange={(e) => setAddAmount(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="pay-date">Payment Date *</label>
              <input
                id="pay-date"
                type="date"
                required
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
              />
            </div>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label htmlFor="pay-mode">Payment Mode</label>
              <select id="pay-mode" value={mode} onChange={(e) => setMode(e.target.value)}>
                <option value="UPI">UPI / PhonePe / GPay</option>
                <option value="Cash">Cash</option>
                <option value="Bank Transfer">Bank Transfer</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="pay-note">Note (Optional)</label>
              <input
                id="pay-note"
                type="text"
                placeholder="e.g. Paid via UPI"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
          </div>

          <div className="dialog-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? <RentmateSpinner size="xs" /> : <CheckCircle2 size={18} />}
              {loading ? 'Saving...' : 'Save Payment'}
            </button>
          </div>
        </form>
      )}

      {activeTab === 'edit' && (
        <form onSubmit={handleDirectEdit} className="stack-form">
          <p className="helper-banner">
            Use this to change <strong>{tenant.name}</strong>&apos;s rent amount or directly edit how much was paid.
          </p>

          <div className="quick-chip-row">
            <button type="button" className="chip-btn" onClick={() => setEditPaid(editRent || '0')}>
              Mark Paid ({formatINR(editRent || 0)})
            </button>
            <button type="button" className="chip-btn" onClick={() => setEditPaid('0')}>
              Reset Paid to ₹0
            </button>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label htmlFor="edit-rent-amt">Person Monthly Rent (₹) *</label>
              <input
                id="edit-rent-amt"
                type="text"
                inputMode="decimal"
                required
                value={editRent}
                onChange={(e) => setEditRent(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="edit-paid-amt">Total Paid This Month (₹) *</label>
              <input
                id="edit-paid-amt"
                type="text"
                inputMode="decimal"
                required
                value={editPaid}
                onChange={(e) => setEditPaid(e.target.value)}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="edit-note">Reason / Note (Optional)</label>
            <input
              id="edit-note"
              type="text"
              placeholder="e.g. Corrected rent or paid amount"
              value={editNote}
              onChange={(e) => setEditNote(e.target.value)}
            />
          </div>

          <div className="dialog-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading && <RentmateSpinner size="xs" />}
              {loading ? 'Updating...' : 'Update Rent & Paid'}
            </button>
          </div>
        </form>
      )}

      {activeTab === 'cycle' && (
        <form onSubmit={handleStartNextCycle} className="stack-form">
          <p className="helper-banner">
            Starting the next rent period sets new start/end dates and resets Paid to ₹0 while keeping past payment history safe.
          </p>

          <div className="field">
            <label>Duration Plan</label>
            <div className="segmented-tabs segmented-tabs--3" role="group" aria-label="Next rent duration plan">
              <button
                type="button"
                className={`segmented-tab ${nextPlan === '1m' ? 'is-active' : ''}`}
                onClick={() => {
                  setNextPlan('1m');
                  setNextEnd(addMonthsISO(nextStart, 1));
                }}
              >
                Monthly (1 Month)
              </button>
              <button
                type="button"
                className={`segmented-tab ${nextPlan === '3m' ? 'is-active' : ''}`}
                onClick={() => {
                  setNextPlan('3m');
                  setNextEnd(addMonthsISO(nextStart, 3));
                }}
              >
                For 3 Months
              </button>
              <button
                type="button"
                className={`segmented-tab ${nextPlan === 'custom' ? 'is-active' : ''}`}
                onClick={() => setNextPlan('custom')}
              >
                Custom
              </button>
            </div>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label htmlFor="next-start">New Rent Start Date *</label>
              <input
                id="next-start"
                type="date"
                required
                value={nextStart}
                onChange={(e) => {
                  const val = e.target.value;
                  setNextStart(val);
                  if (nextPlan === '1m') setNextEnd(addMonthsISO(val, 1));
                  else if (nextPlan === '3m') setNextEnd(addMonthsISO(val, 3));
                }}
              />
            </div>
            <div className="field">
              <label htmlFor="next-end">New Rent End Date *</label>
              <input
                id="next-end"
                type="date"
                required
                value={nextEnd}
                onChange={(e) => {
                  setNextEnd(e.target.value);
                  setNextPlan('custom');
                }}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="next-rent">
              {nextPlan === '3m' ? 'Rent Amount for 3 Months (₹) *' : 'Rent Amount for Next Month (₹) *'}
            </label>
            <input
              id="next-rent"
              type="text"
              inputMode="decimal"
              required
              value={nextRent}
              onChange={(e) => setNextRent(e.target.value)}
            />
          </div>

          <div className="dialog-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading && <RentmateSpinner size="xs" />}
              {loading ? 'Starting...' : 'Start Next Month'}
            </button>
          </div>
        </form>
      )}

      {activeTab === 'history' && (
        <div className="history-wrap">
          {historyLoading ? (
            <div className="loading-panel">
              <RentmateSpinner size="md" label="Loading payment history..." />
            </div>
          ) : payments.length === 0 ? (
            <p className="empty-hint">No payments recorded yet for {tenant.name}.</p>
          ) : (
            <ol className="history-list history-list--ordered">
              {payments.map((p) => (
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
        </div>
      )}
    </ModalDialog>
  );
}
