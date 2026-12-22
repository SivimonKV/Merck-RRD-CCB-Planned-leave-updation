# Security Specification — LeaveLine

## 1. Data Invariants
1. **Unique Team-Date Lock**: At most one active booking (`Reserved` or `Approved`) may hold `/teamDateSlots/{teamId}_{YYYY-MM-DD}`. Creating a duplicate slot fails atomically.
2. **Atomic All-or-Nothing Booking**: Creating a `/bookings/{bookingId}` document requires the paired `/teamDateSlots/{teamId}_{firstDate}` and `/employeeMonthUsage/{employeeId}_{month}` documents to exist after the transaction (`existsAfter`).
3. **Server Clock Integrity**: All timestamps (`createdAt`, `updatedAt`, `submittedAt`, `grantedAt`) must equal `request.time`. Client-supplied timestamps are rejected.
4. **Booking Window Enforcement**: When `settings/global.enforceBookingWindow == true`, non-lead bookings are rejected outside `[windowOpenAt, windowCloseAt]` evaluated against server `request.time`.
5. **PII Isolation**: User email addresses live strictly in `/users/{uid}` (readable only by owner or lead). Shared calendar collections (`/directory`, `/bookings`, `/teamDateSlots`, `/auditLogs`) contain zero email/phone PII.
6. **RBAC Integrity**: Non-lead users cannot set `role: 'lead'`, cannot modify `/settings/global`, cannot approve/reject bookings, cannot book for another employee or team, and cannot cancel another employee's booking.
7. **Immutable Audit Trail & Terminal States**: `/auditLogs` cannot be updated or deleted. Bookings in `Rejected` or `Cancelled` status cannot be modified again.
8. **Slot Release Guarantee**: Deleting a `/teamDateSlots/{slotId}` document requires the paired booking's post-transaction status (`getAfter`) to be `Cancelled` or `Rejected`.

## 2. The "Dirty Dozen" Attack Payloads
1. **Role Self-Escalation**: Non-lead creates `/users/{uid}` with `role: "lead"` → DENIED.
2. **Shadow Field Injection**: Create booking with extra key `isAutoApproved: true` → DENIED (`hasOnly`).
3. **Spoofed Team Booking**: UiPath employee submits booking with `teamId: "rrd"` → DENIED (must match profile `teamId`).
4. **Spoofed Employee ID**: Regular employee submits booking with another employee's `employeeUid` → DENIED.
5. **Fake Client Timestamp**: Create booking with `submittedAt: "2026-12-21T00:00:00Z"` instead of server time → DENIED (`== request.time`).
6. **Unverified Lead Email Spoof**: Token has `email: "sividocter@gmail.com"` and `email_verified: false` → DENIED.
7. **Employee Self-Approval**: Employee updates own booking to `status: "Approved"` → DENIED (lead only).
8. **Cross-Employee Cancel**: Employee cancels colleague's booking → DENIED (`employeeUid == request.auth.uid`).
9. **Double-Booking Same Team/Date**: Create `/teamDateSlots/rrd_2027-01-12` when document already exists → DENIED (`allow create` only on missing doc).
10. **Orphan Slot Delete**: Delete `/teamDateSlots/rrd_2027-01-12` without marking booking `Cancelled`/`Rejected` → DENIED (`getAfter` check).
11. **PII Scrape Attempt**: Regular employee attempts `list` on `/users` → DENIED (`isLead()` only).
12. **Audit Log Tampering**: Any user attempts `update` or `delete` on `/auditLogs/{id}` → DENIED (`if false`).
13. **Oversized ID Poisoning**: Document ID with >128 chars or special characters → DENIED (`isValidId`).
14. **Terminal State Reopen**: Attempt to update a `Cancelled` booking back to `Reserved` → DENIED.
