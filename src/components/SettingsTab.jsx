import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { apiRequest } from '../api.js';
import { RentmateSpinner } from './RentmateEmblem.jsx';

export default function SettingsTab({ settings, onRefresh }) {
  const [pgName, setPgName] = useState(settings?.pg_name || 'RENTMATE');
  const [dueAlertDays, setDueAlertDays] = useState(settings?.due_alert_days || '7');
  const [waMode, setWaMode] = useState(settings?.whatsapp_mode || 'auto');
  const [waGroupLink, setWaGroupLink] = useState(settings?.whatsapp_group_link || '');
  const [waTemplate, setWaTemplate] = useState(settings?.whatsapp_template || '');
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const settingsSignature = settings ? JSON.stringify(settings) : '';

  useEffect(() => {
    if (!settings) return;
    setPgName(settings.pg_name || 'RENTMATE');
    setDueAlertDays(settings.due_alert_days || '7');
    setWaMode(settings.whatsapp_mode || 'auto');
    setWaGroupLink(settings.whatsapp_group_link || '');
    setWaTemplate(settings.whatsapp_template || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsSignature]);

  async function handleSaveSettings(e) {
    e.preventDefault();
    setSaving(true);
    setSavedMsg('');
    setErrorMsg('');
    try {
      await apiRequest('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          pg_name: pgName,
          due_alert_days: Number(dueAlertDays),
          whatsapp_mode: waMode,
          whatsapp_group_link: waGroupLink.trim(),
          whatsapp_template: waTemplate,
        }),
      });
      setSavedMsg('Settings saved successfully!');
      onRefresh();
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="stack-lg">
      <div className="section-toolbar">
        <div>
          <h2 className="panel-title">PG & WhatsApp Settings</h2>
          <p className="muted small">Configure PG hostel name, 1-week alert days, and WhatsApp reminder message.</p>
        </div>
      </div>

      <section className="panel" aria-labelledby="pg-settings-title">
        <h3 id="pg-settings-title" className="sr-only">
          Settings Form
        </h3>
        <form onSubmit={handleSaveSettings} className="stack-form">
          <div className="form-grid-2">
            <div className="field">
              <label htmlFor="s-pgname">PG / Hostel Name *</label>
              <input
                id="s-pgname"
                type="text"
                required
                minLength={2}
                value={pgName}
                onChange={(e) => setPgName(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="s-days">Due Alert Window (Days Before End Date) *</label>
              <input
                id="s-days"
                type="text"
                inputMode="numeric"
                required
                value={dueAlertDays}
                onChange={(e) => setDueAlertDays(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="s-wamode">WhatsApp Open Target</label>
              <select id="s-wamode" value={waMode} onChange={(e) => setWaMode(e.target.value)}>
                <option value="auto">Auto (Mobile: WhatsApp App • PC: Chrome WhatsApp Web)</option>
                <option value="app">WhatsApp App Always (PC Windows/Mac App &amp; Mobile App)</option>
                <option value="web">Chrome / Browser WhatsApp Web Always</option>
              </select>
            </div>
          </div>

          <div className="field">
            <label htmlFor="s-wagroup">PG Residents WhatsApp Group Link (Optional)</label>
            <input
              id="s-wagroup"
              type="url"
              placeholder="https://chat.whatsapp.com/..."
              value={waGroupLink}
              onChange={(e) => setWaGroupLink(e.target.value)}
            />
            <span className="muted tiny">
              Save your single PG Residents WhatsApp Group invite link to open &amp; send news/photos in 1 click.
            </span>
          </div>

          <div className="field">
            <label htmlFor="s-wa">WhatsApp Reminder Template</label>
            <textarea
              id="s-wa"
              rows={3}
              required
              value={waTemplate}
              onChange={(e) => setWaTemplate(e.target.value)}
            />
            <span className="muted tiny">
              Variables: {'{{name}}'}, {'{{room}}'}, {'{{start_date}}'}, {'{{end_date}}'}, {'{{rent}}'}, {'{{paid}}'},{' '}
              {'{{balance}}'}, {'{{days_left}}'}, {'{{due_status}}'}
            </span>
          </div>

          <div className="btn-row">
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? <RentmateSpinner size="xs" /> : <Save size={16} />}
              {saving ? 'Saving...' : 'Save Settings'}
            </button>
            {savedMsg && (
              <span className="text-success small" role="status">
                {savedMsg}
              </span>
            )}
            {errorMsg && (
              <span className="text-danger small" role="alert">
                {errorMsg}
              </span>
            )}
          </div>
        </form>
      </section>
    </div>
  );
}
