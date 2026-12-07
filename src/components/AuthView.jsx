import React, { useEffect, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Lock,
  Phone,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  User,
} from 'lucide-react';
import { apiRequest, setToken } from '../api.js';
import { formatDateTimeShort, getDeviceLabel } from '../utils.js';
import { RentmateSpinner } from './RentmateEmblem.jsx';

export default function AuthView({
  hasUsers,
  pgName,
  pendingUser,
  sessionNotice = '',
  onAuthenticated,
  onRefreshStatus,
  onLogout,
}) {
  const [mode, setMode] = useState(hasUsers ? 'login' : 'register');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [statusNote, setStatusNote] = useState('');

  useEffect(() => {
    setMode(hasUsers ? 'login' : 'register');
  }, [hasUsers]);

  // Auto-poll while waiting for admin approval so the phone enters automatically once approved
  useEffect(() => {
    if (!pendingUser || pendingUser.status !== 'pending') return;
    const timer = setInterval(() => {
      onRefreshStatus?.();
    }, 4000);
    return () => clearInterval(timer);
  }, [pendingUser, onRefreshStatus]);

  async function handleManualStatusCheck() {
    setCheckingStatus(true);
    setStatusNote('');
    try {
      const res = await onRefreshStatus?.();
      const timeStr = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      if (res?.ok && res?.user?.status === 'pending') {
        setStatusNote(`Checked at ${timeStr} — Still waiting for Admin approval.`);
      } else if (res && !res.ok && res.error) {
        setStatusNote(`Could not check status: ${res.error}`);
      }
    } finally {
      setCheckingStatus(false);
    }
  }

  if (pendingUser) {
    const isPending = pendingUser.status === 'pending';
    return (
      <main className="auth-shell">
        <section className="auth-card status-card" aria-labelledby="approval-heading">
          <img src="/rentmate-logo.jpg" alt="RENTMATE" className="status-logo" />
          <div className={`status-icon ${isPending ? 'status-icon--pending' : 'status-icon--blocked'}`}>
            {isPending ? <Clock size={32} /> : <ShieldAlert size={32} />}
          </div>
          <h1 id="approval-heading" className="auth-title">
            {isPending ? 'Admin Approval Pending' : 'Admin Access Declined'}
          </h1>
          <p className="auth-subtitle">
            {isPending ? (
              <>
                Your request from <strong>{pendingUser.name}</strong> (<code>{pendingUser.phone}</code>) has been sent to
                the PG Admin.
                <br />
                Once the Admin grants access, this page will open automatically.
              </>
            ) : (
              <>
                Access for <strong>{pendingUser.name}</strong> (<code>{pendingUser.phone}</code>) is currently{' '}
                <strong>{pendingUser.status}</strong>. Please contact the PG Owner.
              </>
            )}
          </p>

          <div className="info-box">
            <div className="info-row">
              <span className="muted">Name</span>
              <strong>{pendingUser.name}</strong>
            </div>
            <div className="info-row">
              <span className="muted">Phone Number</span>
              <strong>{pendingUser.phone}</strong>
            </div>
            <div className="info-row">
              <span className="muted">Device</span>
              <span>{pendingUser.device_info || 'Web Browser'}</span>
            </div>
            <div className="info-row">
              <span className="muted">Requested At</span>
              <span>{formatDateTimeShort(pendingUser.created_at)}</span>
            </div>
          </div>

          {statusNote && (
            <div className="helper-banner" role="status">
              {statusNote}
            </div>
          )}

          <div className="btn-row btn-row--center">
            <button type="button" className="btn btn-primary" disabled={checkingStatus} onClick={handleManualStatusCheck}>
              {checkingStatus ? <RentmateSpinner size="xs" /> : <RefreshCw size={18} />}
              {checkingStatus ? 'Checking Status...' : 'Check Approval Status'}
            </button>
            <button type="button" className="btn btn-outline" onClick={onLogout}>
              Back to Sign In
            </button>
          </div>
        </section>
      </main>
    );
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const deviceInfo = getDeviceLabel();
      if (mode === 'register') {
        const res = await apiRequest('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({ name, phone, pin, deviceInfo }),
        });
        setToken(res.token);
        onAuthenticated(res);
      } else {
        const res = await apiRequest('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ phone, pin, deviceInfo }),
        });
        setToken(res.token);
        onAuthenticated(res);
      }
    } catch (err) {
      setError(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="auth-shell">
      <div className="auth-layout">
        {/* Left Feature Hero Panel */}
        <aside className="auth-hero" aria-label="RENTMATE overview">
          <div className="auth-hero-top">
            <div className="hero-logo-box">
              <img src="/rentmate-logo.jpg" alt="RENTMATE — Find, Stay, Feel at Home" className="hero-logo" />
            </div>
            <h1 className="hero-title">{pgName && pgName !== 'RENTMATE' ? pgName : 'PG Hostel Management'}</h1>
            <p className="hero-desc">
              Manage PG rooms with bed limits, person-wise rent start &amp; end dates, payment tracking, and 1-week prior WhatsApp alerts from any phone.
            </p>
          </div>

          <ul className="hero-features">
            <li>
              <CheckCircle2 size={18} />
              <span>Room-wise capacity limits &amp; vacant bed tracking</span>
            </li>
            <li>
              <BellRing size={18} />
              <span>Automatic 1-week prior rent due dashboard &amp; alerts</span>
            </li>
            <li>
              <Smartphone size={18} />
              <span>Multi-phone login with Owner Approval security</span>
            </li>
          </ul>
        </aside>

        {/* Right Sign In / Request Admin Access Card */}
        <section className="auth-card" aria-labelledby="auth-form-heading">
          <div className="auth-card-head">
            <h2 id="auth-form-heading" className="auth-title">
              {hasUsers ? (mode === 'login' ? 'Welcome Back' : 'Request Admin Access') : 'Setup Primary PG Owner'}
            </h2>
            <p className="auth-subtitle">
              {hasUsers
                ? mode === 'login'
                  ? 'Sign in with your approved phone number and password.'
                  : 'Enter your details and the PG password set by Admin to send an access request.'
                : 'Create the first Owner account. Future logins from other phones must enter this password and get your approval.'}
            </p>
          </div>

          {hasUsers ? (
            <div className="segmented-tabs" role="tablist" aria-label="Authentication mode">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                className={`segmented-tab ${mode === 'login' ? 'is-active' : ''}`}
                onClick={() => {
                  setMode('login');
                  setError('');
                }}
              >
                Sign In
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'register'}
                className={`segmented-tab ${mode === 'register' ? 'is-active' : ''}`}
                onClick={() => {
                  setMode('register');
                  setError('');
                }}
              >
                Request Admin Access
              </button>
            </div>
          ) : (
            <div className="first-owner-banner">
              <ShieldCheck size={20} />
              <span>First-time setup: This account becomes the Primary Owner automatically.</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="stack-form">
            {mode === 'register' && (
              <div className="field">
                <label htmlFor="auth-name">Full Name *</label>
                <div className="input-with-icon">
                  <User size={18} className="input-icon" />
                  <input
                    id="auth-name"
                    name="name"
                    type="text"
                    autoComplete="name"
                    required
                    minLength={2}
                    placeholder="e.g. Ravi Kumar"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
              </div>
            )}

            <div className="field">
              <label htmlFor="auth-phone">Mobile Number *</label>
              <div className="input-with-icon">
                <Phone size={18} className="input-icon" />
                <input
                  id="auth-phone"
                  name="phone"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel"
                  required
                  minLength={10}
                  placeholder="10-digit mobile number"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="auth-pin">
                {mode === 'register' && hasUsers ? 'Password Set by Admin *' : 'PIN / Password (4–16 chars) *'}
              </label>
              <div className="input-with-icon">
                <Lock size={18} className="input-icon" />
                <input
                  id="auth-pin"
                  name="pin"
                  type={showPin ? 'text' : 'password'}
                  autoComplete={mode === 'register' ? 'off' : 'current-password'}
                  required
                  minLength={4}
                  maxLength={16}
                  placeholder={
                    mode === 'register'
                      ? hasUsers
                        ? 'Enter password set by Admin'
                        : 'Set Owner password (4–16 chars)'
                      : 'Enter your password'
                  }
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                />
                <button
                  type="button"
                  className="input-trailing-btn"
                  aria-pressed={showPin}
                  aria-label={showPin ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPin((v) => !v)}
                >
                  {showPin ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            {mode === 'register' && hasUsers && (
              <div className="helper-banner">
                Your access request is only sent if you enter the exact password set by Admin. Wrong password will be rejected.
              </div>
            )}

            {(error || sessionNotice) && (
              <div className="form-error" role="alert">
                {error || sessionNotice}
              </div>
            )}

            <button type="submit" className="btn btn-primary btn-block" disabled={loading}>
              {loading && <RentmateSpinner size="xs" />}
              {loading
                ? 'Please wait...'
                : mode === 'register'
                ? hasUsers
                  ? 'Send Admin Access Request'
                  : 'Create Owner Account'
                : 'Sign In to Dashboard'}
            </button>
          </form>
        </section>
      </div>
    </main>
  );
}
