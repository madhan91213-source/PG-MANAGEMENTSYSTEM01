import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, ExternalLink, MessageCircle, Save, Users } from 'lucide-react';
import ModalDialog from './ModalDialog.jsx';
import { apiRequest } from '../api.js';
import { formatResidentNumbersList } from '../utils.js';
import { RentmateSpinner } from './RentmateEmblem.jsx';

export default function PgGroupModal({ open, onClose, groupLink = '', activeTenants = [], onSaved }) {
  const [linkInput, setLinkInput] = useState(groupLink);
  const [noticeText, setNoticeText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  useEffect(() => {
    if (!open) return;
    setLinkInput(groupLink || '');
    setError('');
    setStatusMsg('');
  }, [open, groupLink]);

  const memberLines = useMemo(() => formatResidentNumbersList(activeTenants), [activeTenants]);

  async function handleSaveLink(e) {
    e.preventDefault();
    setError('');
    setStatusMsg('');
    setSaving(true);
    try {
      await apiRequest('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({ whatsapp_group_link: linkInput.trim() }),
      });
      setStatusMsg('PG WhatsApp Group link saved!');
      onSaved?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleCopyNumbers() {
    if (memberLines.length === 0) return;
    try {
      await navigator.clipboard.writeText(memberLines.join('\n'));
      setStatusMsg(`Copied ${memberLines.length} active resident number${memberLines.length === 1 ? '' : 's'}!`);
      setError('');
    } catch {
      setError('Could not copy automatically. Select numbers manually.');
    }
  }

  async function handleOpenGroup() {
    const targetUrl = (linkInput || groupLink || '').trim();
    if (!targetUrl) {
      setError('Save your PG WhatsApp Group link first (e.g. https://chat.whatsapp.com/...).');
      return;
    }
    if (noticeText.trim()) {
      try {
        await navigator.clipboard.writeText(noticeText.trim());
        setStatusMsg('Notice copied! Paste (Ctrl+V / Long-press Paste) inside your WhatsApp Group.');
      } catch {
        // non-blocking
      }
    }
    window.open(targetUrl, '_blank', 'noopener,noreferrer');
  }

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="PG Residents WhatsApp Group"
      titleId="pg-wa-group-title"
      size="lg"
    >
      <div className="stack-form">
        <p className="helper-banner">
          Keep one <strong>PG Residents WhatsApp Group</strong> (tip: set group setting{' '}
          <strong>Send messages → Only Admins</strong>). Type news/text below or attach any photo inside the group to
          send to everyone in 1 click.
        </p>

        <form onSubmit={handleSaveLink} className="stack-form">
          <div className="field">
            <label htmlFor="pg-group-link">WhatsApp Group Invite Link</label>
            <div className="group-link-row">
              <input
                id="pg-group-link"
                type="url"
                placeholder="https://chat.whatsapp.com/..."
                value={linkInput}
                onChange={(e) => setLinkInput(e.target.value)}
              />
              <button type="submit" className="btn btn-outline" disabled={saving}>
                {saving ? <RentmateSpinner size="xs" /> : <Save size={16} />}
                {saving ? 'Saving...' : 'Save Link'}
              </button>
            </div>
          </div>
        </form>

        <div className="field">
          <label htmlFor="pg-notice-msg">Quick Announcement / News Text (Optional)</label>
          <textarea
            id="pg-notice-msg"
            rows={3}
            placeholder="e.g. Notice: Water tank cleaning tomorrow 10 AM–12 PM. Please store water."
            value={noticeText}
            onChange={(e) => setNoticeText(e.target.value)}
          />
          <span className="muted tiny">
            If typed, clicking <strong>Open PG WhatsApp Group</strong> copies this notice so you can paste &amp; attach photos directly in your group.
          </span>
        </div>

        <div className="info-box">
          <div className="info-row">
            <span className="muted">
              <Users size={14} style={{ verticalAlign: 'text-bottom' }} /> Active Residents
            </span>
            <button
              type="button"
              className="btn btn-sm btn-outline"
              disabled={memberLines.length === 0}
              onClick={handleCopyNumbers}
            >
              <Copy size={14} /> Copy All Numbers ({memberLines.length})
            </button>
          </div>
          {memberLines.length > 0 && (
            <div className="muted tiny" style={{ whiteSpace: 'pre-line', marginTop: '0.25rem' }}>
              {memberLines.join('\n')}
            </div>
          )}
        </div>

        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        {statusMsg && (
          <div className="toast-banner" role="status">
            <Check size={16} />
            <span>{statusMsg}</span>
          </div>
        )}

        <div className="dialog-actions">
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="btn btn-wa"
            disabled={!((linkInput || groupLink || '').trim())}
            onClick={handleOpenGroup}
          >
            <MessageCircle size={16} />
            {noticeText.trim() ? 'Copy News & Open PG Group' : 'Open PG WhatsApp Group'}
            <ExternalLink size={14} />
          </button>
        </div>
      </div>
    </ModalDialog>
  );
}
