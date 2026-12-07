import React, { useEffect, useRef, useState } from 'react';
import ModalDialog from './ModalDialog.jsx';
import { apiRequest } from '../api.js';
import { addMonthsISO, todayISO } from '../utils.js';
import { RentmateSpinner } from './RentmateEmblem.jsx';

export default function TenantFormModal({ open, onClose, rooms, editingTenant, preselectedRoomId, onSaved }) {
  const isEdit = Boolean(editingTenant);

  const [roomId, setRoomId] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [idProof, setIdProof] = useState('');
  const [joiningDate, setJoiningDate] = useState(todayISO());
  const [durationPlan, setDurationPlan] = useState('1m'); // '1m' | '3m' | 'custom'
  const [cycleStartDate, setCycleStartDate] = useState(todayISO());
  const [cycleEndDate, setCycleEndDate] = useState(addMonthsISO(todayISO(), 1));
  const [rentAmount, setRentAmount] = useState('');
  const [paidAmount, setPaidAmount] = useState('0');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const roomsRef = useRef(rooms);
  roomsRef.current = rooms;

  useEffect(() => {
    if (!open) return;
    const latestRooms = roomsRef.current;
    setError('');
    if (editingTenant) {
      setRoomId(String(editingTenant.room_id));
      setName(editingTenant.name || '');
      setPhone(editingTenant.phone || '');
      setEmergencyContact(editingTenant.emergency_contact || '');
      setIdProof(editingTenant.id_proof || '');
      setJoiningDate(editingTenant.joining_date || todayISO());
      const start = editingTenant.cycle_start_date || todayISO();
      const end = editingTenant.cycle_end_date || addMonthsISO(start, 1);
      setCycleStartDate(start);
      setCycleEndDate(end);
      setDurationPlan(
        end === addMonthsISO(start, 1) ? '1m' : end === addMonthsISO(start, 3) ? '3m' : 'custom'
      );
      setRentAmount(String(editingTenant.rent_amount ?? ''));
      setPaidAmount(String(editingTenant.paid_amount ?? '0'));
      setNotes(editingTenant.notes || '');
    } else {
      const firstAvailable =
        latestRooms.find((r) => r.id === Number(preselectedRoomId) && !r.is_full) ||
        latestRooms.find((r) => !r.is_full) ||
        latestRooms[0];
      const today = todayISO();
      setRoomId(firstAvailable ? String(firstAvailable.id) : '');
      setName('');
      setPhone('');
      setEmergencyContact('');
      setIdProof('');
      setJoiningDate(today);
      setDurationPlan('1m');
      setCycleStartDate(today);
      setCycleEndDate(addMonthsISO(today, 1));
      setRentAmount(firstAvailable && firstAvailable.default_rent > 0 ? String(firstAvailable.default_rent) : '');
      setPaidAmount('0');
      setNotes('');
    }
  }, [open, editingTenant, preselectedRoomId]);

  function handleRoomChange(nextRoomId) {
    const prevRoom = rooms.find((r) => String(r.id) === String(roomId));
    setRoomId(nextRoomId);
    if (!isEdit) {
      const selected = rooms.find((r) => String(r.id) === String(nextRoomId));
      const mult = durationPlan === '3m' ? 3 : 1;
      const prevBase = prevRoom?.default_rent || 0;
      const isAutoSuggested =
        !rentAmount || (prevBase > 0 && (Number(rentAmount) === prevBase || Number(rentAmount) === prevBase * 3));
      if (selected && selected.default_rent > 0 && isAutoSuggested) {
        setRentAmount(String(selected.default_rent * mult));
      }
    }
  }

  function handlePlanSelect(nextPlan) {
    setDurationPlan(nextPlan);
    if (nextPlan === '1m' || nextPlan === '3m') {
      const months = nextPlan === '3m' ? 3 : 1;
      setCycleEndDate(addMonthsISO(cycleStartDate, months));
      if (!isEdit) {
        const selected = rooms.find((r) => String(r.id) === String(roomId));
        const base = selected?.default_rent || 0;
        if (base > 0 && (!rentAmount || Number(rentAmount) === base || Number(rentAmount) === base * 3)) {
          setRentAmount(String(base * months));
        }
      }
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const payload = {
        room_id: Number(roomId),
        name,
        phone,
        emergency_contact: emergencyContact,
        id_proof: idProof,
        joining_date: joiningDate,
        cycle_start_date: cycleStartDate,
        cycle_end_date: cycleEndDate,
        rent_amount: Number(rentAmount),
        paid_amount: Number(paidAmount || 0),
        notes,
      };
      if (isEdit) {
        await apiRequest(`/api/tenants/${editingTenant.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest('/api/tenants', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={isEdit ? `Edit Person — ${editingTenant.name}` : 'Add Person to Room'}
      titleId="tenant-form-title"
      size="lg"
    >
      <form onSubmit={handleSubmit} className="stack-form">
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}

        <div className="form-grid-2">
          <div className="field">
            <label htmlFor="t-name">Full Name *</label>
            <input
              id="t-name"
              type="text"
              required
              minLength={2}
              placeholder="e.g. Sai Kiran"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="t-phone">WhatsApp / Phone Number *</label>
            <input
              id="t-phone"
              type="tel"
              inputMode="numeric"
              required
              minLength={10}
              placeholder="10-digit mobile number"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
        </div>

        <div className="form-grid-2">
          <div className="field">
            <label htmlFor="t-room">Room (Respects Bed Limit) *</label>
            <select id="t-room" required value={roomId} onChange={(e) => handleRoomChange(e.target.value)}>
              <option value="">-- Select Room --</option>
              {rooms.map((r) => {
                const isCurrentRoom = editingTenant && editingTenant.room_id === r.id;
                const disabled = r.is_full && !isCurrentRoom;
                return (
                  <option key={r.id} value={r.id} disabled={disabled}>
                    Room {r.room_number} ({r.occupied_count}/{r.capacity} beds){disabled ? ' — FULL' : ''}
                  </option>
                );
              })}
            </select>
          </div>
          <div className="field">
            <label htmlFor="t-join">Joining Date *</label>
            <input
              id="t-join"
              type="date"
              required
              value={joiningDate}
              onChange={(e) => setJoiningDate(e.target.value)}
            />
          </div>
        </div>

        <div className="field">
          <label>Rent Duration Plan</label>
          <div className="segmented-tabs segmented-tabs--3" role="group" aria-label="Rent duration plan">
            <button
              type="button"
              className={`segmented-tab ${durationPlan === '1m' ? 'is-active' : ''}`}
              onClick={() => handlePlanSelect('1m')}
            >
              Monthly (1 Month)
            </button>
            <button
              type="button"
              className={`segmented-tab ${durationPlan === '3m' ? 'is-active' : ''}`}
              onClick={() => handlePlanSelect('3m')}
            >
              For 3 Months
            </button>
            <button
              type="button"
              className={`segmented-tab ${durationPlan === 'custom' ? 'is-active' : ''}`}
              onClick={() => handlePlanSelect('custom')}
            >
              Custom Dates
            </button>
          </div>
        </div>

        <div className="form-grid-2">
          <div className="field">
            <label htmlFor="t-start">Rent Start Date *</label>
            <input
              id="t-start"
              type="date"
              required
              value={cycleStartDate}
              onChange={(e) => {
                const nextStart = e.target.value;
                setCycleStartDate(nextStart);
                if (durationPlan === '1m') setCycleEndDate(addMonthsISO(nextStart, 1));
                else if (durationPlan === '3m') setCycleEndDate(addMonthsISO(nextStart, 3));
              }}
            />
          </div>
          <div className="field">
            <label htmlFor="t-end">Rent End Date *</label>
            <input
              id="t-end"
              type="date"
              required
              value={cycleEndDate}
              onChange={(e) => {
                setCycleEndDate(e.target.value);
                setDurationPlan('custom');
              }}
            />
          </div>
        </div>

        <div className="form-grid-2">
          <div className="field">
            <label htmlFor="t-rent">
              {durationPlan === '3m' ? 'Rent (3 Months) (₹) *' : durationPlan === '1m' ? 'Monthly Rent (₹) *' : 'Rent Amount (₹) *'}
            </label>
            <input
              id="t-rent"
              type="text"
              inputMode="decimal"
              required
              placeholder="e.g. 6500"
              value={rentAmount}
              onChange={(e) => setRentAmount(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="t-paid">Paid So Far (₹)</label>
            <input
              id="t-paid"
              type="text"
              inputMode="decimal"
              placeholder="0"
              value={paidAmount}
              onChange={(e) => setPaidAmount(e.target.value)}
            />
          </div>
        </div>

        <div className="form-grid-2">
          <div className="field">
            <label htmlFor="t-emerg">Parent / Emergency Contact</label>
            <input
              id="t-emerg"
              type="text"
              placeholder="Name & phone (optional)"
              value={emergencyContact}
              onChange={(e) => setEmergencyContact(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="t-id">ID Proof (Aadhar / ID No.)</label>
            <input
              id="t-id"
              type="text"
              placeholder="Optional"
              value={idProof}
              onChange={(e) => setIdProof(e.target.value)}
            />
          </div>
        </div>

        <div className="field">
          <label htmlFor="t-notes">Notes</label>
          <input
            id="t-notes"
            type="text"
            placeholder="Any personal details or remarks"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <div className="dialog-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={loading}>
            {loading && <RentmateSpinner size="xs" />}
            {loading ? 'Saving...' : isEdit ? 'Save Changes' : 'Add Person'}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
