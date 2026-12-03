# MarQuest

MarQuest is a focused Creator Outreach Management workspace for indie game developers, small studios, and project owners.

It helps you keep the creators you already know organized: save their contact details, record when you reach out, and track who replies. The MVP is intentionally manual and lightweight.

## MVP features

- Overview dashboard with live outreach totals.
- Create, view, edit, and delete creators.
- Optional email, Instagram, YouTube, TikTok, and notes.
- Outreach statuses: Not Contacted, Contacted, and Replied.
- Contact and reply timestamps.
- One-to-one creator email outreach with per-creator message history.
- Search, status filtering, and sorting.
- Responsive dark SaaS interface.

MarQuest sends individual creator outreach emails from each user's own connected Gmail account. It does not send bulk campaigns, scrape creator profiles, or discover creators automatically.

## Stack

- Node.js 18+
- Express 5
- MongoDB
- Mongoose 8
- HTML, CSS, and vanilla JavaScript

## Code organization

The application is organized by responsibility rather than keeping startup, business rules, and HTTP responses in the same files.

```text
src/
  app.mjs                 Express middleware and application composition
  server.mjs              Environment validation, database connection, HTTP startup
  config/
    database.mjs          Mongo connection, legacy migrations, model indexes
    passport.mjs          Local credential strategy
    security.mjs          Helmet and Content-Security-Policy configuration
  controllers/            Thin HTTP request/response handlers
  middleware/
    auth.mjs              JWT, request-origin, and CSRF checks
    authorization.mjs     Role/permission checks
    errorHandler.mjs      One error-to-HTTP response boundary
    notFound.mjs          Consistent 404 response
  model/                  Mongoose schemas
  routers/                Feature routes and route composition
  services/               Authentication, creator, and campaign use cases
  utils/                  Shared errors, validation, and async route helpers

public/
  index.html
  main.js                 Browser module composition root
  app.js                  Workspace state and creator interactions
  campaigns.js            Campaign API operations and event handling
  auth.js                 Registration, login, logout, and session UI
  js/creators/views.js    Dashboard and creator-list rendering
  js/creators/email.js    Creator email composition, sending, retries, and history
  js/campaigns/views.js   Campaign list, detail, and form rendering
  js/shared/
    apiClient.js          Shared fetch, CSRF, refresh, and workspace headers
    ui.js                 Escaping, dates, links, initials, and notifications
  styles/
    base.css
    campaigns.css
    auth.css

test/                     Model, authorization, validation, and middleware tests
```

**Request flow:** router → authentication/permission middleware → controller → feature service → model. Expected errors are raised as `HttpError` and formatted by the final error middleware. Controllers should not duplicate database queries or convert errors into their own response shapes.

The frontend uses one shared API client so session refresh, CSRF handling, and workspace-context headers are consistent across features.

## Run locally

1. Install Node.js 18 or newer and make sure MongoDB is available.
2. Install dependencies with: npm install
3. Copy .env.example to .env.
4. Keep CONNECTION_URL pointed at your existing database if you already have one. The default remains mongodb://127.0.0.1:27017/myapp, matching the original prototype.
5. Start the development server with: npm run dev
6. Open http://localhost:3000.

For a normal run, use npm start.

## Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| CONNECTION_URL | No | MongoDB URI. Defaults to mongodb://127.0.0.1:27017/myapp to preserve the original prototype database. |
| PORT | No | HTTP port. Defaults to 3000. |
| JWT_ACCESS_SECRET | Production required | Random secret of at least 32 characters used to sign access JWTs. |
| APP_ORIGIN | Recommended in production | Canonical public origin, for example `https://app.example.com`. |
| COOKIE_SECURE | No | Set to `true` when cookies are served over HTTPS. Production enables Secure automatically. |
| GOOGLE_CLIENT_ID | Gmail integration | OAuth 2.0 Web application client ID from Google Cloud Console. |
| GOOGLE_CLIENT_SECRET | Gmail integration | OAuth 2.0 client secret. Server-side only; never expose it to the browser. |
| GOOGLE_REDIRECT_URI | Gmail integration | Exact OAuth callback URL registered in Google Cloud Console. |
| GMAIL_TOKEN_ENCRYPTION_KEY | Gmail integration | Base64 encoding of 32 random bytes used to encrypt refresh tokens with AES-256-GCM. Keep it stable and secret. |

Never commit .env. The repository includes .env.example with placeholders only.

## API

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | /api/integrations/gmail | Read the signed-in user's Gmail connection status. |
| GET | /api/integrations/gmail/connect | Start the Google OAuth connection flow. |
| GET | /api/integrations/gmail/callback | Complete the Google OAuth flow. |
| DELETE | /api/integrations/gmail | Disconnect the signed-in user's Gmail account. |
| GET | /api/creators | List creators. Supports q, status, and sort query parameters. |
| GET | /api/creators/stats | Get dashboard totals. |
| GET | /api/creators/:id | Get one creator. |
| GET | /api/creators/:id/emails | List the latest creator email messages. |
| POST | /api/creators/:id/emails | Send a creator email with an `Idempotency-Key` header. |
| POST | /api/creators | Create a creator. |
| PATCH | /api/creators/:id | Update creator details or outreach status. |
| DELETE | /api/creators/:id | Delete a creator. |
| GET | /api/health | Check API health. |

Legacy /Creators and /Creators/Create endpoints remain available for compatibility with the original prototype.

### Creator payload

POST /api/creators accepts a JSON object with name, email, instagramUrl, youtubeUrl, tiktokUrl, and notes. The name field is required. Contact details and social links are optional.

### Outreach status

- not_contacted: The creator has been saved but not contacted.
- contacted: The user has reached out.
- replied: The creator has replied.

Changing a creator to contacted records contactedAt. Changing to replied records both contactedAt and repliedAt. Moving back to not_contacted clears both timestamps.


## Creator email outreach

The Creators table includes an email action for records with a valid email address. Users connect their own Gmail account once, then compose and send one-to-one messages from inside MarQuest. Messages are sent by Gmail as the connected user, so they appear in that user's Gmail Sent folder and replies go to that same address.

### Gmail OAuth setup

1. Create or select a project in Google Cloud Console.
2. Enable the **Gmail API** for that project.
3. Configure the Google Auth Platform consent screen. Use External for personal Google accounts, or Internal only when every user belongs to the same Google Workspace organization.
4. Add the sensitive scope `https://www.googleapis.com/auth/gmail.send`. MarQuest also requests `openid` and `email` only to identify the Google account being connected. It does not request Gmail read, modify, or mailbox-wide access.
5. Create an OAuth Client ID with application type **Web application**.
6. Add the exact callback URL from `GOOGLE_REDIRECT_URI` to the Authorized redirect URIs list. For local development this is `http://localhost:3000/api/integrations/gmail/callback`; production must use the public HTTPS origin.
7. Copy the Client ID and Client Secret to the server's `.env` file. Generate the encryption key with:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

8. Add the result as `GMAIL_TOKEN_ENCRYPTION_KEY`, restart MarQuest, sign in, and select **Connect Gmail** in the top bar.

The OAuth flow uses authorization code + PKCE, a one-time state tied to the initiating browser, and offline access. Refresh tokens are encrypted with AES-256-GCM before they are stored in MongoDB. Access tokens are short-lived and are refreshed server-side when a user sends a message.

### Google testing and verification

For development, keep the OAuth app in Testing and add the Google accounts you control as test users. Google limits this mode to the configured test-user list and expires authorizations after seven days when sensitive Gmail scopes such as `gmail.send` are requested. Test users may need to reconnect Gmail during development.

Before making MarQuest available publicly, complete Google's OAuth verification for the sensitive Gmail send scope. This includes accurate app branding, a public home page and privacy policy, domain verification, the requested-scope explanation, and the verification materials Google asks for. A public application should not instruct users to bypass Google's unverified-app warning.

### Sending behavior and safety

- Every MarQuest user connects their own Gmail account. OAuth tokens are tied to the individual user, not shared across the workspace.
- Creator email history is visible to workspace members, and each message records the MarQuest sender and connected Gmail address.
- Messages are sent directly through the Gmail API and appear in the sender's Gmail Sent folder. The Gmail OAuth token is never sent to the browser.
- MarQuest requests `gmail.send` only; it does not read inbox messages, search mail, manage drafts, or modify the mailbox.
- Send requests use a local idempotency key to prevent duplicate form submissions. Gmail does not provide a send idempotency key. If the network fails after the request begins, the result may be unknown; MarQuest leaves the message pending and asks the user to check Gmail Sent before attempting another send. It deliberately does not auto-retry an uncertain send.
- Explicit Gmail API rejections are marked failed and can be retried by the original sender. A revoked or expired Google grant changes the connection to reauthorization-required.
- The application limits each MarQuest account to 20 send attempts per hour in this single-instance MVP. A multi-instance deployment should move this limiter to a shared store.
- The Creator's global outreach status changes to `contacted` only after Gmail returns a successful send response.
- MarQuest records Gmail API acceptance, not guaranteed inbox delivery. Bounce/open/delivery tracking and webhooks are not included in this version.

Only contact creators where you have an appropriate basis to do so. Respect opt-out requests and applicable anti-spam/privacy requirements. A dedicated unsubscribe and suppression workflow is a future feature.

## Local authentication and authorization

MarQuest uses local email/password accounts. No Google, Discord, Steam, or other external identity provider is involved.

### Authentication

- `POST /api/auth/register` creates a user and a private workspace.
- `POST /api/auth/login` verifies credentials with Passport Local.
- `GET /api/auth/me` returns the currently authenticated user.
- `POST /api/auth/refresh` rotates the refresh token and issues a new access JWT.
- `POST /api/auth/logout` revokes the current refresh session.

Passwords are hashed with Argon2id. The API issues a short-lived (15-minute) HS256 access JWT and a random 30-day refresh token. Both are stored in `HttpOnly`, `SameSite=Strict` cookies; `Secure` is enabled in production. Only a SHA-256 hash of the refresh token is stored in MongoDB, and refresh-token reuse revokes that token family.

State-changing browser requests must include the CSRF header read from the `mq_csrf` cookie. The frontend adds it automatically. Auth requests are also checked against the configured request origin and rate-limited.

Generate a signing secret locally with:

```bash
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Set `JWT_ACCESS_SECRET`, `APP_ORIGIN` and HTTPS cookie configuration in the production environment. Never use the local development fallback outside local development.

### Workspaces and authorization

Every user has a workspace. Creator, campaign, and outreach records carry a `workspaceId`, and every data query is scoped to the authenticated user's workspace. Supplying another workspace's document ID does not grant access to it.

The role permission matrix is centralized in `src/middleware/authorization.mjs`:

- `owner` can manage workspace-level capabilities and all creator/campaign operations.
- `admin` can manage creators and campaigns, but cannot manage workspace membership/settings.
- `member` can read, create, and update creators/campaigns, but cannot delete them.

All newly registered accounts start as `owner`. There is not yet a public invitation/member-management screen; the role model and route guards are ready for that next feature.

### Existing data migration

On startup, records created before authentication are assigned to a dedicated legacy workspace. The first account registered after this migration claims that workspace and keeps the existing creator and campaign data. Subsequent registrations receive isolated workspaces. The migration adds ownership fields without deleting existing records.

### Distributed deployment notes

Access JWT validation is stateless, so API instances can validate tokens when they share the same signing secret and issuer/audience configuration. Refresh sessions live in MongoDB and can be used by multiple instances through the shared database. Before running multiple instances in production, move the in-memory login rate limiter to a shared store (for example Redis), configure a trusted `APP_ORIGIN`, terminate traffic with HTTPS, and use the same secret-management/rotation policy across services.
## Existing data

The original prototype used creatorname, creatorinstegram, and creatoremail. On startup, the database connection migrates these values into name, instagramUrl, and email, sets the default status and timestamps, and removes the legacy field keys from the same documents. The migration retains the original Mongoose model name and collection. Back up your database before the first startup with the new version.

## Tests

Run `npm run check` to syntax-check first-party JavaScript modules, then run `npm test`. The project uses Node's built-in test runner.

## Campaign management

Campaigns organize outreach for a specific game promotion. Existing creator profiles can be assigned to multiple campaigns. Each assignment is stored separately as an Outreach record, so changing a campaign-specific status or note never modifies the creator's global status.

Campaign fields include name, game name, genre, description, goal, status, start/end dates, and Steam/demo/trailer/press-kit URLs. Campaign status values are `draft`, `active`, `completed`, and `archived`.

### Campaign API

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | `/api/campaigns` | List campaigns with creator-count and outreach statistics. Supports `q` and `status`. |
| POST | `/api/campaigns` | Create a campaign. |
| GET | `/api/campaigns/:id` | Get campaign details, assigned creators, and statistics. |
| PATCH | `/api/campaigns/:id` | Update campaign fields. |
| DELETE | `/api/campaigns/:id` | Delete a campaign and its assignments; creator profiles remain. |
| POST | `/api/campaigns/:id/creators` | Assign existing creators using `{ "creatorIds": ["..."] }`. |
| PATCH | `/api/campaigns/:id/creators/:outreachId` | Update campaign-specific `status` and/or `notes`. |
| DELETE | `/api/campaigns/:id/creators/:outreachId` | Remove an assignment without deleting the creator. |

The Outreach collection has a unique compound index on `campaign + creator`. The application waits for this index to be initialized before starting its HTTP listener. Deleting a creator also removes that creator's campaign assignments so campaign counts do not include dangling records.

Run `npm test` to run the creator and campaign schema tests. Campaign tests validate schema rules and index definition; they do not replace integration tests against a live MongoDB instance.
