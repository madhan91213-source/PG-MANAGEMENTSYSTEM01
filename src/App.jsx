import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BedDouble,
  Bell,
  LayoutDashboard,
  LogOut,
  RefreshCw,
  Settings,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { apiRequest, getToken, setToken } from './api.js';
import AuthView from './components/AuthView.jsx';
import DashboardTab from './components/DashboardTab.jsx';
import RoomsTab from './components/RoomsTab.jsx';
import TenantsTab from './components/TenantsTab.jsx';
import AccessRequestsTab from './components/AccessRequestsTab.jsx';
import SettingsTab from './components/SettingsTab.jsx';
import TenantFormModal from './components/TenantFormModal.jsx';
import PaymentModal from './components/PaymentModal.jsx';
import PgGroupModal from './components/PgGroupModal.jsx';
import ModalDialog from './components/ModalDialog.jsx';
import { RentmateSpinner } from './components/RentmateEmblem.jsx';

const WORKSPACE_CACHE_KEY = 'rentmate_workspace_cache';

function readWorkspaceCache() {
  try {
    const raw = localStorage.getItem(WORKSPACE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && parsed.user?.status === 'approved' ? parsed : null;
  } catch {
    return null;
  }
}

function writeWorkspaceCache(payload) {
  try {
    if (!payload) localStorage.removeItem(WORKSPACE_CACHE_KEY);
    else localStorage.setItem(WORKSPACE_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
}

export default function App() {
  const initialToken = getToken();
  const initialCache = initialToken ? readWorkspaceCache() : null;

  const [bootLoading, setBootLoading] = useState(() => !initialCache);
  const [hasUsers, setHasUsers] = useState(() => Boolean(initialCache));
  const [pgName, setPgName] = useState(() => initialCache?.pgName || 'RENTMATE');
  const [user, setUser] = useState(() => initialCache?.user || null);
  const [settings, setSettings] = useState(() => initialCache?.settings || null);

  const [tab, setTab] = useState('dashboard'); // 'dashboard' | 'rooms' | 'tenants' | 'access' | 'settings'
  const [dashboard, setDashboard] = useState(() => initialCache?.dashboard || null);
  const [rooms, setRooms] = useState(() => initialCache?.rooms || []);
  const [tenants, setTenants] = useState(() => initialCache?.tenants || []);
  const [adminUsers, setAdminUsers] = useState(() => initialCache?.adminUsers || []);
  const [refreshing, setRefreshing] = useState(false);

  // Modals
  const [tenantModalOpen, setTenantModalOpen] = useState(false);
  const [editingTenant, setEditingTenant] = useState(null);
  const [preselectedRoomId, setPreselectedRoomId] = useState(null);
  const [paymentTenant, setPaymentTenant] = useState(null);
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [dismissedNotifKeys, setDismissedNotifKeys] = useState([]);
  const [revokedNotice, setRevokedNotice] = useState('');
  const [serverError, setServerError] = useState('');
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [refreshSuccess, setRefreshSuccess] = useState(false);

  // Browser notification state
  const [browserNotifState, setBrowserNotifState] = useState(() =>
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission
  );
  const notifiedKeyRef = useRef('');
  const lastFetchRef = useRef(0);

  const applyWorkspace = useCallback((ws) => {
    if (!ws) return;
    lastFetchRef.current = Date.now();
    setServerError('');
    setHasUsers(true);
    if (ws.user) setUser(ws.user);
    if (ws.pgName) setPgName(ws.pgName);
    if (ws.settings) setSettings(ws.settings);
    if (ws.dashboard) setDashboard(ws.dashboard);
    if (ws.rooms) setRooms(ws.rooms);
    if (ws.tenants) setTenants(ws.tenants);
    if (ws.adminUsers) setAdminUsers(ws.adminUsers);
    writeWorkspaceCache(ws);

    if (ws.dashboard && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      const dueCount = ws.dashboard.dueAlerts?.length || 0;
      const reqCount = ws.dashboard.pendingRequests?.length || 0;
      const key = `${dueCount}-${reqCount}`;
      if ((dueCount > 0 || reqCount > 0) && notifiedKeyRef.current !== key) {
        notifiedKeyRef.current = key;
        const parts = [];
        if (dueCount > 0) parts.push(`${dueCount} resident(s) have rent due within 7 days`);
        if (reqCount > 0) parts.push(`${reqCount} pending admin login request(s)`);
        new Notification(ws.pgName || 'RENTMATE', { body: parts.join(' • ') });
      }
    }
  }, []);

  const loadHealthAndAuth = useCallback(async () => {
    try {
      if (getToken()) {
        try {
          const ws = await apiRequest('/api/workspace');
          applyWorkspace(ws);
          return { ok: true, user: ws.user };
        } catch (err) {
          if (err.status === 403 && err.data?.accountStatus) {
            const [health, me] = await Promise.all([apiRequest('/api/health'), apiRequest('/api/auth/me')]);
            setServerError('');
            setHasUsers(Boolean(health.hasUsers));
            setPgName(health.pgName || 'RENTMATE');
            setUser(me.user);
            writeWorkspaceCache(null);
            return { ok: true, user: me.user };
          }
          if (err.status === 401) {
            setToken('');
            writeWorkspaceCache(null);
            setUser(null);
            const health = await apiRequest('/api/health');
            setServerError('');
            setHasUsers(Boolean(health.hasUsers));
            setPgName(health.pgName || 'RENTMATE');
            return { ok: false, user: null };
          }
          throw err;
        }
      }

      const health = await apiRequest('/api/health');
      setServerError('');
      setHasUsers(Boolean(health.hasUsers));
      setPgName(health.pgName || 'RENTMATE');
      return { ok: true, user: null };
    } catch (err) {
      const msg = err.message || 'Unable to reach server';
      setServerError(msg);
      return { ok: false, error: msg };
    } finally {
      setBootLoading(false);
    }
  }, [applyWorkspace]);

  const isAdmin = user?.role === 'super_admin' || user?.role === 'admin';

  const loadWorkspaceData = useCallback(
    async (showSpinner = false) => {
      if (!getToken()) return;
      if (showSpinner) setRefreshing(true);
      try {
        const ws = await apiRequest('/api/workspace');
        applyWorkspace(ws);
      } catch (err) {
        if (err.status === 401 || err.status === 403) {
          loadHealthAndAuth();
        }
      } finally {
        setRefreshing(false);
      }
    },
    [applyWorkspace, loadHealthAndAuth]
  );

  useEffect(() => {
    loadHealthAndAuth();
  }, [loadHealthAndAuth]);

  useEffect(() => {
    if (!user?.id) {
      setDismissedNotifKeys([]);
      return;
    }
    try {
      const saved = JSON.parse(localStorage.getItem(`rentmate_dismissed_notifs_${user.id}`) || '[]');
      setDismissedNotifKeys(Array.isArray(saved) ? saved : []);
    } catch {
      setDismissedNotifKeys([]);
    }
  }, [user?.id]);

  const anyModalOpen = tenantModalOpen || Boolean(paymentTenant) || groupModalOpen || logoutConfirmOpen;
  const anyModalOpenRef = useRef(anyModalOpen);
  anyModalOpenRef.current = anyModalOpen;

  const handleLogout = useCallback(
    (notice = '') => {
      setTenantModalOpen(false);
      setPaymentTenant(null);
      setGroupModalOpen(false);
      setLogoutConfirmOpen(false);
      setNotifOpen(false);
      setToken('');
      writeWorkspaceCache(null);
      setUser(null);
      setDashboard(null);
      setRooms([]);
      setTenants([]);
      setAdminUsers([]);
      setRevokedNotice(typeof notice === 'string' ? notice : '');
      loadHealthAndAuth();
    },
    [loadHealthAndAuth]
  );

  useEffect(() => {
    const onSessionRevoked = (ev) => {
      handleLogout(ev?.detail?.message || 'Your access was revoked by the Admin.');
    };
    window.addEventListener('rentmate:session-revoked', onSessionRevoked);
    return () => window.removeEventListener('rentmate:session-revoked', onSessionRevoked);
  }, [handleLogout]);

  useEffect(() => {
    if (user?.status === 'approved') {
      if (Date.now() - lastFetchRef.current > 5000) {
        loadWorkspaceData(false);
      }

      let es = null;
      const token = getToken();
      if (token && typeof EventSource !== 'undefined') {
        es = new EventSource(`/api/auth/events?token=${encodeURIComponent(token)}`);
        es.addEventListener('revoked', (ev) => {
          let reason = 'Your access was revoked by the Admin.';
          try {
            const parsed = JSON.parse(ev.data || '{}');
            if (parsed.reason) reason = parsed.reason;
          } catch {
            // default message
          }
          es?.close();
          handleLogout(reason);
        });
      }

      const interval = setInterval(() => {
        if (!anyModalOpenRef.current) {
          loadWorkspaceData(false);
        } else {
          apiRequest('/api/auth/me').catch(() => {});
        }
      }, 20000);
      const onFocus = () => {
        if (Date.now() - lastFetchRef.current < 6000) return;
        if (!anyModalOpenRef.current) loadWorkspaceData(false);
        else apiRequest('/api/auth/me').catch(() => {});
      };
      window.addEventListener('focus', onFocus);
      return () => {
        es?.close();
        clearInterval(interval);
        window.removeEventListener('focus', onFocus);
      };
    }
  }, [user?.status, loadWorkspaceData, handleLogout]);

  async function handleManualRefresh() {
    if (refreshing) return;
    await loadWorkspaceData(true);
    setRefreshSuccess(true);
    setTimeout(() => setRefreshSuccess(false), 1800);
  }

  async function handleEnableBrowserNotif() {
    if (typeof Notification === 'undefined') return;
    const perm = await Notification.requestPermission();
    setBrowserNotifState(perm);
    if (perm === 'granted' && dashboard) {
      const dueCount = dashboard.dueAlerts?.length || 0;
      new Notification(pgName, {
        body:
          dueCount > 0
            ? `Alerts enabled! ${dueCount} resident(s) due within ${dashboard.alertDays} days.`
            : 'Alerts enabled! You will be notified 1 week before rent due dates.',
      });
    }
  }

  if (bootLoading) {
    return (
      <div className="boot-screen">
        <RentmateSpinner size="lg" />
      </div>
    );
  }

  if (!user || user.status !== 'approved') {
    return (
      <AuthView
        hasUsers={hasUsers}
        pgName={pgName}
        pendingUser={user}
        sessionNotice={revokedNotice || serverError}
        onAuthenticated={(res) => {
          setRevokedNotice('');
          setServerError('');
          setUser(res.user);
          if (res.settings) setSettings(res.settings);
          setHasUsers(true);
        }}
        onRefreshStatus={loadHealthAndAuth}
        onLogout={() => handleLogout('')}
      />
    );
  }

  const pendingRequestsList = isAdmin
    ? dashboard?.pendingRequests || adminUsers.filter((u) => u.status === 'pending')
    : [];
  const pendingReqCount = pendingRequestsList.length;

  const getReqNotifKey = (r) => `req-${r.id}-${r.created_at || ''}`;
  const getDueNotifKey = (t) => `due-${t.id}-${t.cycle_end_date}-${t.due_urgency}`;

  const dismissedSet = new Set(dismissedNotifKeys);
  const visiblePendingRequests = pendingRequestsList.filter((r) => !dismissedSet.has(getReqNotifKey(r)));
  const visibleDueAlerts = (dashboard?.dueAlerts || []).filter((t) => !dismissedSet.has(getDueNotifKey(t)));
  const totalNotifs = visiblePendingRequests.length + visibleDueAlerts.length;

  function handleClearNotifications() {
    const nextKeys = Array.from(
      new Set([
        ...dismissedNotifKeys,
        ...visiblePendingRequests.map(getReqNotifKey),
        ...visibleDueAlerts.map(getDueNotifKey),
      ])
    );
    setDismissedNotifKeys(nextKeys);
    if (user?.id) {
      try {
        localStorage.setItem(`rentmate_dismissed_notifs_${user.id}`, JSON.stringify(nextKeys));
      } catch {
        // ignore storage quota errors
      }
    }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-left">
          <button
            type="button"
            className="brand-logo-btn"
            onClick={() => setTab('dashboard')}
            aria-label="RENTMATE Dashboard"
          >
            <img src="/rentmate-logo.jpg" alt="RENTMATE" className="topbar-logo" />
          </button>
          <span className="signed-in-pill">
            Signed in as <strong>{user.name}</strong>
          </span>
          {!isAdmin && <span className="badge badge--you">View Only</span>}
        </div>

        <nav className="desktop-nav" aria-label="Main navigation">
          <button
            type="button"
            className={`nav-pill ${tab === 'dashboard' ? 'is-active' : ''}`}
            onClick={() => setTab('dashboard')}
          >
            <LayoutDashboard size={17} /> Dashboard
          </button>
          <button
            type="button"
            className={`nav-pill ${tab === 'rooms' ? 'is-active' : ''}`}
            onClick={() => setTab('rooms')}
          >
            <BedDouble size={17} /> Rooms
          </button>
          <button
            type="button"
            className={`nav-pill ${tab === 'tenants' ? 'is-active' : ''}`}
            onClick={() => setTab('tenants')}
          >
            <Users size={17} /> Residents
          </button>
          <button
            type="button"
            className={`nav-pill ${tab === 'access' ? 'is-active' : ''}`}
            onClick={() => setTab('access')}
          >
            <ShieldCheck size={17} /> {isAdmin ? 'Access Requests' : 'Account'}
            {isAdmin && pendingReqCount > 0 && <span className="nav-badge">{pendingReqCount}</span>}
          </button>
        </nav>

        <div className="topbar-actions">
          {isAdmin && (
            <button
              type="button"
              className={`icon-btn ${tab === 'settings' ? 'icon-btn--active' : ''}`}
              aria-label="PG Settings"
              title="PG & WhatsApp Settings"
              onClick={() => setTab('settings')}
            >
              <Settings size={18} />
            </button>
          )}

          <button
            type="button"
            className="icon-btn"
            aria-label="Refresh data"
            disabled={refreshing}
            onClick={handleManualRefresh}
            title="Refresh"
          >
            {refreshing ? <RentmateSpinner size="xs" /> : <RefreshCw size={18} />}
          </button>
          {refreshSuccess && (
            <span className="refresh-toast" role="status">
              Refreshed
            </span>
          )}

          <div className="notif-wrap">
            <button
              type="button"
              className="icon-btn notif-btn"
              aria-label={`Notifications (${totalNotifs})`}
              aria-expanded={notifOpen}
              onClick={() => {
                const next = !notifOpen;
                setNotifOpen(next);
                if (next) loadWorkspaceData(false);
              }}
            >
              <Bell size={18} />
              {totalNotifs > 0 && <span className="notif-dot">{totalNotifs}</span>}
            </button>

            {notifOpen && (
              <div className="notif-popover" role="region" aria-label="Notifications">
                <div className="notif-head">
                  <strong>Notifications ({totalNotifs})</strong>
                  <div className="notif-head-actions">
                    {totalNotifs > 0 && (
                      <button
                        type="button"
                        className="link-btn small link-btn--danger"
                        onClick={handleClearNotifications}
                      >
                        Clear
                      </button>
                    )}
                    <button type="button" className="link-btn small" onClick={() => setNotifOpen(false)}>
                      Close
                    </button>
                  </div>
                </div>
                {totalNotifs === 0 ? (
                  <p className="muted small">No due alerts or pending requests right now.</p>
                ) : (
                  <div className="notif-items">
                    {visiblePendingRequests.map((r) => (
                      <button
                        key={getReqNotifKey(r)}
                        type="button"
                        className="notif-item notif-item--admin"
                        onClick={() => {
                          setTab('access');
                          setNotifOpen(false);
                        }}
                      >
                        <strong>Access Request: {r.name}</strong>
                        <span>Phone {r.phone} requested access • Tap to review</span>
                      </button>
                    ))}
                    {visibleDueAlerts.map((t) => (
                      <button
                        key={getDueNotifKey(t)}
                        type="button"
                        className="notif-item"
                        onClick={() => {
                          if (isAdmin) {
                            setPaymentTenant(t);
                          } else {
                            setTab('tenants');
                          }
                          setNotifOpen(false);
                        }}
                      >
                        <strong>
                          {t.name} (Room {t.room_number})
                        </strong>
                        <span>
                          {t.balance_amount > 0 ? `₹${t.balance_amount} due` : `Cycle renewal (₹${t.rent_amount})`} •{' '}
                          {t.days_left < 0
                            ? `Overdue by ${Math.abs(t.days_left)}d`
                            : t.days_left === 0
                            ? 'Ends today'
                            : `${t.days_left}d left`}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            className="icon-btn"
            aria-label="Sign out"
            title="Sign out"
            onClick={() => setLogoutConfirmOpen(true)}
          >
            <LogOut size={18} />
          </button>
        </div>
      </header>

      <main className="main-content">
        {tab !== 'dashboard' && (
          <div className="subpage-back-bar">
            <button
              type="button"
              className="btn btn-sm btn-outline subpage-back-btn"
              onClick={() => {
                setTab('dashboard');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            >
              <ArrowLeft size={16} /> Back to Dashboard
            </button>
          </div>
        )}

        {tab === 'dashboard' && (
          <DashboardTab
            dashboard={dashboard}
            rooms={rooms}
            tenants={tenants}
            isAdmin={isAdmin}
            whatsappTemplate={settings?.whatsapp_template}
            whatsappMode={settings?.whatsapp_mode}
            onOpenPayment={(t) => {
              if (isAdmin) setPaymentTenant(t);
            }}
            onAddPersonToRoom={(rId) => {
              if (!isAdmin) return;
              setEditingTenant(null);
              setPreselectedRoomId(rId);
              setTenantModalOpen(true);
            }}
            onRefresh={() => loadWorkspaceData(false)}
            onGoToTab={setTab}
            onOpenGroupModal={() => setGroupModalOpen(true)}
            browserNotifState={browserNotifState}
            onEnableBrowserNotif={handleEnableBrowserNotif}
          />
        )}

        {tab === 'rooms' && (
          <RoomsTab
            rooms={rooms}
            isAdmin={isAdmin}
            whatsappTemplate={settings?.whatsapp_template}
            whatsappMode={settings?.whatsapp_mode}
            onRefresh={() => loadWorkspaceData(false)}
            onAddPersonToRoom={(rId) => {
              if (!isAdmin) return;
              setEditingTenant(null);
              setPreselectedRoomId(rId);
              setTenantModalOpen(true);
            }}
            onOpenPayment={(t) => {
              if (isAdmin) setPaymentTenant(t);
            }}
            onEditPerson={(t) => {
              if (!isAdmin) return;
              setEditingTenant(t);
              setPreselectedRoomId(null);
              setTenantModalOpen(true);
            }}
          />
        )}

        {tab === 'tenants' && (
          <TenantsTab
            tenants={tenants}
            rooms={rooms}
            isAdmin={isAdmin}
            whatsappTemplate={settings?.whatsapp_template}
            whatsappMode={settings?.whatsapp_mode}
            onEditPerson={(t) => {
              if (!isAdmin) return;
              setEditingTenant(t);
              setPreselectedRoomId(null);
              setTenantModalOpen(true);
            }}
            onOpenPayment={(t) => {
              if (isAdmin) setPaymentTenant(t);
            }}
            onOpenGroupModal={() => setGroupModalOpen(true)}
            onRefresh={() => loadWorkspaceData(false)}
          />
        )}

        {tab === 'access' && (
          <AccessRequestsTab users={adminUsers} currentUser={user} onRefresh={() => loadWorkspaceData(false)} />
        )}

        {tab === 'settings' && isAdmin && <SettingsTab settings={settings} onRefresh={() => loadWorkspaceData(false)} />}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="mobile-nav" aria-label="Mobile navigation">
        <button
          type="button"
          className={`mobile-nav-btn ${tab === 'dashboard' ? 'is-active' : ''}`}
          onClick={() => setTab('dashboard')}
        >
          <LayoutDashboard size={20} />
          <span>Dashboard</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${tab === 'rooms' ? 'is-active' : ''}`}
          onClick={() => setTab('rooms')}
        >
          <BedDouble size={20} />
          <span>Rooms</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${tab === 'tenants' ? 'is-active' : ''}`}
          onClick={() => setTab('tenants')}
        >
          <Users size={20} />
          <span>Residents</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${tab === 'access' ? 'is-active' : ''}`}
          onClick={() => setTab('access')}
        >
          <span className="mobile-nav-icon-wrap">
            <ShieldCheck size={20} />
            {isAdmin && pendingReqCount > 0 && <span className="nav-badge nav-badge--float">{pendingReqCount}</span>}
          </span>
          <span>{isAdmin ? 'Requests' : 'Account'}</span>
        </button>
      </nav>

      <TenantFormModal
        open={tenantModalOpen}
        onClose={() => setTenantModalOpen(false)}
        rooms={rooms}
        editingTenant={editingTenant}
        preselectedRoomId={preselectedRoomId}
        onSaved={() => loadWorkspaceData(false)}
      />

      <PaymentModal
        tenant={paymentTenant}
        open={Boolean(paymentTenant)}
        onClose={() => setPaymentTenant(null)}
        onUpdated={() => loadWorkspaceData(false)}
        whatsappTemplate={settings?.whatsapp_template}
        whatsappMode={settings?.whatsapp_mode}
      />

      <PgGroupModal
        open={groupModalOpen}
        onClose={() => setGroupModalOpen(false)}
        groupLink={settings?.whatsapp_group_link || ''}
        activeTenants={tenants.filter((t) => t.status === 'active')}
        onSaved={() => loadWorkspaceData(false)}
      />

      <ModalDialog
        open={logoutConfirmOpen}
        onClose={() => setLogoutConfirmOpen(false)}
        title="Sign Out of RENTMATE?"
        titleId="logout-confirm-title"
      >
        <div className="stack-form">
          <p className="muted">
            Are you sure you want to sign out of <strong>{user.name}</strong>?
          </p>
          <div className="dialog-actions">
            <button
              type="button"
              className="btn btn-outline"
              autoFocus
              onClick={() => setLogoutConfirmOpen(false)}
            >
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={handleLogout}>
              <LogOut size={16} /> Sign Out
            </button>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}
