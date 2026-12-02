require('dotenv').config();

const path = require('node:path');
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const multer = require('multer');
const nodemailer = require('nodemailer');

const PAGE_PATH = path.resolve(__dirname, '..', 'VKALPA_FINAL.html');
const MAX_RESUME_SIZE = 5 * 1024 * 1024;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const RESUME_TYPES = new Map([
  ['.pdf', 'application/pdf'],
  ['.doc', 'application/msword'],
  ['.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']
]);

function getString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function validPhone(value) {
  return /^\+?[\d\s()-]{7,25}$/.test(value);
}

function createApp({ transporter, smtpUser, mailTo, frontendOrigins = [] }) {
  if (!transporter || !smtpUser || !mailTo) {
    throw new Error('A mail transporter, SMTP user, and recipient are required.');
  }

  const app = express();
  app.disable('x-powered-by');
  app.get(['/', '/VKALPA_FINAL.html'], (req, res) => res.sendFile(PAGE_PATH));
  const allowedOrigins = new Set(frontendOrigins);
  app.use('/api', (req, res, next) => {
    const origin = req.get('Origin');
    if (!origin) {
      return next();
    }
    if (origin === `${req.protocol}://${req.get('host')}`) {
      return next();
    }
    if (!allowedOrigins.has(origin)) {
      return res.status(403).json({ error: 'This website is not allowed to submit forms.' });
    }
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.vary('Origin');
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      return res.sendStatus(204);
    }
    return next();
  });
  app.get('/api/health', (req, res) => res.json({ ok: true }));
  app.use(express.json({ limit: '16kb' }));

  const limitForms = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 8,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many submissions. Please try again later.' }
  });

  const uploadResume = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_RESUME_SIZE, files: 1, fields: 8, fieldSize: 10 * 1024 },
    fileFilter(req, file, callback) {
      const extension = path.extname(file.originalname).toLowerCase();
      if (!RESUME_TYPES.has(extension)) {
        const error = new Error('Upload a PDF, DOC, or DOCX resume.');
        error.status = 400;
        callback(error);
        return;
      }
      callback(null, true);
    }
  });

  app.post('/api/contact', limitForms, async (req, res) => {
    const name = getString(req.body && req.body.name);
    const email = getString(req.body && req.body.email);
    const company = getString(req.body && req.body.company);
    const phone = getString(req.body && req.body.phone);
    const interest = getString(req.body && req.body.interest);
    const message = getString(req.body && req.body.message);

    if (name.length < 2 || name.length > 120) {
      return res.status(400).json({ error: 'Enter a name between 2 and 120 characters.' });
    }
    if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }
    if (company.length < 2 || company.length > 160) {
      return res.status(400).json({ error: 'Enter a company name between 2 and 160 characters.' });
    }
    if (!validPhone(phone)) {
      return res.status(400).json({ error: 'Enter a valid phone number.' });
    }
    if (!interest || interest.length > 120) {
      return res.status(400).json({ error: 'Choose a service or technology (up to 120 characters).' });
    }
    if (message.length < 10 || message.length > 5000) {
      return res.status(400).json({ error: 'Describe your requirements in 10 to 5,000 characters.' });
    }

    const text = [
      `Name: ${name}`,
      `Company: ${company}`,
      `Email: ${email}`,
      `Phone: ${phone || '-'}`,
      `Interest: ${interest}`,
      '',
      message
    ].join('\n');

    try {
      await transporter.sendMail({
        from: smtpUser,
        to: mailTo,
        replyTo: email,
        subject: 'Website enquiry',
        text
      });
      return res.status(202).json({ ok: true, message: 'Your enquiry has been sent. Thank you.' });
    } catch (error) {
      console.error('SMTP delivery failed for website enquiry:', error.code || 'unknown error');
      return res.status(502).json({ error: 'We could not send your enquiry right now. Please try again later.' });
    }
  });

  app.post('/api/job', limitForms, uploadResume.single('resume'), async (req, res) => {
    const name = getString(req.body && req.body.name);
    const email = getString(req.body && req.body.email);
    const phone = getString(req.body && req.body.phone);
    const experience = getString(req.body && req.body.experience);
    const area = getString(req.body && req.body.area);
    const message = getString(req.body && req.body.message);
    const resume = req.file;

    if (name.length < 2 || name.length > 120) {
      return res.status(400).json({ error: 'Enter a name between 2 and 120 characters.' });
    }
    if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }
    if (!validPhone(phone)) {
      return res.status(400).json({ error: 'Enter a valid phone number.' });
    }
    if (!experience || experience.length > 80) {
      return res.status(400).json({ error: 'Choose your years of experience.' });
    }
    if (!area || area.length > 120) {
      return res.status(400).json({ error: 'Choose an area you want to work in.' });
    }
    if (message.length < 1 || message.length > 3000) {
      return res.status(400).json({ error: 'Enter additional information (up to 3,000 characters).' });
    }
    if (!resume) {
      return res.status(400).json({ error: 'Please upload a PDF, DOC, or DOCX resume.' });
    }

    const extension = path.extname(resume.originalname).toLowerCase();
    const filename = path.basename(resume.originalname).replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120);
    const text = [
      `Name: ${name}`,
      `Email: ${email}`,
      `Phone: ${phone || '-'}`,
      `Experience: ${experience}`,
      `Area: ${area}`,
      `Resume: ${filename}`,
      '',
      message
    ].join('\n');

    try {
      await transporter.sendMail({
        from: smtpUser,
        to: mailTo,
        replyTo: email,
        subject: 'Website job application',
        text,
        attachments: [{
          filename,
          content: resume.buffer,
          contentType: RESUME_TYPES.get(extension)
        }]
      });
      return res.status(202).json({ ok: true, message: 'Your application has been sent. Thank you.' });
    } catch (error) {
      console.error('SMTP delivery failed for job application:', error.code || 'unknown error');
      return res.status(502).json({ error: 'We could not send your application right now. Please try again later.' });
    }
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) {
      return next(error);
    }
    if (error instanceof multer.MulterError) {
      const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      const message = error.code === 'LIMIT_FILE_SIZE'
        ? 'Resume files must be 5 MB or smaller.'
        : 'Upload one PDF, DOC, or DOCX resume.';
      return res.status(status).json({ error: message });
    }
    if (error.status === 400) {
      return res.status(400).json({ error: error.message });
    }
    if (error.status === 413) {
      return res.status(413).json({ error: 'The submitted data is too large.' });
    }
    console.error('Request failed:', error.message);
    return res.status(500).json({ error: 'The request could not be processed.' });
  });

  return app;
}

function loadConfig() {
  const required = ['SMTP_USER', 'SMTP_PASS', 'MAIL_TO'];
  const missing = required.filter(key => !process.env[key]);
  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  const port = Number(process.env.SMTP_PORT || 465);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('SMTP_PORT must be a valid TCP port.');
  }

  const webPort = Number(process.env.PORT || 3000);
  if (!Number.isInteger(webPort) || webPort < 1 || webPort > 65535) {
    throw new Error('PORT must be a valid TCP port.');
  }

  return {
    host: process.env.SMTP_HOST || 'mail.vkalpa.com',
    port,
    secure: (process.env.SMTP_SECURE || String(port === 465)).toLowerCase() === 'true',
    user: process.env.SMTP_USER,
    password: process.env.SMTP_PASS,
    recipient: process.env.MAIL_TO,
    frontendOrigins: (process.env.FRONTEND_ORIGINS || '').split(',').map(origin => origin.trim()).filter(Boolean),
    webPort
  };
}

async function start() {
  let config;
  try {
    config = loadConfig();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
    return;
  }

  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: { user: config.user, pass: config.password }
  });

  try {
    await transporter.verify();
  } catch (error) {
    console.error('SMTP verification failed:', error.code || 'check host, port, and environment credentials.');
    transporter.close();
    process.exitCode = 1;
    return;
  }

  const app = createApp({
    transporter,
    smtpUser: config.user,
    mailTo: config.recipient,
    frontendOrigins: config.frontendOrigins
  });
  const server = app.listen(config.webPort, () => {
    console.log(`Vkalpa mail server listening at http://localhost:${config.webPort}`);
  });
  server.on('error', error => {
    console.error('HTTP server failed:', error.code || error.message);
    transporter.close();
    process.exitCode = 1;
  });
}

if (require.main === module) {
  start();
}

module.exports = { createApp };
