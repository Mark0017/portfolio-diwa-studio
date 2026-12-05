import axios from 'axios';

// Runs against a live API (`npx nx serve api`). These checks need no credentials: they verify
// that the server is up and that protected and public routes refuse unauthenticated access.
const ok = { validateStatus: () => true };

describe('API (live)', () => {
  it('reports health', async () => {
    const res = await axios.get('/api/health', ok);
    expect(res.status).toBe(200);
    expect(res.data).toHaveProperty('status');
    expect(res.data).toHaveProperty('database');
  });

  it('rejects admin requests without a token', async () => {
    const res = await axios.get('/api/admin/agents', ok);
    expect([401, 503]).toContain(res.status);
  });

  it('rejects admin requests with a forged token', async () => {
    const res = await axios.get('/api/admin/agents', { ...ok, headers: { Authorization: 'Bearer eyJhbGciOiJub25lIn0.e30.' } });
    expect([401, 503]).toContain(res.status);
  });

  it('requires a session token for public chat', async () => {
    const res = await axios.post('/api/public/chat', { message: 'hi' }, ok);
    expect(res.status).toBe(401);
  });

  it('validates request bodies', async () => {
    const res = await axios.post('/api/public/agents/not-a-uuid/session', { deployment: 'nope', extra: 1 }, ok);
    expect(res.status).toBe(400);
  });
});
