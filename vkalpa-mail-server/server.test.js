
const assert = require('node:assert/strict');
const { once } = require('node:events');
const test = require('node:test');
const { createApp } = require('./server');

async function withServer(run, frontendOrigins = []) {
  const sent = [];
  const app = createApp({
    transporter: { sendMail: async mail => sent.push(mail) },
    smtpUser: 'sender@example.com',
    mailTo: 'hr@example.com',
    frontendOrigins
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    await run(`http://127.0.0.1:${server.address().port}`, sent);
  } finally {
    server.close();
    await once(server, 'close');
  }
}

test('valid contact enquiry is delivered to the configured mailbox', async () => {
  await withServer(async (baseUrl, sent) => {
    const response = await fetch(`${baseUrl}/api/contact`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'A User',
        email: 'person@example.com',
        company: 'Example Ltd',
        phone: '+1 555 123 4567',
        interest: 'SAP',
        message: 'We would like to discuss a project.'
      })
    });

    assert.equal(response.status, 202);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, 'hr@example.com');
    assert.equal(sent[0].replyTo, 'person@example.com');
    assert.match(sent[0].text, /Company: Example Ltd/);
  });
});

test('root serves the Vkalpa website alongside the mail API', async () => {
  await withServer(async baseUrl => {
    const rootResponse = await fetch(baseUrl);
    const pageResponse = await fetch(`${baseUrl}/VKALPA_FINAL.html`);
    const healthResponse = await fetch(`${baseUrl}/api/health`);
    const html = await rootResponse.text();

    assert.equal(rootResponse.status, 200);
    assert.match(rootResponse.headers.get('content-type'), /text\/html/);
    assert.match(html, /<title>Vkalpa Innovations/);
    assert.match(html, /mail-api-base-url/);
    assert.equal(pageResponse.status, 200);
    assert.equal(healthResponse.status, 200);
    assert.deepEqual(await healthResponse.json(), { ok: true });
  });
});

test('same-origin website submissions are allowed without a CORS allowlist', async () => {
  await withServer(async (baseUrl, sent) => {
    const response = await fetch(`${baseUrl}/api/contact`, {
      method: 'POST',
      headers: {
        origin: baseUrl,
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        name: 'A User',
        email: 'person@example.com',
        company: 'Example Ltd',
        phone: '+1 555 123 4567',
        interest: 'SAP',
        message: 'We would like to discuss a project.'
      })
    });

    assert.equal(response.status, 202);
    assert.equal(sent.length, 1);
  });
});

test('invalid enquiries are rejected without sending email', async () => {
  await withServer(async (baseUrl, sent) => {
    const response = await fetch(`${baseUrl}/api/contact`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'not-an-email' })
    });
    const result = await response.json();

    assert.equal(response.status, 400);
    assert.match(result.error, /name/i);
    assert.equal(sent.length, 0);
  });
});

test('enquiries require a phone number', async () => {
  await withServer(async (baseUrl, sent) => {
    const response = await fetch(`${baseUrl}/api/contact`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'A User',
        email: 'person@example.com',
        company: 'Example Ltd',
        interest: 'SAP',
        message: 'We would like to discuss a project.'
      })
    });

    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /phone/i);
    assert.equal(sent.length, 0);
  });
});

test('cross-origin submissions are allowed only for configured website origins', async () => {
  await withServer(async (baseUrl, sent) => {
    const preflight = await fetch(`${baseUrl}/api/contact`, {
      method: 'OPTIONS',
      headers: {
        origin: 'https://www.example.com',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type'
      }
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://www.example.com');
    assert.match(preflight.headers.get('access-control-allow-methods'), /POST/);

    const allowed = await fetch(`${baseUrl}/api/contact`, {
      method: 'POST',
      headers: {
        origin: 'https://www.example.com',
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        name: 'A User',
        email: 'person@example.com',
        company: 'Example Ltd',
        phone: '+1 555 123 4567',
        interest: 'SAP',
        message: 'We would like to discuss a project.'
      })
    });
    assert.equal(allowed.status, 202);
    assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://www.example.com');

    const blocked = await fetch(`${baseUrl}/api/contact`, {
      method: 'POST',
      headers: { origin: 'https://untrusted.example' }
    });
    assert.equal(blocked.status, 403);
    assert.equal(sent.length, 1);
  }, ['https://www.example.com']);
});

test('SMTP errors return a failure response instead of a success response', async () => {
  const app = createApp({
    transporter: { sendMail: async () => { throw Object.assign(new Error('SMTP unavailable'), { code: 'EAUTH' }); } },
    smtpUser: 'sender@example.com',
    mailTo: 'hr@example.com'
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/contact`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'A User',
        email: 'person@example.com',
        company: 'Example Ltd',
        phone: '+1 555 123 4567',
        interest: 'SAP',
        message: 'We would like to discuss a project.'
      })
    });

    assert.equal(response.status, 502);
    assert.equal((await response.json()).error, 'We could not send your enquiry right now. Please try again later.');
  } finally {
    server.close();
    await once(server, 'close');
  }
});

test('job applications attach the uploaded resume', async () => {
  await withServer(async (baseUrl, sent) => {
    const form = new FormData();
    form.set('name', 'A Candidate');
    form.set('email', 'candidate@example.com');
    form.set('phone', '+1 555 123 4567');
    form.set('experience', '2–4 years');
    form.set('area', 'SAP');
    form.set('message', 'Interested in the role.');
    form.set('resume', new Blob(['%PDF-1.4 test resume'], { type: 'application/pdf' }), 'resume.pdf');

    const response = await fetch(`${baseUrl}/api/job`, { method: 'POST', body: form });

    assert.equal(response.status, 202);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].subject, 'Website job application');
    assert.equal(sent[0].attachments[0].filename, 'resume.pdf');
    assert.equal(sent[0].attachments[0].content.toString(), '%PDF-1.4 test resume');
  });
});

test('job applications require a phone number', async () => {
  await withServer(async (baseUrl, sent) => {
    const form = new FormData();
    form.set('name', 'A Candidate');
    form.set('email', 'candidate@example.com');
    form.set('phone', '');
    form.set('experience', '2–4 years');
    form.set('area', 'SAP');
    form.set('message', 'Interested in the role.');
    form.set('resume', new Blob(['%PDF-1.4 test resume'], { type: 'application/pdf' }), 'resume.pdf');

    const response = await fetch(`${baseUrl}/api/job`, { method: 'POST', body: form });

    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /phone/i);
    assert.equal(sent.length, 0);
  });
});

test('job applications require additional information', async () => {
  await withServer(async (baseUrl, sent) => {
    const form = new FormData();
    form.set('name', 'A Candidate');
    form.set('email', 'candidate@example.com');
    form.set('phone', '+1 555 123 4567');
    form.set('experience', '2–4 years');
    form.set('area', 'SAP');
    form.set('message', '');
    form.set('resume', new Blob(['%PDF-1.4 test resume'], { type: 'application/pdf' }), 'resume.pdf');

    const response = await fetch(`${baseUrl}/api/job`, { method: 'POST', body: form });

    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /additional information/i);
    assert.equal(sent.length, 0);
  });
});
