import React, { useState } from 'react';
import {
  ArrowRight,
  BedDouble,
  BedSingle,
  Edit3,
  IndianRupee,
  LogOut,
  MessageCircle,
  Phone,
  Plus,
  Trash2,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import ModalDialog from './ModalDialog.jsx';
import { apiRequest } from '../api.js';
import { formatDateShort, formatINR, getDaysLabel, openWhatsAppChat } from '../utils.js';
import { RentmateSpinner } from './RentmateEmblem.jsx';

export default function RoomsTab({
  rooms,
  isAdmin = false,
  whatsappTemplate,
  whatsappMode = 'auto',
  onRefresh,
  onAddPersonToRoom,
  onOpenPayment,
  onEditPerson,
}) {
  const [roomModalOpen, setRoomModalOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState(null);
  const [roomNumber, setRoomNumber] = useState('');
  const [floor, setFloor] = useState('');
  const [capacity, setCapacity] = useState('3');
  const [defaultRent, setDefaultRent] = useState('6500');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [confirmDeleteRoom, setConfirmDeleteRoom] = useState(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const [selectedBed, setSelectedBed] = useState(null); // { resident, bedNumber, roomNumber }
  const [removingPerson, setRemovingPerson] = useState(null);
  const [removeLoading, setRemoveLoading] = useState(false);
  const [removeError, setRemoveError] = useState('');
  const [movingPerson, setMovingPerson] = useState(null);
  const [targetRoomId, setTargetRoomId] = useState('');
  const [moveLoading, setMoveLoading] = useState(false);
  const [moveError, setMoveError] = useState('');

  function openNewRoom() {
    setEditingRoom(null);
    setRoomNumber('');
    setFloor('');
    setCapacity('3');
    setDefaultRent('6500');
    setNotes('');
    setError('');
    setRoomModalOpen(true);
  }

  function openEditRoom(room) {
    setEditingRoom(room);
    setRoomNumber(room.room_number);
    setFloor(room.floor || '');
    setCapacity(String(room.capacity));
    setDefaultRent(String(room.default_rent || 0));
    setNotes(room.notes || '');
    setError('');
    setRoomModalOpen(true);
  }

  async function handleSaveRoom(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const payload = {
        room_number: roomNumber,
        floor,
        capacity: Number(capacity),
        default_rent: Number(defaultRent || 0),
        notes,
      };
      if (editingRoom) {
        await apiRequest(`/api/rooms/${editingRoom.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest('/api/rooms', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setRoomModalOpen(false);
      onRefresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function openDeleteRoom(room) {
    setDeleteError('');
    setConfirmDeleteRoom(room);
  }

  async function handleConfirmDeleteRoom() {
    if (!confirmDeleteRoom) return;
    setDeleteError('');
    setDeleteLoading(true);
    try {
      await apiRequest(`/api/rooms/${confirmDeleteRoom.id}`, { method: 'DELETE' });
      setConfirmDeleteRoom(null);
      onRefresh();
    } catch (err) {
      setDeleteError(err.message);
    } finally {
      setDeleteLoading(false);
    }
  }

  async function handleRemovePerson(mode) {
    if (!removingPerson) return;
    setRemoveError('');
    setRemoveLoading(true);
    try {
      if (mode === 'vacate') {
        await apiRequest(`/api/tenants/${removingPerson.id}/vacate`, {
          method: 'POST',
          body: JSON.stringify({}),
        });
      } else {
        await apiRequest(`/api/tenants/${removingPerson.id}`, { method: 'DELETE' });
      }
      setRemovingPerson(null);
      setSelectedBed(null);
      onRefresh();
    } catch (err) {
      setRemoveError(err.message);
    } finally {
      setRemoveLoading(false);
    }
  }

  async function handleWhatsApp(resident) {
    openWhatsAppChat(resident, whatsappTemplate, whatsappMode);
    try {
      await apiRequest(`/api/tenants/${resident.id}/reminded`, { method: 'POST' });
      onRefresh();
    } catch {
      // non-blocking
    }
  }

  function openMoveModal(person) {
    const candidates = rooms.filter((r) => r.id !== person.room_id && !r.is_full);
    setMoveError('');
    setTargetRoomId(candidates[0] ? String(candidates[0].id) : '');
    setMovingPerson(person);
  }

  async function handleConfirmMove(e) {
    e.preventDefault();
    if (!movingPerson || !targetRoomId) return;
    setMoveError('');
    setMoveLoading(true);
    try {
      await apiRequest(`/api/tenants/${movingPerson.id}/move`, {
        method: 'POST',
        body: JSON.stringify({ room_id: Number(targetRoomId) }),
      });
      setMovingPerson(null);
      setRemovingPerson(null);
      setSelectedBed(null);
      onRefresh();
    } catch (err) {
      setMoveError(err.message);
    } finally {
      setMoveLoading(false);
    }
  }

  return (
    <div className="stack-lg">
      <div className="section-toolbar">
        <div>
          <h2 className="panel-title">PG Rooms &amp; Bed Allotment</h2>
          <p className="muted small">
            {isAdmin
              ? 'Click any filled bed to view details, update rent, or remove. Click a free bed to add a person.'
              : 'View-only mode: click any filled bed to inspect resident and rent details.'}
          </p>
        </div>
        {isAdmin && (
          <button type="button" className="btn btn-primary" onClick={openNewRoom}>
            <Plus size={18} /> Add Room
          </button>
        )}
      </div>

      {rooms.length > 0 && (
        <div className="bed-legend" aria-label="Bed status legend">
          <span className="legend-item">
            <span className="legend-swatch legend-swatch--occupied" /> Occupied Bed (Click for details)
          </span>
          <span className="legend-item">
            <span className="legend-swatch legend-swatch--vacant" /> Available Bed{isAdmin ? ' (Click to add)' : ''}
          </span>
        </div>
      )}

      {rooms.length === 0 ? (
        <section className="panel empty-state">
          <BedDouble size={36} className="muted" />
          <p>
            {isAdmin
              ? 'No rooms added yet. Create your first room (e.g. Room 101 with 3-person limit).'
              : 'No rooms have been added yet.'}
          </p>
          {isAdmin && (
            <button type="button" className="btn btn-primary" onClick={openNewRoom}>
              <Plus size={18} /> Add First Room
            </button>
          )}
        </section>
      ) : (
        <div className="rooms-grid">
          {rooms.map((room) => {
            const beds = Array.from({ length: room.capacity }, (_, idx) => room.residents[idx] || null);
            return (
              <article key={room.id} className={`room-card ${room.is_full ? 'room-card--full' : ''}`}>
                <div className="room-card-head">
                  <div>
                    <div className="room-title-row">
                      <h3>Room {room.room_number}</h3>
                      {room.floor && <span className="muted small">• {room.floor}</span>}
                    </div>
                    <div className="muted small">
                      Limit: <strong>{room.occupied_count} / {room.capacity}</strong> beds
                      {room.default_rent > 0 ? ` • Base ${formatINR(room.default_rent)}` : ''}
                    </div>
                  </div>
                  {isAdmin && (
                    <div className="icon-actions">
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`Edit Room ${room.room_number}`}
                        onClick={() => openEditRoom(room)}
                      >
                        <Edit3 size={16} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn icon-btn--danger"
                        aria-label={`Delete Room ${room.room_number}`}
                        onClick={() => openDeleteRoom(room)}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  )}
                </div>

                {/* Interactive Bed Allotment Map */}
                <div className="bed-grid" role="group" aria-label={`Beds in Room ${room.room_number}`}>
                  {beds.map((resident, i) => {
                    const bedNum = i + 1;
                    if (resident) {
                      const dotClass = resident.payment_status === 'paid' ? 'bed-dot--paid' : 'bed-dot--unpaid';
                      return (
                        <button
                          key={resident.id}
                          type="button"
                          className="bed-tile bed-tile--occupied"
                          onClick={() =>
                            setSelectedBed({
                              resident,
                              bedNumber: bedNum,
                              roomNumber: room.room_number,
                            })
                          }
                          aria-label={`Bed ${bedNum}: ${resident.name}, click for details`}
                        >
                          <span className={`bed-status-dot ${dotClass}`} aria-hidden="true" />
                          <BedSingle size={26} className="bed-tile-icon" />
                          <span className="bed-tile-name">{resident.name}</span>
                          <span className="bed-tile-sub">Bed #{bedNum}</span>
                        </button>
                      );
                    }

                    return isAdmin ? (
                      <button
                        key={`empty-${i}`}
                        type="button"
                        className="bed-tile bed-tile--vacant"
                        onClick={() => onAddPersonToRoom(room.id)}
                        aria-label={`Vacant Bed ${bedNum} in Room ${room.room_number}, click to add person`}
                      >
                        <BedSingle size={26} className="bed-tile-icon" />
                        <span className="bed-tile-name">Free Bed</span>
                        <span className="bed-tile-sub">Bed #{bedNum} • + Add</span>
                      </button>
                    ) : (
                      <div key={`empty-${i}`} className="bed-tile bed-tile--vacant bed-tile--static">
                        <BedSingle size={26} className="bed-tile-icon" />
                        <span className="bed-tile-name">Available</span>
                        <span className="bed-tile-sub">Bed #{bedNum}</span>
                      </div>
                    );
                  })}
                </div>

                <div className="room-card-foot">
                  <span className={`badge ${room.is_full ? 'badge--full' : 'badge--vacant'}`}>
                    {room.is_full ? 'Room Full' : `${room.available_beds} Bed(s) Free`}
                  </span>
                  {isAdmin && (
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={room.is_full}
                      onClick={() => onAddPersonToRoom(room.id)}
                    >
                      <UserPlus size={16} /> Add Person
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Bed / Resident Details Modal */}
      <ModalDialog
        open={Boolean(selectedBed)}
        onClose={() => setSelectedBed(null)}
        title={
          selectedBed
            ? `Room ${selectedBed.roomNumber} • Bed #${selectedBed.bedNumber} — ${selectedBed.resident.name}`
            : 'Bed Details'
        }
        titleId="bed-details-title"
      >
        {selectedBed && (
          <div className="stack-form">
            <div className="bed-detail-badges">
              <span className="room-pill">Room {selectedBed.roomNumber}</span>
              <span className={`badge badge--${selectedBed.resident.payment_status}`}>
                {selectedBed.resident.payment_status === 'paid' ? 'Paid' : 'Unpaid'}
              </span>
              {(selectedBed.resident.balance_amount > 0 || selectedBed.resident.is_due_alert) && (
                <span className={`badge ${selectedBed.resident.days_left < 0 ? 'badge--overdue' : 'badge--soon'}`}>
                  {getDaysLabel(selectedBed.resident.days_left)}
                </span>
              )}
            </div>

            <div className="info-box">
              <div className="info-row">
                <span className="muted">Full Name</span>
                <strong>{selectedBed.resident.name}</strong>
              </div>
              <div className="info-row">
                <span className="muted">Phone Number</span>
                <strong>
                  <Phone size={13} style={{ verticalAlign: 'text-bottom' }} /> {selectedBed.resident.phone}
                </strong>
              </div>
              <div className="info-row">
                <span className="muted">Joining Date</span>
                <span>{formatDateShort(selectedBed.resident.joining_date)}</span>
              </div>
              {selectedBed.resident.stay_duration && (
                <div className="info-row">
                  <span className="muted">Staying Duration</span>
                  <span>{selectedBed.resident.stay_duration}</span>
                </div>
              )}
              <div className="info-row">
                <span className="muted">Roommates</span>
                <span>{selectedBed.resident.roommates || 'None (Solo)'}</span>
              </div>
              <div className="info-row">
                <span className="muted">Rent Period</span>
                <strong>
                  {formatDateShort(selectedBed.resident.cycle_start_date)} →{' '}
                  {formatDateShort(selectedBed.resident.cycle_end_date)}
                </strong>
              </div>
              <div className="info-row">
                <span className="muted">Rent Amount</span>
                <strong>{formatINR(selectedBed.resident.rent_amount)}</strong>
              </div>
              <div className="info-row">
                <span className="muted">Paid So Far</span>
                <strong className="text-success">{formatINR(selectedBed.resident.paid_amount)}</strong>
              </div>
              <div className="info-row">
                <span className="muted">Balance Due</span>
                <strong className={selectedBed.resident.balance_amount > 0 ? 'text-danger' : 'text-success'}>
                  {formatINR(selectedBed.resident.balance_amount)}
                </strong>
              </div>
              {selectedBed.resident.emergency_contact && (
                <div className="info-row">
                  <span className="muted">Emergency Contact</span>
                  <span>{selectedBed.resident.emergency_contact}</span>
                </div>
              )}
              {selectedBed.resident.id_proof && (
                <div className="info-row">
                  <span className="muted">ID Proof</span>
                  <span>{selectedBed.resident.id_proof}</span>
                </div>
              )}
              {selectedBed.resident.notes && (
                <div className="info-row">
                  <span className="muted">Notes</span>
                  <span>{selectedBed.resident.notes}</span>
                </div>
              )}
            </div>

            {isAdmin ? (
              <div className="dialog-actions dialog-actions--wrap">
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => {
                    const res = selectedBed.resident;
                    setSelectedBed(null);
                    onOpenPayment(res);
                  }}
                >
                  <IndianRupee size={15} /> Update Payment
                </button>
                {(selectedBed.resident.balance_amount > 0 || selectedBed.resident.is_due_alert) && (
                  <button
                    type="button"
                    className="btn btn-sm btn-wa"
                    onClick={() => handleWhatsApp(selectedBed.resident)}
                  >
                    <MessageCircle size={15} /> WhatsApp
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  onClick={() => {
                    const res = selectedBed.resident;
                    setSelectedBed(null);
                    onEditPerson(res);
                  }}
                >
                  <Edit3 size={15} /> Edit Details
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  onClick={() => openMoveModal(selectedBed.resident)}
                >
                  <ArrowRight size={15} /> Move Room
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-danger-outline"
                  onClick={() => {
                    setRemoveError('');
                    setRemovingPerson(selectedBed.resident);
                  }}
                >
                  <UserMinus size={15} /> Remove
                </button>
              </div>
            ) : (
              <div className="dialog-actions">
                <button type="button" className="btn btn-outline" onClick={() => setSelectedBed(null)}>
                  Close
                </button>
              </div>
            )}
          </div>
        )}
      </ModalDialog>

      {/* Add / Edit Room Modal */}
      <ModalDialog
        open={roomModalOpen}
        onClose={() => setRoomModalOpen(false)}
        title={editingRoom ? `Edit Room ${editingRoom.room_number}` : 'Add New Room'}
        titleId="room-modal-title"
      >
        <form onSubmit={handleSaveRoom} className="stack-form">
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}

          <div className="form-grid-2">
            <div className="field">
              <label htmlFor="r-num">Room Number / Name *</label>
              <input
                id="r-num"
                type="text"
                required
                placeholder="e.g. 101 or 204-A"
                value={roomNumber}
                onChange={(e) => setRoomNumber(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="r-floor">Floor (Optional)</label>
              <input
                id="r-floor"
                type="text"
                placeholder="e.g. 1st Floor"
                value={floor}
                onChange={(e) => setFloor(e.target.value)}
              />
            </div>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label htmlFor="r-cap">Person Limit (Max Beds) *</label>
              <input
                id="r-cap"
                type="text"
                inputMode="numeric"
                required
                placeholder="e.g. 2, 3, 4"
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="r-rent">Suggested Monthly Rent (₹)</label>
              <input
                id="r-rent"
                type="text"
                inputMode="decimal"
                placeholder="e.g. 6500"
                value={defaultRent}
                onChange={(e) => setDefaultRent(e.target.value)}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="r-notes">Notes (Optional)</label>
            <input
              id="r-notes"
              type="text"
              placeholder="e.g. Attached washroom, AC"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          <div className="dialog-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setRoomModalOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading && <RentmateSpinner size="xs" />}
              {loading ? 'Saving...' : editingRoom ? 'Update Room' : 'Create Room'}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Delete Room Confirmation Modal */}
      <ModalDialog
        open={Boolean(confirmDeleteRoom)}
        onClose={() => !deleteLoading && setConfirmDeleteRoom(null)}
        title={confirmDeleteRoom ? `Delete Room ${confirmDeleteRoom.room_number}?` : 'Delete Room'}
        titleId="delete-room-title"
      >
        <div className="stack-form">
          <p className="muted">
            Are you sure you want to delete <strong>Room {confirmDeleteRoom?.room_number}</strong>? This action cannot be undone.
          </p>

          {deleteError && (
            <div className="form-error" role="alert">
              {deleteError}
            </div>
          )}

          <div className="dialog-actions">
            <button
              type="button"
              className="btn btn-outline"
              autoFocus
              disabled={deleteLoading}
              onClick={() => setConfirmDeleteRoom(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={deleteLoading}
              onClick={handleConfirmDeleteRoom}
            >
              {deleteLoading ? <RentmateSpinner size="xs" /> : <Trash2 size={16} />}
              {deleteLoading ? 'Deleting...' : 'Delete Room'}
            </button>
          </div>
        </div>
      </ModalDialog>

      {/* Remove Person Confirmation Modal */}
      <ModalDialog
        open={Boolean(removingPerson)}
        onClose={() => !removeLoading && setRemovingPerson(null)}
        title={removingPerson ? `Remove ${removingPerson.name}?` : 'Remove Person'}
        titleId="remove-person-room-title"
      >
        <div className="stack-form">
          <p className="muted">
            Remove <strong>{removingPerson?.name}</strong> from <strong>Room {removingPerson?.room_number}</strong> and free this bed?
          </p>

          {removeError && (
            <div className="form-error" role="alert">
              {removeError}
            </div>
          )}

          <div className="dialog-actions dialog-actions--wrap">
            <button
              type="button"
              className="btn btn-outline"
              autoFocus
              disabled={removeLoading}
              onClick={() => setRemovingPerson(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-outline"
              disabled={removeLoading}
              onClick={() => {
                const person = removingPerson;
                setRemovingPerson(null);
                openMoveModal(person);
              }}
            >
              <ArrowRight size={16} /> Move to Another Room
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={removeLoading}
              onClick={() => handleRemovePerson('vacate')}
            >
              {removeLoading ? <RentmateSpinner size="xs" /> : <LogOut size={16} />}
              Vacate PG (Save History)
            </button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={removeLoading}
              onClick={() => handleRemovePerson('delete')}
            >
              {removeLoading ? <RentmateSpinner size="xs" /> : <Trash2 size={16} />}
              Delete Permanently
            </button>
          </div>
        </div>
      </ModalDialog>

      {/* Move Person to Another Room Modal */}
      <ModalDialog
        open={Boolean(movingPerson)}
        onClose={() => !moveLoading && setMovingPerson(null)}
        title={movingPerson ? `Move ${movingPerson.name} to Another Room` : 'Move Room'}
        titleId="move-room-title"
      >
        <form onSubmit={handleConfirmMove} className="stack-form">
          <p className="muted small">
            Moving <strong>{movingPerson?.name}</strong> from <strong>Room {movingPerson?.room_number}</strong> keeps them{' '}
            <strong>Active</strong> (they will NOT be marked as Vacated).
          </p>

          {moveError && (
            <div className="form-error" role="alert">
              {moveError}
            </div>
          )}

          {rooms.filter((r) => r.id !== movingPerson?.room_id && !r.is_full).length === 0 ? (
            <div className="helper-banner">
              No other rooms have vacant beds right now. Increase room capacity or add a new room first.
            </div>
          ) : (
            <div className="field">
              <label htmlFor="move-target-room">Select New Room *</label>
              <select
                id="move-target-room"
                required
                value={targetRoomId}
                onChange={(e) => setTargetRoomId(e.target.value)}
              >
                {rooms
                  .filter((r) => r.id !== movingPerson?.room_id && !r.is_full)
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      Room {r.room_number} ({r.occupied_count}/{r.capacity} beds • {r.available_beds} free)
                    </option>
                  ))}
              </select>
            </div>
          )}

          <div className="dialog-actions">
            <button
              type="button"
              className="btn btn-outline"
              disabled={moveLoading}
              onClick={() => setMovingPerson(null)}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={moveLoading || !targetRoomId}
            >
              {moveLoading ? <RentmateSpinner size="xs" /> : <ArrowRight size={16} />}
              {moveLoading ? 'Moving...' : 'Confirm Move'}
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
