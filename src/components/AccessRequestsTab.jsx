import React, { useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Phone,
  ShieldCheck,
  ShieldMinus,
  ShieldPlus,
  Smartphone,
  Trash2,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import ModalDialog from './ModalDialog.jsx';
import { apiRequest } from '../api.js';
import { formatDateTimeShort } from '../utils.js';
import { RentmateSpinner } from './RentmateEmblem.jsx';

export default function AccessRequestsTab({ users, currentUser, onRefresh }) {
  const isAdmin = currentUser?.role === 'super_admin' || currentUser?.role === 'admin';
  const isPrimaryOwner = currentUser?.role === 'super_admin';

  const [filter, setFilter] = useState('all'); // 'all' | 'pending' | 'approved' | 'blocked'
  const [busyId, setBusyId] = useState(null);
  const [confirmDeleteUser, setConfirmDeleteUser] = useState(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [actionError, setActionError] = useState('');

  // Change own PIN state
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showPins, setShowPins] = useState(false);
  const [pinLoading, setPinLoading] = useState(false);
  const [pinError, setPinError] = useState('');
  const [pinSuccess, setPinSuccess] = useState('');

  const counts = useMemo(() => {
    return {
      all: users.length,
      pending: users.filter((u) => u.status === 'pending').length,
      approved: users.filter((u) => u.status === 'approved').length,
      blocked: users.filter((u) => u.status === 'rejected' || u.status === 'revoked').length,
    };
  }, [users]);

  const filteredUsers = useMemo(() => {
    if (filter === 'pending') return users.filter((u) => u.status === 'pending');
    if (filter === 'approved') return users.filter((u) => u.status === 'approved');
    if (filter === 'blocked') return users.filter((u) => u.status === 'rejected' || u.status === 'revoked');
    return users;
  }, [users, filter]);

  async function handleDecision(user, action) {
    setBusyId(user.id);
    setFeedback('');
    setActionError('');
    try {
      await apiRequest(`/api/admin/users/${user.id}/decision`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      const verb = action === 'approve' ? 'granted to' : action === 'reject' ? 'rejected for' : 'revoked for';
      setFeedback(`Access ${verb} ${user.name} (${user.phone}).`);
      onRefresh();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmDeleteUser() {
    if (!confirmDeleteUser) return;
    setDeleteLoading(true);
    setFeedback('');
    setActionError('');
    try {
      await apiRequest(`/api/admin/users/${confirmDeleteUser.id}`, { method: 'DELETE' });
      setFeedback(`Deleted ${confirmDeleteUser.name} (${confirmDeleteUser.phone}).`);
      setConfirmDeleteUser(null);
      onRefresh();
    } catch (err) {
      setActionError(err.message);
      setConfirmDeleteUser(null);
    } finally {
      setDeleteLoading(false);
    }
  }

  async function handleRoleChange(user, nextRole) {
    setBusyId(user.id);
    setFeedback('');
    setActionError('');
    try {
      await apiRequest(`/api/admin/users/${user.id}/role`, {
        method: 'POST',
        body: JSON.stringify({ role: nextRole }),
      });
      setFeedback(
        nextRole === 'admin'
          ? `${user.name} (${user.phone}) is now an Admin.`
          : `Admin role removed from ${user.name} (${user.phone}).`
      );
      onRefresh();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleChangeOwnPin(e) {
    e.preventDefault();
    setPinError('');
    setPinSuccess('');

    if (newPin.trim().length < 4 || newPin.trim().length > 16) {
      setPinError('New PIN / password must be 4 to 16 characters.');
      return;
    }
    if (newPin !== confirmPin) {
      setPinError('New PIN and Confirm PIN do not match.');
      return;
    }

    setPinLoading(true);
    try {
      await apiRequest('/api/auth/change-pin', {
        method: 'POST',
        body: JSON.stringify({ currentPin, newPin }),
      });
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
      setPinSuccess('Your PIN / password has been updated.');
    } catch (err) {
      setPinError(err.message);
    } finally {
      setPinLoading(false);
    }
  }

  function getInitials(name) {
    return String(name || '?')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase() || '')
      .join('');
  }

  return (
    <div className="stack-lg">
      {isAdmin ? (
        <>
          <div className="section-toolbar">
            <div>
              <h2 className="panel-title">Access Requests &amp; Admin Roles</h2>
              <p className="muted small">
                Only Admins can approve or revoke logins. Primary Admin can promote or remove Admin roles.
              </p>
            </div>
          </div>

          <div className="filter-pills" role="tablist" aria-label="Filter access requests by status">
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'all'}
              className={`filter-pill ${filter === 'all' ? 'is-active' : ''}`}
              onClick={() => setFilter('all')}
            >
              All ({counts.all})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'pending'}
              className={`filter-pill ${filter === 'pending' ? 'is-active' : ''}`}
              onClick={() => setFilter('pending')}
            >
              Pending ({counts.pending})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'approved'}
              className={`filter-pill ${filter === 'approved' ? 'is-active' : ''}`}
              onClick={() => setFilter('approved')}
            >
              Approved ({counts.approved})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'blocked'}
              className={`filter-pill ${filter === 'blocked' ? 'is-active' : ''}`}
              onClick={() => setFilter('blocked')}
            >
              Denied / Revoked ({counts.blocked})
            </button>
          </div>

          {feedback && (
            <div className="toast-banner" role="status">
              <Check size={17} />
              <span>{feedback}</span>
            </div>
          )}

          {actionError && (
            <div className="form-error" role="alert">
              {actionError}
            </div>
          )}

          <section className="panel" aria-label="Access request list">
            {filteredUsers.length === 0 ? (
              <div className="empty-state">
                <Clock size={30} className="muted" />
                <p>
                  {filter === 'pending'
                    ? 'No pending access requests right now.'
                    : 'No accounts found in this category.'}
                </p>
              </div>
            ) : (
              <div className="access-cards">
                {filteredUsers.map((u) => {
                  const isOwner = u.role === 'super_admin';
                  const isUserAdmin = u.role === 'admin';
                  const isSelf = currentUser?.id === u.id;
                  const isPending = u.status === 'pending';
                  const isApproved = u.status === 'approved';
                  const isBusy = busyId === u.id;
                  const canDecide = !isOwner && !isSelf && (isPrimaryOwner || !isUserAdmin);

                  return (
                    <article key={u.id} className={`access-card ${isPending ? 'access-card--pending' : ''}`}>
                      <div className="access-card-left">
                        <div className={`avatar-circle ${isPending ? 'avatar-circle--warn' : ''}`}>
                          {getInitials(u.name)}
                        </div>

                        <div className="access-details">
                          <div className="due-title-row">
                            <strong className="access-name">{u.name}</strong>
                            {isOwner ? (
                              <span className="badge badge--owner">
                                <ShieldCheck size={13} /> Primary Admin
                              </span>
                            ) : isUserAdmin ? (
                              <span className="badge badge--owner">
                                <ShieldCheck size={13} /> Admin
                              </span>
                            ) : (
                              <span className="badge badge--you">Member</span>
                            )}
                            {isSelf && <span className="badge badge--you">You</span>}
                            <span className={`badge badge--${u.status}`}>
                              {u.status === 'pending'
                                ? 'Pending Approval'
                                : u.status === 'approved'
                                ? 'Approved'
                                : u.status === 'rejected'
                                ? 'Denied'
                                : 'Revoked'}
                            </span>
                          </div>

                          <div className="access-meta">
                            <span>
                              <Phone size={14} /> <strong>{u.phone}</strong>
                            </span>
                            <span>
                              <Smartphone size={14} /> {u.device_info || 'Web Browser'}
                            </span>
                            <span>Requested: {formatDateTimeShort(u.created_at)}</span>
                          </div>
                        </div>
                      </div>

                      <div className="access-card-actions">
                        {isOwner || isSelf ? (
                          <span className="muted tiny">
                            {isOwner ? 'Primary Admin (cannot be removed)' : 'Currently signed in'}
                          </span>
                        ) : (
                          <>
                            {canDecide && isPending && (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-sm btn-primary"
                                  disabled={isBusy}
                                  onClick={() => handleDecision(u, 'approve')}
                                >
                                  {isBusy ? <RentmateSpinner size="xs" /> : <Check size={16} />} Grant Access
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-sm btn-danger-outline"
                                  disabled={isBusy}
                                  onClick={() => handleDecision(u, 'reject')}
                                >
                                  {isBusy ? <RentmateSpinner size="xs" /> : <X size={16} />} Deny Access
                                </button>
                              </>
                            )}

                            {isPrimaryOwner && isApproved && (
                              <button
                                type="button"
                                className={`btn btn-sm ${isUserAdmin ? 'btn-outline' : 'btn-primary'}`}
                                disabled={isBusy}
                                onClick={() => handleRoleChange(u, isUserAdmin ? 'member' : 'admin')}
                              >
                                {isBusy ? (
                                  <RentmateSpinner size="xs" />
                                ) : isUserAdmin ? (
                                  <ShieldMinus size={15} />
                                ) : (
                                  <ShieldPlus size={15} />
                                )}
                                {isUserAdmin ? 'Remove Admin' : 'Make Admin'}
                              </button>
                            )}

                            {canDecide && isApproved && (
                              <button
                                type="button"
                                className="btn btn-sm btn-danger-outline"
                                disabled={isBusy}
                                onClick={() => handleDecision(u, 'revoke')}
                              >
                                {isBusy ? <RentmateSpinner size="xs" /> : <UserX size={16} />} Revoke Access
                              </button>
                            )}

                            {canDecide && !isPending && !isApproved && (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-sm btn-primary"
                                  disabled={isBusy}
                                  onClick={() => handleDecision(u, 'approve')}
                                >
                                  {isBusy ? <RentmateSpinner size="xs" /> : <UserCheck size={16} />} Grant Access
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-sm btn-danger-outline"
                                  disabled={isBusy}
                                  onClick={() => setConfirmDeleteUser(u)}
                                >
                                  <Trash2 size={15} /> Delete
                                </button>
                              </>
                            )}
                          </>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </>
      ) : (
        <section className="panel">
          <div className="helper-banner">
            Signed in as <strong>{currentUser?.name}</strong> (View-Only Member • <code>{currentUser?.phone}</code>). Only
            Admins can approve requests or change the login password.
          </div>
        </section>
      )}

      {/* Change Admin & Shared Access Password Section (Admins Only) */}
      {isAdmin && (
      <section className="panel" aria-labelledby="change-pin-heading">
        <div className="panel-header">
          <div>
            <h3 id="change-pin-heading" className="panel-title">
              Change Password / PIN (Admin Only)
            </h3>
            <p className="muted small">
              Update the single shared PIN / password used by all accounts &amp; new access requests (Admin Only).
            </p>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-outline"
            aria-pressed={showPins}
            onClick={() => setShowPins((v) => !v)}
          >
            {showPins ? <EyeOff size={15} /> : <Eye size={15} />}
            {showPins ? 'Hide Password' : 'Show Password'}
          </button>
        </div>

        <form onSubmit={handleChangeOwnPin} className="stack-form">
          {pinError && (
            <div className="form-error" role="alert">
              {pinError}
            </div>
          )}
          {pinSuccess && (
            <div className="toast-banner" role="status">
              <Check size={17} />
              <span>{pinSuccess}</span>
            </div>
          )}

          <div className="form-grid-3">
            <div className="field">
              <label htmlFor="cp-current">Current Password *</label>
              <div className="input-with-icon">
                <Lock size={17} className="input-icon" />
                <input
                  id="cp-current"
                  type={showPins ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  placeholder="Enter current password"
                  value={currentPin}
                  onChange={(e) => setCurrentPin(e.target.value)}
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="cp-new">New Password *</label>
              <div className="input-with-icon">
                <KeyRound size={17} className="input-icon" />
                <input
                  id="cp-new"
                  type={showPins ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  minLength={4}
                  maxLength={16}
                  placeholder="4–16 characters"
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value)}
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="cp-confirm">Confirm New Password *</label>
              <div className="input-with-icon">
                <KeyRound size={17} className="input-icon" />
                <input
                  id="cp-confirm"
                  type={showPins ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  minLength={4}
                  maxLength={16}
                  placeholder="Re-enter new password"
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(e.target.value)}
                />
              </div>
            </div>
          </div>

          <div className="btn-row">
            <button type="submit" className="btn btn-primary" disabled={pinLoading}>
              {pinLoading ? <RentmateSpinner size="xs" /> : <KeyRound size={16} />}
              {pinLoading ? 'Updating...' : 'Update Password'}
            </button>
          </div>
        </form>
      </section>
      )}

      <ModalDialog
        open={Boolean(confirmDeleteUser)}
        onClose={() => !deleteLoading && setConfirmDeleteUser(null)}
        title={confirmDeleteUser ? `Delete ${confirmDeleteUser.name}?` : 'Delete User'}
        titleId="delete-user-title"
      >
        <div className="stack-form">
          <p className="muted">
            Permanently remove <strong>{confirmDeleteUser?.name}</strong> (<code>{confirmDeleteUser?.phone}</code>)
            from Access Requests? They will need Admin approval again if they re-register.
          </p>
          <div className="dialog-actions">
            <button
              type="button"
              className="btn btn-outline"
              autoFocus
              disabled={deleteLoading}
              onClick={() => setConfirmDeleteUser(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={deleteLoading}
              onClick={handleConfirmDeleteUser}
            >
              {deleteLoading ? <RentmateSpinner size="xs" /> : <Trash2 size={16} />}
              {deleteLoading ? 'Deleting...' : 'Delete User'}
            </button>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}
