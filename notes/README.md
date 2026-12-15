# Not Odası

`/notes/` is a static GitHub Pages front end. A dedicated Supabase project is the authorization boundary; no PDF, download URL, migration credential or activation code belongs in Git. The homepage link is public, the catalog and PDFs are not.

- Visitors pick a username (3–24 lowercase ASCII letters, digits and hyphens) and password (at least 12 characters, up to 72 UTF-8 bytes).
- The signup function provisions a private internal account identifier. It sends no email and does not verify anyone's identity. The owner should match the username with the classmate independently before approving. Approving unlocks search and PDF reads; revoking stops new reads, not PDFs already saved.
- The owner can edit titles, categories and searchable text, replace PDFs, remove them, and bulk upload PDFs grouped by course. The initial PDFs were indexed from extracted text; new uploads are searchable by title/course/category and any text entered in the editor. Raw audio and the legacy link-based index are not imported.
- The timer and quick notes are browser-local. Use a strong password; current accounts are not tied to a recovery mailbox. Contact the owner if locked out. Owners can manage usernames in the dedicated project's Authentication panel; do not change passwords or accounts without verifying the person.
- Migrations and Edge Function source: `../db/notes/`. Bootstrap the owner with a temporary high-entropy setup code (only SHA-256 digest in the DB) and the reserved owner username. Never place the code, service role, or imported files in a commit.
- Local static checks: `node --input-type=module --check < notes/app.js` and serve the repository root. Registration has a production-origin CORS policy for `https://egecanturk.dev`. Test the production path with an isolated test user and remove it afterwards.
