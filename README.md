# Buildwise — Civil Engineering Toolkit

Responsive civil engineering toolkit with a plain HTML/CSS/JavaScript frontend, a FastAPI backend for Gemini-powered AI features, and Supabase Auth/Postgres for accounts, projects and server-enforced usage limits. The frontend can be hosted on GitHub Pages or Vercel; the API can be deployed on Render or Vercel.

> **Engineering notice:** Outputs are planning estimates, not structural design, code-compliance certification, surveyed measurements, supplier quotations or construction instructions. Check dimensions, assumptions, rates and applicable requirements with a qualified project professional.

## Included in this MVP

- Rebar takeoff/BBS with a per-entry Indian metric or US imperial standard choice, concrete quantity, brick count, plaster material, paint quantity, BOQ/cost estimate and local PDF drawing measurement.
- BOQ worksheet with editable work sections, wastage-adjusted quantities, separate material/labour rates, overhead and optional tax, live totals, browser-local save/reload and Excel/PDF export. Rates are blank until entered; no market prices are implied.
- Gemini-powered PDF Drawing Analyzer with a server-enforced daily allowance per signed-in account.
- Responsive dashboard with quick tools, workflow shortcuts, the latest session calculation, persistent light/dark mode, free/premium screens and accessible estimate assumptions.
- Signed-out visitors see only the account gate; the toolkit is shown after authentication.
- Rebar projects, CSV/JSON backups and print reports are stored locally in the browser, separately for each BBS standard. The takeoff controls are shared across both modes.
- Local PDF rendering with per-page calibration and line/polygon measurements. AI analysis uploads PDFs to the configured API and Gemini service.
- Supabase schema migrations with owner-based RLS, plans/entitlements, project and BBS data, and AI usage quotas.
- FastAPI authenticates Supabase sessions, validates requests, enforces AI quotas before provider calls, and keeps Gemini credentials server-side.
- Static build checks, calculator formula/boundary tests and API tests.

## Run Buildwise in your browser

With Node.js 18 or later, run `npm.cmd start` in Windows PowerShell (`npm start` in other shells) and open `http://localhost:5500`. The command serves the packaged frontend. Restart it after editing frontend files to refresh the package.

In Chrome or Edge, choose **Install Buildwise** from the address bar or browser menu when available. The installed app opens in its own window. Keep the local server running when using the local installation. Sign-in and CDN libraries use the internet, and the AI tools also need the configured API.

## Android and iPhone apps

The `mobile/` project bundles the Buildwise frontend with Capacitor under the app ID `com.buildwise.civil`. Both platforms use the same Supabase accounts as the browser. BOQ drafts and rebar backups are stored on the device. Use the app's export buttons to move files between devices.

Build the Android test APK on Windows with Node.js 22 or later, JDK 21, and the Android SDK for API 36. Set `JAVA_HOME` and `ANDROID_HOME` before running these commands from the project root.

```powershell
npm.cmd --prefix mobile ci
npm.cmd --prefix mobile run sync -- android
Set-Location mobile/android
.\gradlew.bat :app:assembleDebug
```

The APK is at `mobile/android/app/build/outputs/apk/debug/app-debug.apk`. Use `npm.cmd --prefix mobile run android` from the project root to open Android Studio. For iPhone, use `npm --prefix mobile ci` and `npm --prefix mobile run ios` on a Mac with Xcode 26 or later, then select your signing team in Xcode and run on a simulator or iPhone.

- Existing users sign in inside the app. For new accounts and password resets, users complete the email link in their browser and return to the app to sign in. Before syncing, set `BUILDWISE_MOBILE_AUTH_URL` if using a different hosted Buildwise URL. Allow that URL's `?flow=register` and `?flow=password-reset` redirects in Supabase.
- The deployed Supabase Edge Functions use the `ALLOWED_ORIGINS` secret. Include `https://localhost` for Android and `capacitor://localhost` for iOS alongside the existing website origins. Deploy `delete-account` for account deletion if that function is missing.
- To enable AI features, set `BUILDWISE_MOBILE_API_URL` to the deployed HTTPS API origin before syncing. Include the two mobile origins in the API's `FRONTEND_ORIGINS` alongside the existing website origins.

## Run the API and validate locally

Requires Node.js 18+ and Python 3.12+.

```powershell
npm test
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
npm run test:api
npm run build
Copy-Item .env.example .env
uvicorn api.main:app --reload --port 8000
```

Run `npm.cmd start` in a second PowerShell terminal to serve the frontend. The frontend's `config.js` defaults the API to `http://localhost:8000`.

## Supabase setup

1. Create a Supabase project, enable email confirmations, and allow redirect URLs for local development and the deployed frontend origin (for example `http://localhost:5500/**`). Registration uses Supabase's default email confirmation link, then asks users to set and confirm a password. Supabase's default SMTP is restricted to organization team addresses and has a low send limit; configure custom SMTP before sending to public users. The current password-reset flow uses SMS OTP, so configure an SMS provider if users need password recovery.
2. Install the Supabase CLI, authenticate, link the project and apply all migrations:

   ```text
   supabase login
   supabase link --project-ref YOUR_PROJECT_REF
   supabase db push --remote
   ```

3. Configure the **public** project URL and anon/publishable key in `config.js`. These values are visible in browser source; never add a service-role key there. The login page shows a setup notice and disables account controls until Supabase is configured.
4. Configure backend environment variables from `.env.example`:

   - `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`. The service-role key is backend-only and must never be added to `config.js`.
   - `GEMINI_API_KEY` from Google AI Studio. Keep it in the hosting provider's secret manager in deployed environments.
   - `GEMINI_MODEL` (defaults to `gemini-2.5-flash`), `AI_DAILY_FREE_LIMIT` (defaults to 5 drawing analyses per user per UTC day), and `FRONTEND_ORIGINS` (comma-separated exact frontend origins).
5. Set `apiBaseUrl` in `config.js` to the deployed API origin, and add that exact origin to `connect-src` in `index.html`'s Content Security Policy. Set the same frontend origin in `FRONTEND_ORIGINS`.
6. Deploy the FastAPI API using Render's included `render.yaml`, or configure Vercel with `api/index.py` as the Python ASGI entry point. Set secrets in the hosting provider rather than committing `.env`.
7. Leave Razorpay checkout disabled. The Free/Starter/Professional/Business pricing cards are informational; subscription order creation, entitlements and payment webhooks are deferred to Phase 5 and must be updated for the new plan keys and amounts before activation. If the legacy payment function was deployed earlier, redeploy `create-payment-order` so it returns a disabled response instead of creating orders with outdated prices.

8. For registration, users follow the email confirmation link and then set and confirm a password. Supabase creates a pending Auth row at signup; the admin user list hides it until registration is complete. Retrying an unfinished signup resends its confirmation link. The mobile number is saved for the admin view when registration is complete. Existing users with only a four-digit suffix can enter their full number under **Account → Update mobile number**. This number is self-reported. Password reset uses an email link followed by an SMS OTP for the Auth account. Enter Indian mobile numbers as `+91` plus the 10-digit number, or use another country code in E.164 format.
9. Create the intended admin account through the app and verify its email. Then, in the Supabase SQL editor, grant admin access to that account by its exact email:

   ```sql
   insert into public.admin_users (user_id)
   select id from auth.users where lower(email) = lower('admin@example.com')
   on conflict (user_id) do nothing;
   ```

   Replace the example email with the verified admin account email. Only a Supabase project administrator should run this query. From **Account**, open **Admin dashboard** and select **Login Credentials** to see completed registrations, full mobile numbers and the latest sign-in from Supabase Auth. The list uses the saved registration number first, then checks for a verified Auth phone consistent with the profile. If only the last four digits were saved, the list shows those digits until the user saves their full number. The **Admin dashboard** shows up to 200 recent activity events with action or screen names.

The configured Supabase and API domains must be allowed by the Content Security Policy in `index.html`; edit `connect-src` for the exact deployed API origin.

### GitHub Pages

The included `.github/workflows/pages.yml` tests and packages the static website before deployment on pushes to `main`. Enable **Settings → Pages → Build and deployment → GitHub Actions**. Set Supabase Auth redirect URLs, `FRONTEND_ORIGINS`, CSP, and `apiBaseUrl` for the final frontend/API origins before testing account and AI flows.

## Data, access and payment boundaries

- The Drawing Analyzer API verifies each Supabase access token against Supabase Auth and uses a service-role-only Postgres RPC to track daily usage per user. It fails closed if auth or quota configuration is unavailable.
- All released tools are available to signed-in accounts. Calculators run in the browser without a daily quota. Supabase RLS lets signed-in users access their own projects, saved calculations and BBS schedules. Entitlements and payment events are writable only by trusted service functions.
- Gemini keys and Supabase service-role credentials are server-only. Configure provider-side API quotas/budgets as a second cost-control boundary.
- The displayed new subscription prices are proposals only. Payment and premium-tier entitlements are not active in this release.
- The PDF viewer processes local files only. Optional cloud file storage is schema-only and is not wired into the UI.
- Account deletion is explicit and cascades user-owned database rows. If private storage is enabled later, implement object cleanup and retention review before deployment. Configure backups, privacy/terms disclosures, accessibility/domain review, quota abuse controls and production monitoring before a public launch.

## MVP limits to verify before real project use

- Formulas use transparent approximate assumptions. Brick estimates do not deduct openings. US rebar takeoff retains its existing imperial/ACI hook table; Indian mode uses nominal metric bar sizes and kg/m weights, with hook/bend lengths entered manually. Neither mode certifies shape-specific bend/lap rules or code compliance; confirm rules with the project engineer.
- Drawing calibration is per rendered page and session. Rasterization, scan distortion, plan rotation and click precision affect take-offs; confirm against the source drawing.
- Export libraries and PDF rendering use third-party CDNs. Production deployment should pin/review dependency versions and consider self-hosting assets under the chosen CSP.
- Gemini extraction can omit or misread drawing text. AI responses are not structural design, safety approval, or code-compliance advice; verify all outputs with a qualified engineer. Uploaded analyzer PDFs are sent to the configured API and Google's Gemini service, unlike local-only PDF measurement.
- The application has not been through an independent structural engineering, accessibility, privacy, payment, or security review. Configure provider budgets and obtain domain review before a public launch.
