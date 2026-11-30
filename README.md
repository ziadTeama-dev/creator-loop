# MarQuest

MarQuest is a focused Creator Outreach Management workspace for indie game developers, small studios, and project owners.

It helps you keep the creators you already know organized: save their contact details, record when you reach out, and track who replies. The MVP is intentionally manual and lightweight.

## MVP features

- Overview dashboard with live outreach totals.
- Create, view, edit, and delete creators.
- Optional email, Instagram, YouTube, TikTok, and notes.
- Outreach statuses: Not Contacted, Contacted, and Replied.
- Contact and reply timestamps.
- Search, status filtering, and sorting.
- Responsive dark SaaS interface.

MarQuest does not send emails, scrape creator profiles, or discover creators automatically.

## Stack

- Node.js 18+
- Express 5
- MongoDB
- Mongoose 8
- HTML, CSS, and vanilla JavaScript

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

Never commit .env. The repository includes .env.example with placeholders only.

## API

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | /api/creators | List creators. Supports q, status, and sort query parameters. |
| GET | /api/creators/stats | Get dashboard totals. |
| GET | /api/creators/:id | Get one creator. |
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

## Existing data

The original prototype used creatorname, creatorinstegram, and creatoremail. On startup, the database connection migrates these values into name, instagramUrl, and email, sets the default status and timestamps, and removes the legacy field keys from the same documents. The migration retains the original Mongoose model name and collection. Back up your database before the first startup with the new version.

## Tests

Run npm test. The project uses Node's built-in test runner.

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
