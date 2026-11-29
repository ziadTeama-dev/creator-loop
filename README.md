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
4. Set CONNECTION_URL to your MongoDB connection string.
5. Start the development server with: npm run dev
6. Open http://localhost:3000.

For a normal run, use npm start.

## Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| CONNECTION_URL | No | MongoDB URI. Defaults to mongodb://127.0.0.1:27017/marquest. |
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

The original prototype used creatorname, creatorinstegram, and creatoremail. The database connection performs a small, idempotent migration to the current field names while retaining the existing Mongoose model name and collection.

## Tests

Run npm test. The project uses Node's built-in test runner.
