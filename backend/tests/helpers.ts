import request from 'supertest';
import type { Express } from 'express';

/** A cookie-keeping API client that handles the CSRF handshake like the browser app does. */
export class TestClient {
  agent: ReturnType<typeof request.agent>;
  csrf = '';

  constructor(app: Express) {
    this.agent = request.agent(app);
  }

  async fetchCsrf() {
    const res = await this.agent.get('/api/v1/auth/csrf');
    this.csrf = res.body.data.csrfToken;
    return this.csrf;
  }

  async login(username: string, password: string) {
    if (!this.csrf) await this.fetchCsrf();
    const res = await this.agent.post('/api/v1/auth/login').set('X-CSRF-Token', this.csrf).send({ username, password });
    if (res.status === 200) this.csrf = res.body.data.csrfToken;
    return res;
  }

  get(path: string) {
    return this.agent.get(`/api/v1${path}`);
  }
  post(path: string, body: object = {}) {
    return this.agent.post(`/api/v1${path}`).set('X-CSRF-Token', this.csrf).send(body);
  }
  patch(path: string, body: object = {}) {
    return this.agent.patch(`/api/v1${path}`).set('X-CSRF-Token', this.csrf).send(body);
  }
}

export const DEMO = {
  admin: ['admin', 'Admin@2019'],
  storekeeper: ['storekeeper', 'Store@2019'],
  deptHead: ['depthead.ict', 'Head@2019'],
  auditor: ['auditor', 'Audit@2019'],
} as const;
