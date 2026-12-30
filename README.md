# PulseVault PHRMS

Patient Health Record Management System implementing all 7 core modules from **SDD-PHRMS-001** with a **MongoDB** backend, live role-based access control (**Admin: Harshith K N**), emergency break-glass access, non-skippable drug-allergy safety gate, AES-256-GCM encrypted lab vault, SHA-256 hash-chained audit trail, printable PDF summaries, and a streaming **Gemini AI clinical assistant**.

## Quickest Way to Run on Your Laptop (One Click)

No `.env` file or database setup is required — your admin account, patients, visits, and audit logs are automatically saved in a local `data/` folder so they survive closing the window or restarting your laptop.

1. Install **Node.js 20+ LTS** once from `https://nodejs.org`.
2. **Extract the ZIP** (`Right-click → Extract All...`) to Desktop or Documents.
3. **Windows:** Double-click **`start.bat`**.  
   *(Optional: double-click **`Enable-AutoStart-Windows.bat`** once to add a Desktop shortcut and auto-start PulseVault every time Windows restarts. Run **`Disable-AutoStart-Windows.bat`** anytime to turn that off.)*  
   **macOS / Linux:** Run **`./start.sh`** in Terminal.

It installs packages automatically on the first run, waits until the server is ready, and opens **`http://localhost:3000`** in your browser.

---

## Optional: Connect MongoDB & AI Chat

Create a `.env` file in the project root (copy `.env.example`) only when you want permanent MongoDB storage or live Gemini AI chat:

```env
MONGODB_URI=mongodb://127.0.0.1:27017/phrms
MONGODB_DB_NAME=phrms
GEMINI_API_KEY=your_gemini_api_key_here
ADMIN_INITIAL_PASSWORD=
PHRMS_MASTER_KEY=
PHRMS_SEARCH_PEPPER=
```

*(If MongoDB is running locally, PulseVault connects automatically and creates all indexes on startup. Otherwise, it runs smoothly in built-in preview mode.)*

## Admin & Test Roles

- **System Administrator**: **Harshith K N** (`harshithkn` / `harshithkn2005@gmail.com`)
- **Seeded Staff** (initialized during first-run setup or via Admin → Staff & Access):
  - `dr.meera` (Doctor — Internal Medicine)
  - `dr.arunkumar` (Doctor — Cardiology)
  - `lab.pasha` (Nurse / Lab Technologist)
  - `desk.rajesh` (Receptionist)
- **Patient Self-Service OTP Login**: Use `PHR-2026-000101` (Ananya Deshmukh) or any registered PHR ID / mobile number. A local sandbox preview code is displayed for testing.
