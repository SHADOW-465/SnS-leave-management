# Changelog

## Unreleased

### Changed

- **Apply, requests, approvals, people, calendar and reports are easier to use, also on a phone.** Apply shows your balance and approver above the form, explains what is missing next to each field instead of greying out Send, says when a half day applies only to the first day, shows the working-day count on the button, and ends with a "Request sent" window saying what happens next. A window warns when you have no leave balance or no approver, with a link to fix it if you can. Approvals open with a "Needs your attention" window when requests are waiting on you, group them under "Waiting on you", show how long each has waited, sort oldest first, and confirm each approve, reject, withdraw and cancel with a short message. People shows a loading state, a "Sign-ins & access" link, clear-filter actions and named action buttons. Requests and People become cards on narrow screens. The holiday calendar marks today and explains why a button cannot be used. Reports has one month picker at the top for the page and its exports, and says what each export file contains. Dialogs are styled on every page (their styles had only been loaded with the Employees page).
- **Users & access lists everyone, with or without a sign-in.** One table shows each person's employee ID, username, roles, login status (No login / Active, must change password / Active / Disabled / Left) and last sign-in, with search, status and department filters. Edit opens a window for any person, including people without a login, and can create their login. Tick people (or "Select all without login") to create logins with one temporary password (default `Simonandsons123`, editable, must be changed at first sign-in), reset passwords, or export to Excel. After a create or reset, a window lists the temporary passwords once with an Export button. People without an employee ID are flagged with a link to assign the next IDs in sequence. The separate Logins page is gone; `/admin/logins` now opens Users & access.
- **"Needs your attention" window.** The dashboard and Users & access open with a short list of what needs doing (requests waiting, people without an ID or a login), each with a button that goes straight there. Shown once per browser session.
- **Hosted is production-only.** On Vercel, or whenever a Postgres URL is configured, Leave OS now runs as production: no demo accounts, no shared sample password, no first-run sample seed, whatever `LEAVEOS_ENV`, `LEAVEOS_DEMO_ACCOUNTS` or `LEAVEOS_SEED_DEMO` are set to. The sign-in page's "Demo accounts" panel moved to `DemoAccounts.tsx` and exists only in local development builds. The forced-password-change screen no longer mentions a demo password.

### Added

- **Schema upgrade and inspect scripts for the hosted database.** `03_schema_upgrade.sql` applies the migrations a Supabase database built by an older deploy lacks and records them in `schema_migration`; `99_inspect_live_schema.sql` is a read-only look at the schemas, tables and migrations. `00`, `01` and `02` now report or skip missing tables and columns instead of failing with `42P01`. `scripts/generate-production-sql.ts --from-existing` regenerates the set and keeps the administrator's one-time password. `migrate` now exports `MIGRATIONS` and `migrationSql`; the Vercel bundler's inline-SQL step fails the build if it cannot find the migration read.
- **Production data load scripts.** `scripts/generate-production-sql.ts` writes three Postgres scripts for the Supabase SQL editor (preview counts, delete sample data, load a roster by employee code) and a one-time administrator password file, all outside the repository. See `docs/PRODUCTION-DATA-LOAD.md`.
- **Hosted setup token.** On Vercel or Postgres, creating the first administrator requires `SETUP_TOKEN` (compared with a fixed-length hash). If the token is not set, setup answers `403 SETUP_TOKEN_NOT_CONFIGURED`. A wrong token answers `403 SETUP_TOKEN_REQUIRED`. The first-run page shows the token field only when setup status says it is required. Sample people cannot be loaded on a hosted installation. The office SQLite build is unchanged: first run stays on the host computer and does not ask for a token.
- **Roster import scripts.** `scripts/roster-to-import.mjs` turns `employee_id,name` into the import columns. `scripts/import-roster.mjs` upserts staff by employee code into a throwaway SQLite copy, forces a password change, and does not print passwords. See `docs/EMPLOYEE-IMPORT.md` for the columns the roster does not have.
- **Browser end-to-end tests.** `pnpm e2e` runs a Playwright suite against the built app and a real server on a throwaway data folder: sign-in, applying within and beyond the quota, approval and rejection, notifications, password reset, host-panel recovery, rate limits, session expiry, backups and number inputs. See `docs/TESTING.md` §6.
- **Sign-in rate limiting.** More than 20 failed sign-ins from one address, or 10 at one name (including a name that does not exist), in 15 minutes are refused with `429 LOGIN_RATE_LIMITED`, on top of the existing per-account lockout. Session expiry (2 hours idle, 8 hours absolute) is now covered by tests and set with `LEAVEOS_SESSION_IDLE_HOURS` and `LEAVEOS_SESSION_ABSOLUTE_HOURS`.
- **Loss of pay confirmation.** When a request includes loss of pay days, Apply shows a tick box ("I understand that N days of this request will be loss of pay") that must be ticked before Submit, and the server refuses the request with `LOP_CONFIRMATION_REQUIRED` unless `confirmLossOfPay` is true. Approvers already see the loss of pay days in the queue and on the request.
- **Administrator recovery on the host PC.** The host panel has an Administrator recovery section. It resets any administrator account to a new random temporary password, shown once on a no-store page, lifts the lockout, re-enables the account, signs it out everywhere, and records `host.admin.recovered`. It is reachable only from the host computer (the panel refuses any other address) and needs the panel token. There is deliberately no command-line script: only the server process opens the database.

### Changed

- **Password reset.** An administrator or HR reset now also lifts the account lockout, and only an administrator can reset an administrator.
- **Service recovery.** Setup now also sets the Windows service to start automatically and to restart after 5 s, 15 s and 60 s on failure (a non-zero exit counts), then reads both settings back with `sc qc` and `sc qfailure` and fails setup if either is missing. Not run on a real Windows install yet (DW-16).
- **Scheduled backups.** Retention is now a count (keep the newest N backup files, default 14) instead of days. The host panel shows the time of the last backup, the backup folder, and a form to set it (a USB drive or network share path), the on/off switch and the count. A scheduled backup that cannot write to the folder is recorded as failed and shown on the panel instead of disappearing. Restore from the configured folder is covered by a test that reopens the database.
- **One leave type.** Annual Leave (2 days a month, 24 a year, category rates as configured) is the only type. The Leave types page, its nav entry and the add, rename and archive API are removed. Migration `0014_single_leave_type` archives any other type on an upgraded database; their requests, balances and ledger rows are untouched, so reports still count them. The type picker on Apply and the filters that hid casual and sick types on Leave allowances are gone.

- **Loss of pay beyond the quota.** A request past the balance is never refused for insufficient balance: the days the balance covers are paid, the rest are loss of pay. One shared function, `splitLeaveDays` in `@sns/contracts`, does the split for both the server and the Apply page, so the numbers shown are the numbers stored. Apply shows remaining balance, paid days and loss-of-pay days before submit. Paid and LOP days also show on the dashboard request list, the approver queue and request detail, the leave transactions register, the monthly payroll, annual and executive reports, and the xlsx, pdf and csv exports. The "Shortfall is loss of pay" switch is gone; it is always on.

### Fixed

- **Demo passwords are not listed on a hosted installation.** `GET /api/v1/setup/demo-accounts` is empty unless the process is local development or test and the database is SQLite. Production, Vercel, and Postgres return no accounts and no password.
- **Role changes.** An administrator can set any role (employee, manager, HR, payroll, auditor, administrator, managing director) from Users & access. HR cannot grant administrator or managing director. The last active administrator cannot be demoted or deactivated. Each change writes `user.roles.changed`.
- **Firewall rules are for Private and Domain networks only.** The installer no longer opens the Leave OS ports on a Public network. If the office network is classed Public, set it to Private in Windows. Not run on a real install.
- **Approved leave can be cancelled from the screen.** The request detail has "Ask to cancel this leave" (employee) and "Cancel this leave" with a reason (HR and administrators). Paid days return to the balance; loss of pay days are not credited. HR is told in the app when a cancellation is asked for, and the employee when it is done. No email.
- **Permission hours need a working day.** A weekend, a public holiday, a day already on leave, or a date that is not on the calendar is refused.
- **A date that is not on the calendar** (for example 30 February) is a 400 with a message, not "Something went wrong".
- **First run is done on the host computer.** In an office installation the first administrator can be created only on the computer that runs Leave OS; another computer gets "Create the first administrator on the office computer that runs Leave OS." The host panel links to the first-run page while no administrator exists. The sample organisation is off by default and refused in an office installation, because its accounts share a published password.
- **Time zone at setup is checked.** A name the server cannot use (for example "India Standard Time") is refused at setup with "Use a time zone name such as Asia/Kolkata", instead of being saved and breaking every page.
- **A temporary password must be changed before anything else, on the server too.** Until it is changed, the API refuses every request except the account details, the password change and sign-out (`403 PASSWORD_CHANGE_REQUIRED`).
- **Lockout holds against parallel guesses.** Wrong passwords sent at the same moment each count towards the five-attempt lockout.
- **Employees cannot change their own HR details.** Team, department, dates, status, job and sign-in details are changed by HR or an administrator; an employee may change only their phone number.
- **HR cannot disable, sign out or rename an administrator.** Only an administrator can.
- **Nobody approves their own permission hours.** A lone administrator is the documented exception; HR cannot decide the Managing Director's permission.
- **Holidays and loss of pay.** Marking or removing a holiday inside approved leave that is partly loss of pay now changes only what it should: a new holiday reduces the unpaid days first without crediting the balance; a removed holiday is paid from any balance left, and only the rest is loss of pay.
- **A requested cancellation can be completed.** HR's cancel now completes a cancellation the employee asked for and returns the paid days.
- **Reversed dates.** An end date before the start date is reported on the end date instead of "Something went wrong".
- **Missed monthly accrual is caught up.** If the office computer was off for a whole month, or an older backup was restored, the next run credits the months missed since the last one recorded this leave year.
- **Restore checks the backup first.** A backup that fails the database integrity check is set aside as `.restore.rejected` and the live database is kept. Each restore keeps its own safety copy (`app.db.before-restore-<time>`) including the latest writes.
- **A damaged scheduled backup no longer removes a good one.** It is deleted and reported as failed, and retention pruning is skipped for that run.
- **Sign-in page no longer mentions email.** The side panel said email was a safety net; email was removed, so it now says notifications stay in the app.
- **An expired session goes back to sign-in.** When a session runs out (2 hours idle or 8 hours in all), the next page or action shows the sign-in screen instead of error messages inside the app, and the data cached for that session is dropped.
- **Loss of pay tick box follows the amount.** Changing the dates or duration after ticking "I understand that N days … will be loss of pay" clears the tick when N changes, so Submit needs a fresh confirmation for the new amount.
- **Too many requests is a clear 429, and never blocks the page.** The per-computer limit of 300 requests a minute now counts only the API, not the page, scripts, styles and fonts. When it is reached the answer is `429 RATE_LIMITED` ("Too many requests from this computer. Wait a minute and try again.") instead of a 500 "Something went wrong", and other client errors from the web server keep their 4xx status.
- **Back up now uses the backup folder.** The host panel's Back up now (and `POST /api/v1/ops/backup`) writes to the folder set on the panel, the same place as the daily copy, instead of always the data folder. If the folder cannot be written (a USB drive unplugged), the panel says so instead of showing an error page.
- **No shared temporary password.** New and reset sign-ins get their own cryptographically random password, shown once to the administrator in the existing dialog, and must change it at first sign-in. The administrator can no longer type a first password, and `OFFICE_DEMO_PASSWORD` is gone. Only the seeded sample people (demo data, `ChangeMe_demo_1`) keep a documented demo password.
- **Number inputs clear properly.** Typing 12 over a 0 gives 12, not 012, on every number field (for example Days a year on Leave configuration).
- **Setup page trust check.** The page tested the secure connection on whatever name the browser typed, so a computer name or changed address failed the certificate check on a computer that does trust Leave OS. It now tests the names the certificate covers and reports "not trusted" only when none connect.
- **Setup page QR code.** It encodes the office LAN address the host panel shows (`http://sns-leave`), not the request host such as localhost.

### Removed

- **Email notifications.** The mail settings and preview on Leave configuration, the sending job, the `nodemailer` dependency, the `LEAVEOS_PUBLIC_URL` setting (it only built mail links) and the office public-URL derivation are gone. In-app notifications are the only channel: a submitted request notifies the approver (the reporting manager, or the fallback approver), and an approval or rejection notifies the employee.

## 0.3.0 — 2026-10-16

### Added

- **Browser binding.** A signed httpOnly cookie identifies the browser. The first sign-in creates a pending device; an administrator approves, revokes, or rebinds it under Browsers. A different person on a bound browser, or a person who already has one, is blocked, audited, and reported to administrators. An optional LAN-address check, and the on/off switches, are in those settings. The `X-Workstation-Id` header is no longer consulted.
- **Windows installer.** `node scripts/build-installer.mjs` builds the web app, bundles the server with a portable Node runtime, and compiles `installer/leaveos.iss` into `dist\installer\LeaveOS-Setup.exe` when Inno Setup (`iscc`) is installed. The setup program asks nothing: Next, then Finish. It installs the bundled Node runtime and the app, registers and starts the Windows service, opens TCP 8443, writes the local certificate and trusts it on this computer, creates `%PROGRAMDATA%\SimonAndSons\LeaveOS\backups`, and sets plugged-in sleep and hibernate to never. Finish opens `https://127.0.0.1:8443/host`. Uninstall stops and removes the service, the firewall rule, and the shortcut, restores the power timeouts, and keeps the data and backups unless the person uninstalling chooses to delete them. The setup program is unsigned (DW-14). See `docs/INSTALLER.md`.
- **Host control panel.** `http://127.0.0.1:<port>/host` is served only to this computer. It shows status, the staff links with QR codes, start/stop/restart of the Windows service, backup now, restore on the next start, and browsers waiting for approval. A request from any other address is refused. On the installed host the shortcut uses HTTPS.
- **Office name.** The host answers mDNS for `sns-leave.local` and LLMNR for `sns-leave`, and publishes an HTTPS service record. Staff open `https://sns-leave:8443` or `https://sns-leave.local:8443`. The LAN IP address stays on the host panel as a fallback. The name is changed on the host panel or with `PUT /api/v1/settings/hostname`. The certificate includes `sns-leave`, `sns-leave.local`, the LAN address, and localhost. A NetBIOS alias is not set, because that needs a Server-service restart or a computer rename.
- **Office HTTPS.** A production host generates a local root and a site certificate on first start and serves HTTPS. The site certificate is signed by that root and is rewritten when the LAN addresses change. Trusting the root once covers later renewals. The root private key is not in git. Do not continue past a certificate warning. The app is HTTP only when `LEAVEOS_HTTP_FALLBACK=true`. The hosted preview stays on the platform certificate. DW-13 remains open.
- **One-click trust for staff computers.** The host also listens on port 80 (or 8080 if 80 is taken). `http://sns-leave` checks whether the computer already trusts Leave OS and, when it does, opens `https://sns-leave:8443`. Otherwise **Set up this computer** downloads a small `.cmd` that runs `certutil -user -addstore Root` for the current user and then opens the site. The host panel QR codes point at that setup page. The firewall rule `Leave OS HTTP` allows TCP 80 and 8080. See `docs/TLS-TRUST.md`.
- **Daily database copy.** A production office host copies the SQLite database once a day with `VACUUM INTO` into a second folder (14 days by default). An administrator changes the folder, the retention, and the on/off switch at `PUT /api/v1/settings/backup`. Copies older than the retention are removed. The preview database is skipped. Development stays off until the switch is turned on.
- **Host stays awake, and the panel shows health.** Setup sets plugged-in sleep and hibernate to never. It does not change the computer where the setup program is only built. The host panel shows database integrity, backup age, certificate expiry, and free disk. The same check is stored every few minutes. `/healthz` stays a plain liveness check.

### Changed

- **Hosted preview is frozen.** A Vercel deploy no longer loads or resets the Navalur demo. `pnpm db:reset:navalur` still does, when someone runs it.
- **Architecture.** `docs/ARCHITECTURE.md` describes the office install: a Windows service, staff browsers, HTTPS, browser binding, the host panel, the installer, and the daily database copy.

### Fixed

- **Windows service.** Setup registers Leave OS with WinSW (`LeaveOS-service.exe`) instead of `node.exe`. Windows no longer times out with error 1053, because the wrapper speaks to the Service Control Manager. The service id is `LeaveOS`, it starts automatically, restarts after a failure, and logs under `%PROGRAMDATA%\SimonAndSons\LeaveOS\logs`. Uninstall stops and removes it with the same wrapper.
- **Setup stops when a step fails.** Certificate preparation, `certutil`, and the other post-install steps are checked. A non-zero exit, or a missing `ca.pem`, names the step, points at `%PROGRAMDATA%\SimonAndSons\LeaveOS\logs\install.log`, and makes setup exit with code 1. Uninstall removes `power-previous.json` and the program folder. The database, backups, certificates, and logs under ProgramData stay unless the uninstall question is answered Yes.
- **Setup port.** If port 80 is already in use, the staff setup page listens on 8080 and logs that address. The host panel, its QR codes, the setup page, and `/api/v1/host/status` use it (`http://sns-leave:8080`, and the same port on the `.local` name and the LAN address). When port 80 opens, those links stay `http://sns-leave`. The desktop shortcut still opens `https://127.0.0.1:8443/host`.
- The two **0.2.1** sections are one section.
- The Navalur demo's Saravanan request is Annual Leave. The days his balance does not cover are loss of pay. There is no Loss of Pay leave type in that dataset.

## 0.2.4 — 2026-09-26

### Added

- **Simon & Sons Navalur Chennai Dataset & SQL Reset Script**: Complete dataset tailoring for Simon & Sons Navalur ITES and digital publishing operations with 5 departments (Digital Publishing & Composition, ITES & Data Operations, Quality Assurance & Editorial, Content Technology & Tools, Human Resources & Administration) and 5 teams (e-Publishing & Conversion, Data Processing & Annotation, Quality Control & Pre-Media, Workflow & Automation, HR Operations & Support), each having exactly 10 members (50 staff + 1 IT Administrator).
- **Executive & Key Roles**: Vijay Antony (IT Administrator), Anjusha R (HR Manager), Suresh Kumar (Publishing Operations Manager), and Rajesh Menon (Managing Director).
- **Real-Life Scenario & Edge Case Fixtures**: Script `scripts/reset-simon-and-sons-navalur.sql` generates 14 edge cases covering weekend skipping, Chennai/Tamil Nadu public holiday skipping (Gandhi Jayanti, Pongal, etc.), AM/PM half-days, rejection notes, HR to MD routing, manager to HR routing, post-approval cancellations with balance restoration, probationary employee constraints, and an Annual Leave request whose uncovered days are loss of pay. Loss of pay is not a leave type.
- **CLI Runner**: `node scripts/apply-navalur-seed.mjs` (and `pnpm db:reset:navalur`) allows executing the SQL script directly against any PostgreSQL/Supabase database.
- **Automated Verification**: `apps/server/src/navalur-dataset.test.ts` executes the complete migration and dataset reset in PGlite to verify constraints, roles, team membership counts, password verification, and edge case leaves.
- **Automatic Vercel One-Time Seeding**: `apps/server/src/navalur.ts` bundles the Navalur dataset SQL directly into the server runtime. When deployed to Vercel, the server automatically applies the reset and seeding once against Supabase and records `demo.navalur_seed = '1'` in `app_setting`, ensuring subsequent cold-starts and deployments never delete or re-run the seed.

## 0.2.3 — 2026-09-24

### Added

- Departments have **Add employees**, the same way teams do. Team lead is a separate control from adding people to the team.
- Attendance records **entry** as the first sign-in of the day and **logout** as the last sign-out of the day.
- The dashboard **Who is out** list tells higher-ups who is away, who approved it (reporting manager or team lead), and a tag for **earned leave** or **loss of pay**. They still decide requests in the queue.
- Users & access has **username**, **email** and **password** when adding a sign-in. New accounts start with the office demo password. People sign in with username, email or employee ID, and change their password from Profile. Password hashes are never listed; only the signed-in person can set their own password. Hosted Postgres enables RLS on password history.

### Fixed

- The reports employee table **Earned** column is Annual Leave credited this year. It no longer adds casual, sick, and other leftover types on top of the 2 days a month (which is why some people showed 60+ days).

## 0.2.2 — 2026-09-23

### Changed

- **Earned leave only.** Casual and sick leave are not part of the schedule. Confirmed staff earn 1.5 days a month until they complete 3 years, then 2 days a month. An experienced hire on probation earns 1 day a month; a fresher earns none. These rates are on Leave rules and can be changed there.
- **Loss of pay** is the part of a request that earned leave does not cover. It is shown on the apply summary, on the employee dashboard, in the month-by-month summary, and in the monthly payroll report. The employee is notified when they apply and again when it is approved. It is not deducted from the earned balance.
- **Permission** is 2 hours a month, taken as 1 hour or 2 hours, from the employee dashboard. The approver and the employee are notified. The monthly report includes the hours taken.
- The monthly payroll report column is **Leave taken**, with **Loss of pay** and **Permission hours** beside it.
- A pending request’s leave context shows earned leave taken, loss of pay, and earned leave left. Casual leave, sick leave, and a loss-of-pay balance are not listed there, and a request of those types does not push the earned balance below zero.
- Leave allowances stacks the yearly allowance and the days left, and shows Annual Leave only when that type exists.
- Clicking an employee on Employees or Leave allowances opens their leave overview: earned, taken, waiting, left, loss of pay, permission hours this month, the year month by month, and recent earned leave.
- **HR** can assign and clear reporting managers. Department heads, team leads, cover while away, and reassigning a stuck request stay with the administrator.

## 0.2.1 — 2026-09-22

### Added

- **Users & access** is for HR and administrators. Add account creates the employee and a sign-in together, with a role (Employee, Manager, HR, Payroll, Auditor; Administrator only if you are an administrator). Edit changes the name, work email, employee ID and roles. Remove marks them as left and turns the sign-in off; the leave history stays, and Restore brings them back. A temporary disable still exists for a sign-in that should stop without the person leaving.
- New **Managing Director** role (migration `0008`): approves HR's leave and sees leave across the company, without administration rights.

### Changed

- **Reporting managers** shows each person’s designation under their name in the manager dropdown and in the “Leave goes to today” column.
- **ADMIN / MD → HR → Manager → Team lead → Employee**, enforced. Leave always goes one level up: team members to their team lead, team leads to their manager (department head), managers to HR, and HR only to the Managing Director or an administrator. HR's leave is never routed to — or shown for approval to — a manager, and HR can no longer approve another HR person's or the MD's leave by override.
- A reporting manager can only be someone one level up; the Reporting managers page offers only those people and explains the hierarchy. An existing assignment that breaks it is ignored for routing and flagged.
- **Notifications**: only the person who has to decide is notified of a new request, and the employee of the decision. The extra notices to department heads, HR and administrators on every approval are gone; they see leave on their dashboards. The staff dashboard's "Needs your decision" now lists only what that person can decide.
- **Leave types**: Casual, Sick, Earned and Loss of Pay are removed, templates included. Only the framework's Annual Leave remains; a company can still add its own type. The demo database (hosted preview) switches to Annual Leave and archives the old types, keeping their history.

## 0.2.0 — 2026-09-22

Everything the Leave Tracker functional framework asks for, a realistic sample organisation,
and a round of fixes found by walking through every screen.

### Added

- **Leave types** screen (Administration → Leave types): add a type from a template (Annual, Casual, Sick, Earned, Loss of Pay) or from scratch, rename it, mark it paid or unpaid, archive and restore it. A new type opens everyone's balance at once; archiving is refused while requests of that type are waiting, and never removes history. Archived types disappear from applying, balances, allowances and accrual.
- **Defaults follow the framework**: a fresh install has one leave type, Annual Leave — 2 days credited monthly (24 a year), carry forward, weekends and holidays not counted, joining month pro-rated. Casual, sick, earned and unpaid leave are optional templates. Existing installations keep their types.
- **Reporting managers** (was "Approval routing"): the reporting manager assigned to each person is who approves their leave (§6, §9). Change one person or many at once, from a chosen date; every change is kept with its dates (`employment_history`) and shown under _History_. Old requests stay with the manager they were sent to (§18D). Without a manager — or while they are away — leave goes to the team lead, then the department head, then HR. The page explains that order in a simple diagram and only warns when someone is actually affected. Administrator overrides were folded into reporting managers (migration `0006`).
- **Leave configuration** (§10): monthly credit per leave type ("2 days a month = 24 a year"); a different monthly rate per staff category (e.g. Management 2.5) and during probation; what someone earns in the month they join — full, pro-rated or nothing (§18C); maximum balance; whether weekends and government holidays are counted (§5); the company working week, with upcoming leave recounted when it changes. Staff categories can be added from the same page.
- **Leave transactions** (§13, §14): every credit, approval, cancellation and adjustment with the balance after it, a summary (opening, earned, manual credit, manual deduction, used, closing, pending), and a manual credit/deduction form with a required reason. Employees see their own as _Leave history_.
- **Annual leave report** (§19): per person for a leave year and type — opening, earned, adjusted, days used in each month (leave across two months is split), pending, closing — with Excel and CSV export.
- **Payroll PDF**: the monthly payroll sheet is now in the PDF export too (§12).
- **Government holidays** (§11): a list for the selected year (Date / Day / Holiday) with add, rename and remove; import straight from Excel in the government notification's layout (`01-Jan-2026`, `26/01/2026`…); load the fixed-date national holidays.
- **Profile** page for every employee; **change password** from the app.
- **Sign-ins**: the administrator creates a sign-in for anyone without one and resets passwords; the temporary password is shown once and must be changed at first sign-in. Anyone can sign in with their employee ID as well as their email.
- **Notifications** use the framework's wording ("New leave request submitted by Ravi for 12–14 September", "…has been rejected. Reason: …") and employees are emailed the decision (§17).
- **Sample organisation**: Simon & Sons with 17 people across six departments, real designations, reporting managers, holidays and leave at every stage. The hosted preview's older placeholder people are renamed in place.

### Fixed

- Casual and sick leave were credited twice to everyone set up by the installer (once at setup, again by the leave-year job), which is why balances read 24 instead of 12. Setup now records that the year was opened and pro-rates mid-year joiners like the job does; migration `0007` reverses the duplicate with a correcting ledger entry on existing databases.
- The dashboard showed the manager field while leave actually went to the team lead; it now shows the reporting manager, and who the leave goes to when that differs.
- The first leave rules took effect on the install date, so leave earlier in the year could not be recorded; they now start with the leave year.
- The change-password screen was never shown, so temporary passwords were never replaced; accounts created by HR, bulk provisioning or an admin reset now must change it at first sign-in.
- Moving someone to another team moved their department but left them reporting to their old team lead; they now report to the new lead (with history), unless a manager had been chosen deliberately. The team dialog stays open to add several people, and says what changed.
- HR could open department-head, team-lead and reporting-manager fields they cannot save; those now show who decides them instead.
- "Deactivate" on departments and teams used an add-person icon; "1 days"; the leave year read "2026–2027" for a calendar year; a nested database transaction could fail on SQLite and deadlock on Postgres.

### Changed

- Rebuilt the local knowledge graph from current source: 1,223 nodes, 2,292 edges, 146 communities. Generated `public/` and `api/` bundles stay out via `.graphifyignore`. `graphify-out/` is not committed.

## 0.1.10 — 2026-09-21

### Added — Leave Tracker functional framework gaps

- **Employee overview**: identity (ID, department, reporting manager, leave year), yearly eligibility / earned / used / pending / available, month-by-month leave summary, upcoming approved leave, and upcoming holidays. Available balance does not drop until a request is approved; pending is shown separately. Team leads see pending requests on the same page.
- **Monthly payroll leave report** (`Reports → Monthly Payroll`): year and month selector with Employee ID, name, department, Opening, Earned, Used, Pending, Closing. Included on Excel and CSV export.
- **Holiday spreadsheet import**: HR can import `date,name,kind` CSV (Excel saved as CSV) from the holiday calendar, with a downloadable template.
- **Overlap block**: a second request that occupies the same dates as a pending or approved one is refused (`LEAVE_OVERLAP`). Morning and afternoon on the same day may both stand.
- **Earned leave default**: 2 days credited each month (24 days a year), configurable in Settings. New employees receive catch-up monthly accruals for elapsed months of the current leave year, recorded on `accrual_run` so the job cannot double-credit.
- **Mobile number** on add/edit employee.

### Fixed

- Hosted Vercel build: keep a committed `api/index.js` stub so Vercel CLI 59 can match `functions.api/index.js` before `vercel-bundle.mjs` overwrites it. Recent production deploys failed with “pattern doesn't match any Serverless Functions”.

## 0.1.9 — 2026-09-21

### Added — Administrator controls, leave allowances, bulk holiday calendar

- **Approval routing** (`/admin/routing`, administrator only): appoint team leads and department heads, assign a specific approver to any one person (overrides the ladder), arrange dated cover while an approver is away, and see exactly where each person's leave goes today, with plain-language warnings for gaps. Pending requests can be reassigned. HR can no longer change leads/heads (`approval.routing.manage`). Migration `0005_approval_controls.sql`.
- **Users & access** (`/admin/users`): change roles (with descriptions), disable/enable accounts, sign out everywhere, release a bound workstation. Guards stop an administrator locking themselves out or disabling the last administrator.
- **Leave allowances** (`/allowances`): set this year's allowance for one leave type across many people at once. Writes a ledger ADJUSTMENT for the difference; never drops below leave already taken or pending (those people are reported, the rest are updated). Administrators now hold `leave.balance.adjust`.
- **Holiday calendar**: select several days (toggle, Shift-click range, weekday headings), or quick-select patterns such as "2nd Saturday of every month in 2026", then mark them as holidays, optional holidays, working days, or back to normal in one step (`POST /api/v1/holidays/bulk`). Leave already booked over changed days is recounted; meaningless changes (a weekday "made working", clearing a normal day) are skipped and reported.
- **Approvals inbox** (`/approvals`): team leads, department heads and covers now see requests routed to them (previously only HR/admin saw the approval queue). Requesters see who their request is waiting on. Navigation is grouped by role with a pending-approvals badge.

### Changed

- Added `.graphifyignore` so the knowledge graph skips generated build output (`public/`, `api/`, `dist/`). Minified bundles had dominated the most-connected nodes; the graph is now 1,130 nodes / 1,799 edges of real source and docs.

### Fixed

- "My requests" ignored the status and search filters.
- Server test runs crashed with too many parallel database workers; capped at two.

## 0.1.8 — 2026-09-12

### Fixed — Hosted preview kept serving an older UI after `git push`

Vercel production (`sns-leave-os.vercel.app`) was last deployed from the CLI against an older commit. `.vercelignore` excluded the web source and told the hosted build to reuse a prebuilt `public/` folder, so Reports, custom selects, and the rest of the localhost UI never reached the preview. The hosted build now compiles `apps/web` with Vite and always replaces `public/` from that output.

### Added — Office Security Perimeter, Workstation 1:1 Binding, On-Behalf Leave & Hierarchy Notifications

- **Office Network Perimeter Enforcement**: Implemented `isOfficeNetwork(ip)` check covering local loopbacks, RFC 1918 private subnets (`10.0.0.0/8`, `192.168.0.0/16`, `172.16.0.0/12`), and office gateway IP. Blocks remote / offsite logins from registering attendance signals in `attendance_raw`, writing `auth.offsite_attendance_suppressed` to the immutable audit log.
- **Workstation-to-Employee 1:1 Device Binding**: Added database table `workstation_device` via migration `0004_workstation_device_binding.sql`. Clients generate and send an immutable device token (`X-Workstation-Id`). Each office workstation is strictly paired to a single employee on initial login; cross-account logins from paired office computers are aborted with `403 WORKSTATION_MISMATCH` and recorded as `auth.workstation_violation` in `audit_event`, eliminating "buddy punching".
- **Team Lead On-Behalf Sudden Leave**: Team leads, managers, HR officers, and administrators can now submit unplanned or sudden leave on behalf of absent team members directly from `Apply.tsx`. Includes an "Applying For" switcher (`Myself` vs `On Behalf of Team Member`) with employee dropdown, live balance lookup, and routing calculation. Submissions record both target employee and submitter, log `leave.request.submitted_on_behalf` audit events, and notify the absent employee.
- **Downstream Hierarchy Notification Flow**:
  - When approved by a Team Lead: the employee receives confirmation, while the Department Head and HR Officers receive `leave.approved.informational` notifications with employee and duration details.
  - When approved by a Department Head: HR Officers and Administrators receive informational notifications.
  - When approved by HR: Administrators receive informational notifications.
- **Development vs. Production Environment Guardrails**:
  - In development mode (`LEAVEOS_ENV=development`), workstation 1:1 binding restrictions are bypassed (`enforceWorkstationBinding: false`), allowing testers and developers to freely switch between and log into any account (Admin, Team Lead, Department Head, HR, Employee) on their single browser/machine without being blocked by `403 WORKSTATION_MISMATCH`.
  - In production mode (`LEAVEOS_ENV=production`), `showDemoAccounts` and `seedOnEmpty` are strictly enforced as `false` (no demo accounts panel, no testing mode badge, no synthetic account seeding), while `enforceWorkstationBinding` is strictly enforced (`true`) to prevent buddy punching and unauthorized cross-account logins on office workstations.
  - Updated `scripts/start-leaveos.mjs` and `apps/web/src/pages/Login.tsx` to ensure seamless demo accounts display and one-click role logins in development, while guaranteeing a clean, production-grade interface in production.

## 0.1.7 — 2026-09-12

### Added — Executive Reports & Analytics, Multi-Sheet Excel and PDF Export

- **Executive Reports & Analytics Dashboard (`apps/web/src/pages/Reports.tsx`)**: Replaced the basic 3-card view with an executive-grade reporting suite. Features a 5-card KPI ribbon (Total Leave Taken, Active Headcount, Average Days / Staff, Pending Approvals with alert state, and Audit & Compliance tracking DW-32 self-approvals).
- **Interactive Multi-Tab Breakdown**:
  - **Monthly Trends**: Proportional visual bar chart with hover tooltips and accessible tabular data showing days, request counts, and employee numbers.
  - **Department Breakdown**: Tracks department code, headcount, total days taken, average days per employee, request volume, and visual utilization share meters.
  - **Leave Type Distribution**: Color-tokened leave category pills, total days taken, request count, employee count, and percentage share progress bars.
  - **Employee Leave Balances**: Real-time search across name, code, department, or team, paired with custom `<Select>` dropdown filters for Department and Status. Displays employee code, department, team, `<StatusPill>`, entitlement days, taken days, bold color-coded remaining balance, and pending days badge.
- **Multi-Sheet Excel Export (`/api/v1/reports/export.xlsx`)**: Integrated SheetJS (`xlsx`) to produce a structured, multi-tab `.xlsx` workbook containing _Executive Summary_, _Departments_, _Leave Types_, _Monthly Trends_, and _Employee Balances_ with bold headers and auto-proportioned column widths.
- **Executive Vector PDF Export (`/api/v1/reports/export.pdf`)**: Server-side vector PDF generation using `pdf-lib` with Simon & Sons Leave OS header, reporting period metadata, KPI highlight cards, department summary table, leave type utilization table, and multi-page employee balance table with running footers and page counts.
- **Clean Print Layout (`@media print`)**: Comprehensive print stylesheet hiding sidebar, navigation, search filters, and action buttons for clean browser printing.
- **Local & Vercel Deployment Parity**: Both `xlsx` and `pdf-lib` are 100% pure JavaScript with zero native C++ binaries, bundled into `api/index.js` via esbuild for Vercel serverless while functioning 100% offline on the local office LAN.
- **RBAC & Audit Compliance**: Every export endpoint strictly enforces `report.export` authorization via `authorizeAction` and logs immutable `report.exported` events to `audit_event` per ADR 0006 and ADR 0004.

## 0.1.6 — 2026-09-12

### Changed — Comprehensive custom dropdown system and sidebar layout refinement

- **Universal Custom Select System (`@sns/ui`)**: Built and deployed an accessible, keyboard-friendly custom `Select` popover component across all pages and dialog modals (Leave Type on Apply page, filter bars and modals in People and Attendance, Accrual & Probation and Leave Year on Settings). Completely eliminates OS-native Windows dropdown menus, replaced with custom floating popover cards, subtle ambient elevation shadows, 180° chevron rotation, hover states, and checkmark indicators. Supports full-width form layouts and hidden input constraint validation.
- **Sidebar Dimensions & Separation**: Slimmed the primary navigation sidebar from 248px to 216px for balanced proportions. Replaced harsh 1px perpendicular black boxy borders with tonal surface separation (`#f8f8f6` sidebar vs `#ffffff` canvas) and an ambient diffused micro-shadow, paired with a backdrop-blurred topbar.
- **Localhost Developer Experience & Demo Accounts**: Updated `scripts/start-leaveos.mjs` to default `LEAVEOS_DEMO_ACCOUNTS=true` for local runs, making demo accounts immediately accessible on `localhost:3000`. Updated `package.json` `"start"` script to automatically run `pnpm build` prior to starting the server, ensuring local builds never serve stale bundles. Fixed static file route caching in Fastify (`apps/server/src/app.ts`).

## 0.1.5 — 2026-09-08

### Fixed — leave balances no longer reset to zero at the leave year boundary

Entitlement is scoped to a leave period. A new period appears on the first day of the new
leave year and **nothing granted anything into it**, so on that date every balance in the
company read zero and nobody could apply. There was no carry-forward job and no expiry job
either, despite both being designed and documented.

`openCurrentPeriod()` now opens the period for everyone: grants the new year's entitlement
(pro-rated for mid-year joiners), carries unused days forward up to the policy cap, and
records anything above the cap as an explicit `EXPIRY` entry against the closing period so
the old year still reconciles. It is idempotent via `period_rollover_run`, so repeated runs
— including several restarts on 1 January — cannot double-grant. It also runs once at
startup, so a host that was switched off over the new year catches up when it comes back.

### Fixed — monthly accrual ignored HR's settings and could credit twice

The job called `defaultRulesForCode()`, so any accrual method or entitlement HR published
in Settings was ignored. It now reads the published `leave_policy_version`. It also had no
idempotency guard while running on a twelve-hour timer, so on the first of the month it
fired twice and credited everyone twice; `accrual_run` now holds one row per employee,
leave type and month.

Carried-forward days now lapse on their expiry date, capped at what is actually unused so
expiry can never push a balance negative.

### Changed — leave follows the organisation chart

Supersedes ADR 0009. A team member's request is decided by their **team lead**, a team
lead's by their **department head**, a department head's by **HR**, and HR's by an
**administrator**. Routine leave no longer lands on HR at all.

- Position decides the rung, not the account role: a team lead is an ordinary employee
  account that happens to lead a team.
- A rung is skipped only for a real gap — nobody appointed, the approver is the person
  asking, their account is disabled, or they are on leave — and the reason is stored on the
  request so an escalation is explainable afterwards.
- **Authority comes from being the assigned approver**, not from a company-wide permission.
  A team lead can decide their own team's requests without being able to touch anyone
  else's. HR and administrators keep an override.
- Nobody decides their own request; a lone administrator remains the documented exception.
- If the whole chain is empty the request is refused with a 409 naming the missing rung.

### Added

- **`pnpm service install`** registers Leave OS as a Windows Service: starts at boot before
  anyone logs in, survives the host user logging out, restarts on failure, and cannot be
  closed by accident. `status`, `start`, `stop`, `restart`, `uninstall` included.
- The apply screen now names **who the request will go to** before you submit it — "Ravi
  Example (team lead)" — including the reason when it has escalated.
- The seeded sample organisation models a real structure: Engineering (head: Sofia)
  containing Platform (lead: Ravi, member: Amina) and Customer Support, so the hierarchy is
  visible immediately.
- 40 new tests: the routing ladder in isolation, the hierarchy end to end through the API,
  and period rollover, accrual idempotency and carry-forward expiry. 157 tests total.
- Hosted preview: an already-seeded Vercel/Supabase database now gains Sofia (department
  head) and the Engineering org on cold start. `seedOnEmpty` only runs once, so without
  this backfill the hierarchy sample people never appeared on the live preview.

## 0.1.4 — 2026-09-08

### Fixed — the hosted deployment could not submit or approve leave

Root cause: **Postgres folds unquoted identifiers to lower case; SQLite preserves them.**
Queries written as `SELECT quantity_half_days AS quantityHalfDays` returned a
`quantityhalfdays` key on Postgres, so every reader of `row.quantityHalfDays` got
`undefined`. `availableHalfDays()` then threw `quantityHalfDays must be an integer`,
which the error handler turned into a generic 500. Twelve aliases across four files were
affected:

- `usecases/leave.ts` balance read — broke **preview, apply, and approve** (every balance lookup)
- `usecases/leave.ts` approver resolution — `userId`/`employeeId` came back undefined, so
  approval steps were written without a resolvable approver
- `ctx.ts` reporting graph — `managerEmployeeId` undefined, so `collectReports()` built an
  empty tree and manager-scoped visibility silently returned nothing
- `usecases/people.ts` manager-cycle checks

Fixed in the translation layer (`toPostgresSql` now quotes camelCase aliases), so the whole
class is handled and cannot recur in new queries. Type names in casts are left alone.

Also fixed: `GET /api/v1/teams` returned 500 on Postgres. `WHERE (? IS NULL OR ...)` gives
Postgres no way to infer the parameter type and it rejects the query; the parameter is now
cast explicitly.

### Added

- **`pnpm start` / `Start Leave OS.cmd`** — one command starts the server bound to the LAN,
  prints the address colleagues should open, and opens it locally.
- **23 tests for the hosted Postgres path**, run against real Postgres via PGlite (WASM).
  This path previously had no tests at all, which is why it shipped unable to apply for
  leave. Covers submit, approve, reject, withdraw, ledger entries, approver resolution,
  identifier case folding, and every read surface.

### Changed

- Generated deployment bundles (`api/`, `public/`) are ignored by lint, format, and git.
  They were being linted as source and failing `pnpm check` with 1,756 errors.

## 0.1.10 — 2026-08-28

### Added — Temporary Vercel + Supabase hosted preview

- Fastify entry at the repository root so the same API can run as a Vercel Function for
  company click-through testing. Office go-live remains SQLite on one Windows machine.
- `DATABASE_URL` / `SUPABASE_DB_URL` already switched the API to Postgres; hosted preview
  now also turns on secure cookies, `trustProxy`, demo-account sign-in, and first-run seed
  when the database is empty.
- Daily cron tick (`GET /api/v1/internal/cron` with `CRON_SECRET`) replaces in-process
  `setInterval` jobs, which do not survive serverless freeze.
- File backup stays SQLite-only. Attachments on the preview host are ephemeral.

This is not a cloud product. Tear the preview down when verification is done (DW-41).

## 0.1.9 — 2026-08-27

### Added — Department Management, Team Management, Team Rosters & Full Employee Lifecycle

- **Department Management**:
  - **Create, List & Edit Departments**: HR Officers and Admins can create departments with unique uppercase codes (e.g., `ENG`, `HR`, `FIN`) and assign Department Heads.
  - **Department Deactivation / Archival Guard**: Safe archival with active employee protection (prevents deactivation if active staff are still assigned to the department).
  - **Department Cards**: Visual cards showing department code badge, assigned department head, active staff headcount, and active team counts.
- **Team Management & Membership Rosters**:
  - **Create, List & Edit Teams**: Create teams scoped to departments and assign Team Leads.
  - **Interactive Team Membership Management**: Interactive modal allowing HR/Admin to add employees to a team or remove members with single-click actions and instant reactive updates.
  - **Team Archival**: Safely deactivates teams and automatically unlinks existing members (`team_id = NULL`) while keeping them in their respective departments.
  - **Team Cards & Filtering**: Filter teams by department and keyword search; cards display department tags, assigned leads, and total member count.
- **Complete Employee Lifecycle & Management**:
  - **Add Employee**: Full employee creation form with dynamic team selection (filtered by selected department) and optional account provisioning.
  - **Edit Employee**: Full editing of personal details, department, team, job title, employment type, location, manager hierarchy, and employment status with optimistic locking.
  - **Deactivate Employee**: Secure exit recording with exit date and deactivation reason, disabling user account logins while immutably preserving historical records.
  - **Reactivate Exited Employee**: One-click reactivation restoring employee status to `active`, clearing exit dates, and re-enabling login account access.
  - **Temporary Password Reset**: Generate one-time temporary passwords for employees with click-to-copy modal.
- **Multi-Tab People View (`/people`)**:
  - Dedicated accessible tabs for `Employees`, `Departments`, and `Teams`.
  - Top KPI metrics: Total Staff, Active Staff, On Probation, Exited Staff.
  - Live search and multi-dimensional filters (Department, Team, Status).
- **Backend API & Contracts**:
  - Endpoints: `POST /api/v1/departments`, `PATCH /api/v1/departments/:id`, `POST /api/v1/departments/:id/archive`, `POST /api/v1/teams`, `PATCH /api/v1/teams/:id`, `POST /api/v1/teams/:id/archive`, `POST /api/v1/teams/:id/members`, `POST /api/v1/employees/:id/reactivate`.
  - Zod schemas in `@sns/contracts`: `createDepartmentBodySchema`, `updateDepartmentBodySchema`, `createTeamBodySchema`, `updateTeamBodySchema`, `teamMembersBodySchema`, `reactivateEmployeeBodySchema`.
  - All operations append strictly to `audit_event`.
- **Automated Integration Tests**:
  - Added test suites in `apps/server/src/people.test.ts` verifying department CRUD & duplicate code rejection, team CRUD & member rosters, and employee deactivation/reactivation lifecycle.
- **Seamless Demo Login & Testing Access**:
  - Removed forced password change gate (`PasswordPage`) from login and routing flows, allowing all demo accounts (`admin`, `amina`, `ravi`, `helen`, `paul`, `nora`) to log in immediately with their standard demo credentials without interruption.
  - Reset `must_change_password` flag to `0` across all seeded and provisioned demo accounts.
  - Added password reveal toggle and 1-Click Instant Login buttons on the sign-in screen.

## 0.1.8 — 2026-08-27

### Fixed & Enhanced — Directory Visibility Scoped to Admins/HR & Calendar Recalculation

- **Removed Directory Access for Standard Employees**:
  - Removed "Directory" link from employee navigation (`EMPLOYEE_NAV` in `Shell.tsx`).
  - Protected `/people` route in `App.tsx` to require `employee.read:company` or `employee.read:reports_recursive` permissions, automatically redirecting unauthorized employees to `/`.
  - Updated action button guards in `People.tsx` to require explicit company-level scopes (`employee.create:company`, `employee.update:company`, `employee.archive:company`).
  - Added frontend permission unit tests in `apps/web/src/App.test.ts`.

- **Robust Calendar Recalculation Across Locations & Employees**:
  - `recalculateLeaveRequestsForDate` and `holidaysForEmployee` now reliably match all employees and active leave requests (pending, approved, draft) spanning a modified calendar date, including employees with unassigned or fallback locations.
  - Recalculates both `leave_request.total_half_days` and granular `leave_request_day` records (`is_counted`, `skip_reason`).
  - Automatically updates `balance_ledger` holds (`HOLD_RELEASE` + `PENDING_HOLD` for pending requests, `ADJUSTMENT` for approved requests).
- **Instant Employee Overview & Balance Synchronization**:
  - Employee Overview (`/`), My Requests (`/requests`), and Request Details (`/requests/:id`) immediately reflect the recalculated leave day counts and updated remaining balances (`left`, `taken`, `total`).
  - Added comprehensive query invalidations across `home`, `reqs`, `req`, `dash`, and `availability` upon calendar edits.
- **Automated Verification**:
  - Enhanced integration tests in `apps/server/src/calendar.test.ts` to verify that converting a holiday to a declared working day or deleting a holiday instantly recalculates existing leave requests and updates the employee's overview balance and requests list.

### Added — Notification Click Redirection & Interactive Popover Overhaul

- **Interactive Notification Click Redirection**:
  - Clicking any notification in the topbar dropdown automatically marks that notification as read, closes the popover, and instantly navigates to the relevant entity / page:
    - **Leave Requests / Decisions**: Navigates directly to the curved floating detail window for that request (`/requests/:id`) or the approvals queue (`/requests`).
    - **Attendance & Presence Signals**: Navigates to `/attendance`.
    - **Holiday Calendar**: Navigates to `/calendar`.
    - **People & Directory**: Navigates to `/people`.
- **Interactive Notification Popover Redesign**:
  - Distinct color-coded icons and badge borders for each notification type (e.g., green for approved, red for rejected, blue for pending requests, indigo for attendance, purple for calendar).
  - High-contrast typography with bold unread indicators, relative timestamps (e.g., `Just now`, `5m ago`, `2h ago`), hover animations, and subtle chevron indicators.
  - One-click **Mark all read** action with instant cache invalidation.
  - Full keyboard accessibility and auto-dismiss on outside click or Escape key.
- **Backend API & Tests**:
  - Enhanced `POST /api/v1/notifications/read` and `markNotificationsRead` to support marking individual notifications as read by ID or marking all as read.
  - Added automated test in `apps/server/src/leave.test.ts` verifying notification creation upon submission, payload metadata (`entity_type: 'leave_request'`, `entity_id`), and individual read status updates.

## 0.1.6 — 2026-08-27

### Added — Attendance & Presence Signals Page Redesign, Manual Corrections & Batch CSV Import

- **Modernized Attendance & Presence Signals (`/attendance`)**:
  - **4 Top KPI Cards**: Live telemetry cards showing Total Signals (with week-over-week trends), Today Login Signals, Earliest Presence time, and Latest Active presence across the organization.
  - **ADR 0011 Philosophy Banner**: Transparent educational banner clarifying login-derived presence evidence (positive presence signals vs unverified absences).
  - **Multi-Filter & Search Toolbar**: Live keyword search across employee names, codes, and departments; quick date preset buttons (`Today`, `Yesterday`, `Last 7 Days`, `All Dates`) plus custom date picker; signal source filters (`All`, `Web Login`, `Hardware/CSV Import`); and department selectors with active filter tag chips and clear-all action.
  - **High-Contrast Presence Ledger**: High-legibility table featuring employee avatar chips, work date badges, source badges (`Login` vs `Import`), formatted first/last login times, computed presence duration windows, and manual correction badges.
  - **Curved Floating Modals**:
    - **Inspect Signal Window**: Curved floating window (`border-radius: 20px`) with raw device JSON inspector, employee work context, first/last login signals, and immutable correction timeline.
    - **Manual Correction Window**: Audit-compliant manual correction dialog with field selector (`first_login_at`, `last_login_at`, `work_date`, `notes`), new value input, and mandatory audit reason prompt (preserving raw signals per ADR 0011).
    - **CSV Import Modal**: Hardware/biometric bulk import modal with file upload, drag-and-drop, raw CSV text input, live column/row preview table, and sample template download (`/api/v1/attendance/template.csv`).
  - **Client-side Filtered CSV Export**: Quick download of the currently filtered attendance view for payroll and audit review.
- **Backend API & Contracts**:
  - `GET /api/v1/attendance`: Filtered presence queries with RBAC scoping (`attendance.read`), date/source/department/keyword filters, computed KPI metrics, and correction histories.
  - `POST /api/v1/attendance/corrections`: Append-only manual corrections inserting into `attendance_correction` with before/after audit event `attendance.corrected`.
  - `POST /api/v1/attendance/import`: Batch import of external hardware signals with employee code validation, upsert handling, and audit event `attendance.imported`.
  - `GET /api/v1/attendance/template.csv`: Standard downloadable CSV template for hardware clocking integrations.
- **Integration Tests**:
  - Added comprehensive test suite in `apps/server/src/attendance.test.ts` verifying automatic login presence recording, filtered listings, manual corrections, and CSV batch importing.

## 0.1.5 — 2026-08-27

### Added — Employee Directory CRUD Operations & High-Contrast Visual Redesign

- **Full Employee Directory CRUD Operations (`/people`)**:
  - **Add Employee**: Complete creation modal with first/last name, employee code, work email, joined date, probation date, and organization selectors (Department, Job Title, Office Location, Employment Type, and Reporting Manager) with user account provisioning.
  - **Edit Employee**: Curved floating modal for updating employee profile details (names, contact, department, role, location, manager, probation end date, and status) with optimistic concurrency validation (`version`).
  - **Cycle Prevention**: Live graph cycle prevention prohibiting circular management reporting hierarchies.
  - **Deactivate / Exit Employee**: Modal for marking employees as exited with departure reason and exit date; securely disables login accounts and revokes active sessions while preserving historical ledger data.
  - **Admin Password Reset**: Allows HR/Admin to reset an employee's password and view/copy a one-time temporary password sheet.
  - **Directory Filtering & KPIs**: Live search across all employee fields, department dropdown filter, status filter (`Active`, `Probation`, `Notice`, `Exited`, `Suspended`), and top-level KPI summary cards.
- **High-Contrast Grid & Table Styling**:
  - Rebuilt team availability grid (`/team`) with crisp borders (`1.5px solid #94a3b8` on working days), 2-tier column headers (weekday + day of month), today highlight, and distinct status color cells (amber pending, indigo approved, red holiday, slate weekend).
  - Enhanced global border tokens across all tables and calendar views.
- **Backend API & Tests**:
  - Added `PATCH /api/v1/employees/:id` (`updateEmployee`) and `GET /api/v1/employees/:id` (`getEmployee`).
  - Added full test suite in `apps/server/src/people.test.ts` validating employee creation, updates, concurrency conflicts, and deactivation.

## 0.1.4 — 2026-08-27

### Added — Curved Floating Preview Window with Employee Leave History

- **Curved Floating Preview Window**:
  - Replaced side drawer with an elevated, centered curved floating window (`border-radius: 20px`) with frosted glass backdrop blur and smooth scale-in animation.
  - Interactive rows across Approvals queue, Admin dashboard, and Employee overview.
- **Employee Leave History & Approver Decision Context**:
  - Displays total days taken this year across all leave types.
  - Displays taken vs granted days and remaining balance for the requested leave type.
  - Computes and highlights projected remaining balance if approved.
  - Shows interactive chips for all leave type balances (Paid, Sick, Casual, etc.).
  - Lists prior leave history records (date ranges, type, days count, and status) so approvers have instant context for decisions.
- **Full Preview Components**:
  - Employee header with initials avatar, department, reports-to manager, and live status pill.
  - Day-by-day calendar schedule breakdown and step-by-step approval audit trail.
  - Supporting document card with download link and file size formatting.
  - In-window Approve, Reject (with reason dialog), and Withdraw action toolbar.
- **Dynamic Request Recalculation on Calendar Changes**:
  - When an admin/HR changes a calendar day from a holiday/weekend to a working day (`declared_working` or deleting/modifying a public holiday), existing pending, approved, and draft leave requests spanning that date are automatically recalculated.
  - Days previously marked as skipped (`is_counted = 0`) update to counted leave days (`is_counted = 1`, `skip_reason = null`).
  - Total working days (`total_half_days`) and balance ledger entries (`PENDING_HOLD` / `ADJUSTMENT`) update automatically with an immutable audit trail (`leave.request.recalculated`).
- **Backend API**:
  - Enhanced `requestDetail` in `queries.ts` to compute append-only ledger balances, total leave taken YTD, and prior requests for the employee.
  - Added `recalculateLeaveRequestsForDate` in `usecases/leave.ts` invoked upon any holiday calendar change or removal.

## 0.1.3 — 2026-08-27

Production-readiness pass. Details in `docs/IMPLEMENTATION-LOG.md`; register entries
DW-52 … DW-63.

### Fixed — production deployment

- **The production server served no interface.** The static-file path resolved to
  `<repo>/web/dist`, which never exists, so every page returned 404 while the API worked.
- **A strict CSP would have shipped an unstyled, unfontned UI.** `style-src 'self'` blocks
  React's element style attributes and `font-src 'self'` blocks the bundler's inlined
  `data:` font subsets. Both relaxed to exactly what the bundle needs; `script-src` is
  untouched.

### Fixed — access control

- **`/api/v1/dashboard` had no permission check.** Any signed-in employee could read
  company headcount, department leave statistics, and the pending approval queue by
  calling it directly.

### Fixed — holiday calendar

- **A date could hold a public, an optional, _and_ a declared-working entry at once.** The
  unique constraint included `kind`, so re-marking a day added a row instead of replacing
  one and the calendar showed whichever was read first. Migration
  `0002_holiday_one_kind_per_date` enforces one entry per date; the route now upserts.
- **Deleting a holiday deleted that date from every calendar** in the company. Now scoped.
- Marking a day validates its name, reports success and failure, pre-fills the existing
  name, and offers "Clear this day". Arrow keys move through the grid, every cell announces
  its date and status, and there is a legend and an empty state.
- Every calendar change writes an audit event.

### Added — complete leave rules editor

- Settings → Leave Rules now edits all thirteen policy fields the domain enforces —
  entitlement, accrual method and cadence, mid-year pro-rating, carry-forward cap and
  expiry, probation restriction and limit, half-days, minimum notice, maximum consecutive
  days, negative balance, and the attachment threshold — each with a plain-English hint and
  an effective date. Previously only entitlement days could be changed.
- Publishing records an audit event with the before and after rules, in one transaction.
- Read-only for anyone without policy permission, rather than hidden.

### Changed — production posture

- Removed all development scaffolding from the interface: the placeholder warning banner,
  the "Placeholder rules" dashboard tile, and the "Placeholder entitlement" note on every
  balance card. `isPlaceholder` is gone from the domain type, contracts, seed, and API.
- Dashboard metrics are now four figures an approver can act on: awaiting decision (with
  how long the oldest has waited), out today (named), starting leave within seven days, and
  active employees.
- Balance cards no longer render a "0 / 0" tile for a type with no entitlement and no
  history. "Taken" is summed from the ledger rather than inferred as entitlement minus
  remaining, which was wrong once any adjustment or carry-forward existed.
- The holiday calendar starts empty instead of seeded with invented public holidays.

### Tests

- 16 new tests covering holiday upsert and replacement, calendar-scoped deletion, audit
  events, permission denial, the three holiday kinds driving working-day counts, published
  rules taking effect immediately, and dashboard scope. 69 tests total.

## 0.1.2 — 2026-08-26

Remediation pass after a full codebase inspection. Details in
`docs/IMPLEMENTATION-LOG.md`; register entries DW-42 … DW-51.

### Security

- **Fixed an authentication bypass: any password was accepted.** `login()` called an async
  failure helper without `await`, so the rejection never propagated and control continued
  into session creation. A wrong password returned 200 with valid session cookies.
- **Fixed a remote denial of service from the same defect.** The un-awaited rejection was
  unhandled and terminated the server process, so one failed sign-in took the site down.
- Enabled type-aware linting with `no-floating-promises` / `no-misused-promises`, the rules
  that make this class of defect visible.
- Added `GET /api/v1/attachments/:id`. Uploads previously had no retrieval path.
  Permission-checked, medical classification enforced, path-guarded, and 403 is identical
  for missing and forbidden records.

### Data integrity

- Withdrawing a request now awaits its ledger hold release; it could previously fail to
  return the balance.
- Three `audit()` writes and the notification-read write are awaited, so they can no longer
  land outside their transaction.
- Fixed a first-run seeding race that left the administrator with an opening balance for
  only one leave type instead of all entitled types.

### Fixed

- Sign-out now returns to the sign-in screen. It previously revoked the session correctly
  on the server but left the user looking at the application.
- Sample accounts sign in directly and are listed on the sign-in screen in development, so
  every role is testable. Previously only the administrator could sign in.
- `.env` is now read; development defaults its data directory to `./data` rather than
  `%PROGRAMDATA%`, which needs elevation.
- The bundled Instrument Sans now actually applies — the token named `'Instrument Sans'`
  but the package registers `'Instrument Sans Variable'`, so the interface had been
  rendering in the system sans-serif.

### Accessibility

- Accessible names added to the sample-account buttons, the duration radios (previously
  announced as "on"), and the mobile menu button.

### Tests

- 9 new regression tests: wrong password, unknown email, no session on failure, no password
  in logs, lockout, logout revocation, cookie clearing, and both seeding races.
  53 tests total.

## 0.1.1 — 2026-08-26

- Optional preview database: set `DATABASE_URL` (or `SUPABASE_DB_URL`) to a Postgres URI for hosted company verification. Unset it for the office SQLite product.
- This is not a cloud go-live. Core operation remains local-first.

## 0.1.0 — 2026-08-26

First implementable v1 for local testing.

- Monorepo (pnpm): `domain`, `database`, `auth`, `contracts`, `config`, `ui`, `server`, `web`, `desktop`
- First-run wizard, Argon2id passwords, server-side sessions, CSRF
- Leave apply / approve / reject / withdraw / cancel with immutable balance ledger
- HR-centred approval routing; managers cannot approve (D-08)
- Settings → Leave Rules (versioned) and Leave Year
- Holiday calendar including optional holidays and declared working days
- Directory, bulk-ready account provisioning, employee deactivation (no deletes)
- In-app notifications and best-effort email outbox (authority-free links)
- Login attendance **signals** only; no absence inference (ADR 0011)
- Reports with CSV export, audit log, backup endpoint, health
- Desktop control panel that supervises the server process (window close does not stop it)

Not verified: clean-machine install, LAN HTTPS, signed installer, NVDA pass, disk-full (F-10).
