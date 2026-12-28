const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { protect } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/roleMiddleware');
const { assignUserRole } = require('../controllers/authController');
const User = require('../models/User');

function mockRes() {
  return {
    code: 200,
    payload: null,
    status(c) {
      this.code = c;
      return this;
    },
    json(data) {
      this.payload = data;
      return this;
    },
  };
}

describe('PeoplePay360 auth & RBAC security checks', () => {
  it('rejects requests without Bearer token (401)', async () => {
    const req = { headers: {} };
    const res = mockRes();
    let nextCalled = false;
    await protect(req, res, () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, false);
    assert.equal(res.code, 401);
  });

  it('fails closed (500) when JWT_SECRET is not set', async () => {
    delete process.env.JWT_SECRET;
    const req = { headers: { authorization: 'Bearer any.fake.token' } };
    const res = mockRes();
    let nextCalled = false;
    await protect(req, res, () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, false);
    assert.equal(res.code, 500);
    assert.match(res.payload.message, /not configured/i);
  });

  it('blocks PAYROLL_USER and EMPLOYEE from HR/ADMIN user management routes', () => {
    const guard = authorize('ADMIN', 'HR_MANAGER');
    for (const role of ['EMPLOYEE', 'PAYROLL_USER', 'HR_PAYROLL_MANAGER']) {
      const res = mockRes();
      let nextCalled = false;
      guard({ user: { role } }, res, () => {
        nextCalled = true;
      });
      assert.equal(nextCalled, false);
      assert.equal(res.code, 403);
    }
    const okRes = mockRes();
    let allowed = false;
    guard({ user: { role: 'HR_MANAGER' } }, okRes, () => {
      allowed = true;
    });
    assert.equal(allowed, true);
  });

  it('blocks HR_MANAGER from escalating a user role to ADMIN (403)', async () => {
    const origFindById = User.findById;
    User.findById = async () => ({ _id: 'u1', role: 'EMPLOYEE', status: 'ACTIVE', save: async () => {} });
    try {
      const req = { params: { id: 'u1' }, body: { role: 'ADMIN' }, user: { role: 'HR_MANAGER' } };
      const res = mockRes();
      await assignUserRole(req, res, (err) => {
        throw err;
      });
      assert.equal(res.code, 403);
    } finally {
      User.findById = origFindById;
    }
  });
});
