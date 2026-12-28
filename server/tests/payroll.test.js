process.env.NODE_ENV = 'test';
process.env.PORT = process.env.PORT || '0';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/peoplepay360_audit_test';
process.env.JWT_SECRET = 'peoplepay360-isolated-test-jwt-secret-key';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../server');
const User = require('../models/User');
const Department = require('../models/Department');
const JobPosition = require('../models/JobPosition');
const WorkingSchedule = require('../models/WorkingSchedule');
const SalaryRule = require('../models/SalaryRule');
const SalaryStructure = require('../models/SalaryStructure');
const Employee = require('../models/Employee');
const Contract = require('../models/Contract');

const TEST_FIXTURES = {
  adminPwd: 'TestAdminPass!901',
  hrPwd: 'TestHrPass!902',
  payrollPwd: 'TestPayrollPass!903',
  empPwd: 'TestEmpPass!904',
};

describe('PeoplePay360 Isolated DB Auth, RBAC & Payroll Integration Tests', () => {
  let adminToken;
  let hrToken;
  let payrollToken;
  let empToken;
  let employeeId;
  let employeeUserId;
  let salaryStructureId;
  let createdPayrunId;
  let createdPayslipId;

  before(async () => {
    if (mongoose.connection.readyState !== 1) {
      await new Promise((resolve, reject) => {
        mongoose.connection.once('connected', resolve);
        mongoose.connection.once('error', reject);
      });
    }

    if (mongoose.connection.name !== 'peoplepay360_audit_test') {
      throw new Error(`Refusing to run test seed against non-test DB: ${mongoose.connection.name}`);
    }

    await mongoose.connection.dropDatabase();

    const dept = await Department.create({
      name: 'Engineering Audit',
      code: 'ENG_AUD',
    });

    const jobPos = await JobPosition.create({
      title: 'Software Engineer',
      department: dept._id,
    });

    const schedule = await WorkingSchedule.create({
      name: 'Standard 40h Schedule',
      weeklyHours: 40,
      days: [
        { day: 'Monday', startTime: '09:00', endTime: '17:00', breakHours: 0, isWorkingDay: true },
        { day: 'Tuesday', startTime: '09:00', endTime: '17:00', breakHours: 0, isWorkingDay: true },
        { day: 'Wednesday', startTime: '09:00', endTime: '17:00', breakHours: 0, isWorkingDay: true },
        { day: 'Thursday', startTime: '09:00', endTime: '17:00', breakHours: 0, isWorkingDay: true },
        { day: 'Friday', startTime: '09:00', endTime: '17:00', breakHours: 0, isWorkingDay: true },
      ],
    });

    const ruleBasic = await SalaryRule.create({
      name: 'Basic Salary',
      code: 'BASIC',
      category: 'BASIC',
      sequence: 1,
      type: 'PERCENTAGE',
      percentage: 60,
      percentageBaseCode: 'WAGE',
    });
    const ruleHRA = await SalaryRule.create({
      name: 'House Rent Allowance',
      code: 'HRA',
      category: 'ALLOWANCE',
      sequence: 2,
      type: 'PERCENTAGE',
      percentage: 20,
      percentageBaseCode: 'BASIC',
    });
    const ruleMeal = await SalaryRule.create({
      name: 'Meal Allowance',
      code: 'MEAL_ALLOWANCE',
      category: 'ALLOWANCE',
      sequence: 3,
      type: 'FIXED',
      amount: 2500,
    });
    const ruleGross = await SalaryRule.create({
      name: 'Gross Salary',
      code: 'GROSS',
      category: 'GROSS',
      sequence: 4,
      type: 'FORMULA',
      formula: 'BASIC + HRA + MEAL_ALLOWANCE',
    });
    const rulePF = await SalaryRule.create({
      name: 'Provident Fund',
      code: 'PF',
      category: 'DEDUCTION',
      sequence: 5,
      type: 'PERCENTAGE',
      percentage: 12,
      percentageBaseCode: 'BASIC',
    });
    const ruleUnpaid = await SalaryRule.create({
      name: 'Unpaid Deduction',
      code: 'UNPAID_DEDUCTION',
      category: 'DEDUCTION',
      sequence: 6,
      type: 'FORMULA',
      formula: 'UNPAID_DAYS * (BASIC / 30)',
    });
    const ruleNet = await SalaryRule.create({
      name: 'Net Salary',
      code: 'NET',
      category: 'NET',
      sequence: 7,
      type: 'FORMULA',
      formula: 'GROSS - PF - UNPAID_DEDUCTION',
    });

    const structure = await SalaryStructure.create({
      name: 'Audit Test Structure 2026',
      code: 'AUDIT_SAL_2026',
      description: 'Isolated test statutory salary structure',
      rules: [
        ruleBasic._id,
        ruleHRA._id,
        ruleMeal._id,
        ruleGross._id,
        rulePF._id,
        ruleUnpaid._id,
        ruleNet._id,
      ],
    });
    salaryStructureId = structure._id.toString();

    const employee = await Employee.create({
      employeeId: 'EMP-AUD-001',
      firstName: 'Arav',
      lastName: 'Mehta',
      email: 'arav.audit@peoplepay360.local',
      department: dept._id,
      jobPosition: jobPos._id,
      workingSchedule: schedule._id,
      status: 'ACTIVE',
      bankDetails: {
        accountNumber: '1234567890',
        bankName: 'Test Bank',
        ifscCode: 'TEST0001',
      },
    });
    employeeId = employee._id.toString();

    await Contract.create({
      employee: employee._id,
      contractName: 'Arav Running Contract 2026',
      startDate: new Date('2026-04-01'),
      endDate: new Date('2026-12-31'),
      wage: 50000,
      salaryStructure: structure._id,
      workingSchedule: schedule._id,
      status: 'RUNNING',
    });

    await User.create({
      email: 'admin.audit@peoplepay360.local',
      password: TEST_FIXTURES.adminPwd,
      role: 'ADMIN',
      status: 'ACTIVE',
    });
    await User.create({
      email: 'hr.audit@peoplepay360.local',
      password: TEST_FIXTURES.hrPwd,
      role: 'HR_MANAGER',
      status: 'ACTIVE',
    });
    await User.create({
      email: 'payroll.audit@peoplepay360.local',
      password: TEST_FIXTURES.payrollPwd,
      role: 'PAYROLL_USER',
      status: 'ACTIVE',
    });
    const empUser = await User.create({
      email: 'arav.audit@peoplepay360.local',
      password: TEST_FIXTURES.empPwd,
      role: 'EMPLOYEE',
      employee: employee._id,
      status: 'ACTIVE',
    });
    employeeUserId = empUser._id.toString();

    const loginRole = async (email, password) => {
      const res = await request(app).post('/api/auth/login').send({ email, password });
      assert.equal(res.statusCode, 200);
      assert.equal(res.body.success, true);
      assert.equal(res.body.user.password, undefined);
      return res.body.token;
    };

    adminToken = await loginRole('admin.audit@peoplepay360.local', TEST_FIXTURES.adminPwd);
    hrToken = await loginRole('hr.audit@peoplepay360.local', TEST_FIXTURES.hrPwd);
    payrollToken = await loginRole('payroll.audit@peoplepay360.local', TEST_FIXTURES.payrollPwd);
    empToken = await loginRole('arav.audit@peoplepay360.local', TEST_FIXTURES.empPwd);
  });

  after(async () => {
    if (mongoose.connection.readyState === 1 && mongoose.connection.name === 'peoplepay360_audit_test') {
      await mongoose.connection.dropDatabase();
    }
    await mongoose.connection.close();
  });

  it('AUTH & RBAC: Rejects unauthenticated access and enforces role boundaries', async () => {
    const unauth = await request(app).get('/api/payruns');
    assert.equal(unauth.statusCode, 401);

    const empPayrun = await request(app)
      .post('/api/payruns/preview')
      .set('Authorization', `Bearer ${empToken}`)
      .send({ periodStart: '2026-04-01', periodEnd: '2026-04-30', salaryStructure: salaryStructureId });
    assert.equal(empPayrun.statusCode, 403);

    const payrollUsers = await request(app)
      .get('/api/auth/users')
      .set('Authorization', `Bearer ${payrollToken}`);
    assert.equal(payrollUsers.statusCode, 403);

    const hrEscalate = await request(app)
      .put(`/api/auth/users/${employeeUserId}/role`)
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ role: 'ADMIN' });
    assert.equal(hrEscalate.statusCode, 403);

    const adminUsers = await request(app)
      .get('/api/auth/users')
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(adminUsers.statusCode, 200);
    assert.equal(adminUsers.body.success, true);
  });

  it('BUSINESS RULE: Reject overlapping RUNNING contract for same employee', async () => {
    const res = await request(app)
      .post('/api/contracts')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        employee: employeeId,
        contractName: 'Illegal Overlapping Contract',
        startDate: '2026-05-01',
        endDate: '2026-12-31',
        wage: 60000,
        salaryStructure: salaryStructureId,
        status: 'RUNNING',
      });

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.success, false);
    assert.match(res.body.message, /CRITICAL BUSINESS RULE VIOLATION/);
  });

  it('PAYROLL ENGINE: Preview, create DRAFT, compute, validate, mark PAID, and download PDF', async () => {
    const previewRes = await request(app)
      .post('/api/payruns/preview')
      .set('Authorization', `Bearer ${payrollToken}`)
      .send({
        periodStart: '2026-04-01',
        periodEnd: '2026-04-30',
        salaryStructure: salaryStructureId,
      });

    assert.equal(previewRes.statusCode, 200);
    assert.equal(previewRes.body.success, true);
    assert.equal(previewRes.body.previewList.length, 1);

    const createRes = await request(app)
      .post('/api/payruns')
      .set('Authorization', `Bearer ${payrollToken}`)
      .send({
        name: 'April 2026 Isolated Test Payrun',
        periodStart: '2026-04-01',
        periodEnd: '2026-04-30',
        salaryStructure: salaryStructureId,
        employeeIds: [employeeId],
      });

    assert.equal(createRes.statusCode, 201);
    assert.equal(createRes.body.success, true);
    assert.equal(createRes.body.payrun.status, 'DRAFT');
    createdPayrunId = createRes.body.payrun._id;

    const computeRes = await request(app)
      .post(`/api/payruns/${createdPayrunId}/compute`)
      .set('Authorization', `Bearer ${payrollToken}`);
    assert.equal(computeRes.statusCode, 200);
    assert.equal(computeRes.body.success, true);

    const detailsRes = await request(app)
      .get(`/api/payruns/${createdPayrunId}`)
      .set('Authorization', `Bearer ${payrollToken}`);
    assert.equal(detailsRes.statusCode, 200);
    assert.equal(detailsRes.body.success, true);
    assert.equal(detailsRes.body.payslips.length, 1);
    assert.ok(detailsRes.body.payslips[0].grossSalary > 0);
    assert.ok(detailsRes.body.payslips[0].netSalary > 0);
    createdPayslipId = detailsRes.body.payslips[0]._id;

    const validateRes = await request(app)
      .post(`/api/payruns/${createdPayrunId}/validate`)
      .set('Authorization', `Bearer ${payrollToken}`);
    assert.equal(validateRes.statusCode, 200);
    assert.equal(validateRes.body.success, true);

    const paidRes = await request(app)
      .post(`/api/payruns/${createdPayrunId}/mark-paid`)
      .set('Authorization', `Bearer ${payrollToken}`);
    assert.equal(paidRes.statusCode, 200);
    assert.equal(paidRes.body.payrun.status, 'PAID');

    const ownPayslipsRes = await request(app)
      .get('/api/payslips')
      .set('Authorization', `Bearer ${empToken}`);
    assert.equal(ownPayslipsRes.statusCode, 200);
    assert.equal(ownPayslipsRes.body.payslips.length, 1);

    const pdfRes = await request(app)
      .get(`/api/payslips/${createdPayslipId}/pdf`)
      .set('Authorization', `Bearer ${empToken}`);
    assert.equal(pdfRes.statusCode, 200);
    assert.match(pdfRes.headers['content-type'], /application\/pdf/);
  });
});
