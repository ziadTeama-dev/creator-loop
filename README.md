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

MarQuest sends individual outreach emails through a server-configured Resend account. It does not send bulk campaigns, scrape creator profiles, or discover creators automatically.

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
| RESEND_API_KEY | Email sending | Server-side Resend API key. Never expose it to the browser or commit it. |
| EMAIL_FROM | Email sending | Sender identity on a domain verified in Resend, for example `MarQuest <hello@example.com>`. |
| EMAIL_REPLY_TO | Optional | Deployment-controlled reply inbox. Defaults to the email address parsed from `EMAIL_FROM`. |

Never commit .env. The repository includes .env.example with placeholders only.

## API

| Method | Endpoint | Description |
| --- | --- | --- |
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

The Creators table includes an email action for records with a valid email address. The composer sends a personal, one-to-one message and stores its history against the creator and workspace.

### Email provider setup

1. Create a Resend account and add a sending domain you control.
2. Publish the DNS records Resend provides and wait until the domain is verified in the Resend dashboard.
3. Create a Resend API key with permission to send email.
4. Add `RESEND_API_KEY` and `EMAIL_FROM` to the server's environment. The `EMAIL_FROM` address must belong to the verified domain.
5. Restart the application and send a test message to an address you control.

The sender identity and reply mailbox are owned by the MarQuest deployment, not by each individual user. `EMAIL_REPLY_TO` controls where replies go and defaults to the email address parsed from `EMAIL_FROM`. This avoids using an unverified account email as a reply address. MarQuest does not sign in to, or send through, the user's personal Gmail/Outlook mailbox.

### Delivery behavior

- The email body is plain text in the composer and is safely escaped into the HTML email.
- Every message is stored in the `EmailMessage` collection with its creator, workspace, sender, subject, content, provider ID, status, and timestamps.
- The UI records provider acceptance, not guaranteed inbox delivery. Bounce/open/delivery events need provider webhooks and are not currently synchronized.
- The creator's global outreach status changes to `contacted` only after the provider accepts the message.
- Send requests use an idempotency key. Retrying the same draft reuses its key to reduce duplicate sends; Resend documents a 24-hour key window.
- The application limits each account to 20 send attempts per hour in this single-instance MVP. A multi-instance deployment should move this limiter to a shared store.
- A timed-out send can have an unknown outcome. Retries reuse the provider key for 24 hours; after that window, check the Resend dashboard before creating a new message.
- Only users with the `creators:email` permission can send. Creator history is workspace-scoped.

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
