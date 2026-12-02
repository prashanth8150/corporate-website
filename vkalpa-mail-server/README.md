# Vkalpa website mail server

This Node.js server serves `VKALPA_FINAL.html` and handles the website enquiry and job application API, sending submissions through SMTP. SMTP credentials are read from `.env`; they are not stored in the HTML or source code.

## Run locally

1. Rotate the SMTP password that was shared in chat. Do not reuse the old password.
2. From this folder, copy `.env.example` to `.env` and set `SMTP_PASS` to the new mailbox password. Quote the value if it contains characters such as `#` or spaces. Set `SMTP_USER` and `MAIL_TO` to the appropriate mailbox addresses.
3. Install dependencies and start the server:

   ```powershell
   npm install
   npm start
   ```

4. Open `http://localhost:3000` to view the website and `http://localhost:3000/api/health` to check the API. For a separately hosted frontend, set its `mail-api-base-url` meta tag to the API's public origin (for example, `https://api.example.com`) and set `FRONTEND_ORIGINS` on the API host to the exact frontend origin(s), comma-separated and without trailing slashes.

The server uses SMTP SSL/TLS on port 465 by default. Keep `.env` private. In production, deploy the API behind HTTPS and configure the host's environment variables rather than uploading `.env`. API CORS access is restricted to `FRONTEND_ORIGINS`. All enquiry and application fields are required; form endpoints are rate limited, and resume uploads are limited to PDF/DOC/DOCX files up to 5 MB.

Run the focused endpoint tests with `npm test`.
