# RENTMATE — PG Hostel Room & Rent Management System

**RENTMATE** is a mobile-friendly, full-stack PG Hostel & Room Rent Management web application built with **React 19**, **Vite**, **Node.js / Express 5**, and **Supabase PostgreSQL** (with automatic local SQLite fallback). Designed for PG owners and caretakers to track bed occupancy, rent cycles, upcoming dues/overdues, WhatsApp reminders, resident history, and multi-phone role-based access from one dashboard.

---

## Key Features

### 1. Live Dashboard & Rent Due Tracking
- **Circular Visual Gauges:** Real-time **Bed Occupancy** (`Occupied / Total Beds`) and **Rent Collection** (`Collected vs Pending ₹`).
- **7-Day Due & Overdue Alerts:** Automatically flags active residents whose rent cycle is within the configurable alert window (default `7 days`, including paid cycles approaching renewal) or past the end date (`Overdue`).
- **One-Click Status Filters:** Switch between **Due in 7d / Overdue**, **Unpaid**, **Paid**, and **All Active** residents right from the dashboard.
- **Live Room Availability Strip:** Shows room-wise occupied/free bed counts with quick **+ Add** access for open beds.

### 2. Interactive Room & Bed Allotment
- **Capacity-Enforced Rooms:** Create/edit rooms with floor, bed capacity limits (`1–30`), and suggested monthly rent. Prevents over-booking when full and blocks reducing capacity below current active residents.
- **Visual Color-Coded Bed Grid:** Displays occupied vs vacant beds using interactive bed tiles. Clicking an occupied bed shows full resident details, roommates, stay duration, rent period, and payment status.
- **Flexible Rent Duration Plans:** Supports **Monthly (1 Month)**, **For 3 Months**, and **Custom Dates** when onboarding or renewing rent periods.
- **Move Room vs Vacate:** Move residents between rooms while keeping them `Active` and automatically updating `room_number` and `roommates` for both rooms in the database.

### 3. Residents, Payment Ledger & Past Residents History
- **Payments & Cycle Renewal:** Record rent payments (`UPI`, `Cash`, `Bank Transfer`), edit rent/paid amounts directly, or click **Start Next Month** to advance cycles while retaining complete payment logs.
- **Stay Duration Calculation:** Automatically calculates exact stay duration (`months` & `days`) from joining date to today (or vacate date).
- **Past Residents History:** Tracks vacated residents with **Name**, **Room No**, **Phone Number**, **Vacate Date**, total stay duration, and full payment history.
- **Re-Join & Clear All History:** Re-adding a previously vacated phone reactivates the resident cleanly; Admins can also permanently clear all vacated history records (and cascaded payments) from the database with in-app confirmation.

### 4. WhatsApp Reminders & PG Group Notices
- **Dynamic Countdown Messages:** Sends pre-filled rent/renewal reminders containing exact remaining or overdue days (e.g., `due in 4 days`, `due today`, `overdue by 2 days`) with customizable templates and placeholders (`{{name}}`, `{{room}}`, `{{start_date}}`, `{{end_date}}`, `{{rent}}`, `{{paid}}`, `{{balance}}`, `{{days_left}}`, `{{due_status}}`).
- **Direct App & Chrome WhatsApp Web Launch:** Configurable **Auto** (`Mobile: WhatsApp App` / `PC: Chrome WhatsApp Web`), **WhatsApp App Always**, or **WhatsApp Web Always** targets.
- **PG Residents WhatsApp Group Shortcut:** Save a single PG WhatsApp Group invite link, copy all active resident numbers in one click, and draft quick PG announcements before opening the group.

### 5. Multi-Phone Auth & Role-Based Security
- **Shared Admin-Controlled Password:** First registered account becomes **Primary Owner (`super_admin`)**. New users requesting access must enter the exact Admin-set password (incorrect passwords are rejected immediately before creating any request).
- **Owner Approval Workflow:** Admins can **Grant Access**, **Deny**, **Revoke Access**, and promote/demote Co-Admins (`Make Admin` / `Remove Admin`).
- **Strict Read-Only Protection:** Non-Admin (`member`) accounts can inspect rooms, occupancy, residents, and history, while all write/admin endpoints enforce HTTP `403`.
- **Single Shared Password Management:** Only Admins can update the shared password (`super_admin`, `admin`, and approved `member` accounts stay synced).
- **Instant Revoke Logout:** Server-Sent Events (`/api/auth/events`) + strict token checks immediately sign out any open browser/phone session the moment an Admin revokes its access.
- **In-App Notifications & Navigation:** Notification bell with persistent **Clear** support and **Back to Dashboard** navigation bar across all sub-views.

---

## Tech Stack

- **Frontend:** React 19, Vite 6, Lucide Icons, Custom Responsive CSS (White & Green Theme)
- **Backend:** Node.js, Express 5, HMAC-signed Bearer Token Auth + `scrypt` PIN Hashing, SSE Session Events
- **Database:** Supabase PostgreSQL (`pg` Pool with TLS + keep-alive & idle error handling) and local SQLite (`node:sqlite` fallback via `DB_PATH`)

---

## Project Structure

```text
├── index.html
├── package.json
├── vite.config.js
├── public/
│   └── rentmate-logo.jpg
├── server/
│   ├── index.js          # Express REST API, SSE revocation stream & static server
│   ├── db.js             # PostgreSQL / SQLite connection, schema & migrations
│   ├── auth.js           # Password hashing, JWT-style tokens & RBAC middleware
│   └── rentUtils.js      # Date math, stay duration & due/overdue status logic
└── src/
    ├── App.jsx
    ├── api.js
    ├── utils.js
    ├── styles.css
    └── components/
        ├── AuthView.jsx
        ├── DashboardTab.jsx
        ├── RoomsTab.jsx
        ├── TenantsTab.jsx
        ├── AccessRequestsTab.jsx
        ├── SettingsTab.jsx
        ├── TenantFormModal.jsx
        ├── PaymentModal.jsx
        ├── PgGroupModal.jsx
        ├── ModalDialog.jsx
        └── RentmateEmblem.jsx
```

---

## Getting Started

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment (`.env`)
Create a `.env` file in the project root:
```env
PORT=3000
DATABASE_URL=postgresql://<user>:<password>@<host>:5432/postgres
```
*(To run locally with SQLite instead of PostgreSQL, set `DB_PATH=./data/pg-manager.sqlite`.)*

### 3. Build & Start
```bash
npm run build
npm start
```
The app runs at `http://localhost:3000` (and prints the local LAN IP for mobile devices on the same Wi-Fi).

### Development Mode
Run backend and Vite dev server separately:
```bash
npm run dev:server
npm run dev:client
```

---

## Database Schema
- `settings` — PG name, due alert days (`due_alert_days`), WhatsApp template/mode/group link, auth secrets
- `users` — Registered phones, hashed passwords, roles (`super_admin`, `admin`, `member`), status (`pending`, `approved`, `rejected`, `revoked`)
- `rooms` — Room numbers, floor, bed capacity limits, default rent
- `tenants` — Resident profile, assigned `room_id`, synced `room_number` & `roommates`, cycle dates, rent/paid amounts, active/vacated status
- `payments` — Historical payment & adjustment ledger linked to residents
