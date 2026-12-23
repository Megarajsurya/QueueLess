# QueueLess

A MERN application for booking digital queue tokens and monitoring service counters in real time. Built as a placement portfolio project for Megaraj M.

## Problem

Students spend unnecessary time waiting at college service counters. QueueLess lets them join a virtual queue, see their position, receive a QR-coded token and arrive when their turn approaches. Staff call waiting tokens in first-in, first-out order.

## Features

- Customer account registration and sign-in.
- Four initial campus service counters (configurable in `server/queue.js`).
- Digital queue tokens with unique codes and QR representations.
- Real-time queue updates through Socket.IO, with 15-second polling as a fallback.
- Current queue position and approximate wait time using configured service averages.
- Cancel a waiting token and review visit history.
- Staff dashboard: see waiting tokens, call the next token, complete or skip a serving token.
- JWT authentication, hashed passwords, API authorization, request validation and rate limits.
- Atomic MongoDB counters and partial unique indexes guard against duplicate active customer tokens and concurrent staff calls.

## Architecture

```mermaid
flowchart TD
  Customer[Customer / Staff] --> UI[React + Vite / Vercel]
  UI <-->|HTTPS REST + Socket.IO| API[Node.js + Express / Render]
  API <-->|Mongoose| DB[(MongoDB Atlas)]
  GitHub[GitHub repository] --> UI
  GitHub --> API
```

## Local development

Requirements: Node.js 22+, npm and a running MongoDB database.

1. Run `npm install`, then `npm run install:all` from the root.
2. Copy `server/.env.example` to `server/.env` and fill in the MongoDB connection string, a random JWT secret of at least 32 characters, and staff account email/password. Use a strong unique admin password of at least 12 characters.
3. Copy `client/.env.example` to `client/.env`.
4. Run `npm run dev`. Open http://localhost:5173.
5. Register a normal customer on the website. Sign in using the configured staff credentials in a separate browser profile to manage that customer's queue.

Never commit real environment files or passwords. Staff accounts are provisioned on the server at startup, not via the public registration form. Changing `ADMIN_PASSWORD` after the first startup does not reset an existing account.

## Deploy

This project is configured for deployment to GitHub, Vercel, Render and MongoDB Atlas.

- Upload this code to a new GitHub repository.
- Provision an Atlas cluster and a least-privilege database user for the `queueless` database. Set the connection string securely in Render.
- On Render, create the backend from this repo (root directory `server`, build `npm ci`, start `npm start`). The supplied `render.yaml` is an alternative blueprint. Configure `MONGODB_URI`, `JWT_SECRET`, `CLIENT_ORIGIN`, `ADMIN_EMAIL` and `ADMIN_PASSWORD`. Restrict the database network access to the deployed backend's available outbound addresses when possible.
- On Vercel, import the same repository with root directory `client`, Vite framework, and `VITE_API_URL` set to the deployed Render HTTPS URL (no trailing slash). Deploy, then set Render's `CLIENT_ORIGIN` to the exact Vercel production origin and redeploy the server if needed.
- Verify the backend's `/health` response, register a customer, log in to the staff account separately, and complete a token lifecycle.

Hosting requires the account owner to authorize access and securely configure credentials. No real hosting keys are included in this repository.

## API

| Method | Route | Permission |
| --- | --- | --- |
| GET | /health | Public |
| POST | /api/auth/register | Public |
| POST | /api/auth/login | Public |
| GET | /api/me | Signed in |
| GET | /api/services | Public |
| GET | /api/tickets/mine | Signed in |
| POST | /api/tickets | Customer |
| PATCH | /api/tickets/:id/cancel | Ticket owner |
| GET | /api/admin/queue | Staff |
| POST | /api/admin/next | Staff |
| PATCH | /api/admin/tickets/:id | Staff |

## Data model

- **User:** name, unique email, password hash, role, timestamps.
- **Ticket:** user reference, service, sequence number, unique code, status, active flag and timestamps.
- **Counter:** service key and atomic sequence.

## Tests

`npm test` runs unit tests for token formatting and wait-time logic. The isolated MongoDB integration test runs when `TEST_MONGODB_URI` is set; it creates and then removes a randomly named test database. Never point it at a production database. GitHub Actions is configured to run that integration test against a temporary MongoDB service and build the frontend.

## Interview talking points

- Why MERN? React renders a responsive interface; Express exposes REST API endpoints; Node.js handles asynchronous IO; MongoDB stores queue state.
- How do real-time updates work? Socket.IO broadcasts an update signal when a mutation succeeds. Each client retrieves fresh authorized data; polling recovers missed events.
- How do we avoid duplicate tokens? An atomic counter allocates monotonically increasing numbers, and unique partial indexes enforce active-token and serving-state constraints. Sequence gaps can occur when concurrent duplicate requests are rejected.
- How is privacy handled? Customer routes identify the user from a signed JWT and enforce ownership. Public queue stats do not reveal names, and staff routes require an administrator role.
- How is waiting time calculated? Each service has a configurable average duration multiplied by the number ahead, including an active service when present. Actual duration varies.

## Scope and limitations

The project targets a single campus and four predefined services. The initial QR code represents a token code; staff review token IDs in the dashboard rather than scanning with a dedicated scanner. Wait times are estimates, not guarantees. Browser local storage holds the session token; production hardening could use a secure HttpOnly cookie strategy, stronger operational monitoring and password recovery. No payment, SMS or medical triage functionality is included. Before using the app for a real institution, perform its security, accessibility and load testing.
