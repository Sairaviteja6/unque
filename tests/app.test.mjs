import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { Duplex } from "node:stream";
import express from "express";
import mongoose from "mongoose";
import userRoutes from "../routes/user.js";
import professorRoutes from "../routes/proff.js";
import generalRoutes from "../routes/general.js";
import { notFound, errorMiddleware } from "../middleware/error.js";
import { User } from "../models/user.js";
import { Availability } from "../models/availability.js";
import { Appointment } from "../models/appointment.js";

process.env.JWT_SECRET = "test-secret-key";

const createTestApp = () => {
  const app = express();
  app.use(express.json());
  app.use("/users", userRoutes);
  app.use("/professor", professorRoutes);
  app.use("/general", generalRoutes);
  app.use(notFound);
  app.use(errorMiddleware);
  return app;
};

const requestJson = (app, method, path, body = null, token = null) =>
  new Promise((resolve, reject) => {
    const rawBody = body ? Buffer.from(JSON.stringify(body), "utf8") : null;
    const socket = new Duplex({
      read() {},
      write(chunk, encoding, callback) {
        callback();
      },
    });
    socket.remoteAddress = "127.0.0.1";

    const req = new http.IncomingMessage(socket);
    req.method = method;
    req.url = path;
    req.headers = {
      "content-type": "application/json",
      ...(rawBody ? { "content-length": String(rawBody.length) } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    };

    const res = new http.ServerResponse(req);
    const chunks = [];
    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);

    res.write = (chunk, ...args) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      return origWrite(chunk, ...args);
    };
    res.end = (chunk, ...args) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      const text = Buffer.concat(chunks).toString("utf8");
      try {
        resolve({ status: res.statusCode, data: text ? JSON.parse(text) : {} });
      } catch (err) {
        reject(err);
      }
      return origEnd(chunk, ...args);
    };

    app(req, res);
    if (rawBody) req.push(rawBody);
    req.push(null);
  });

test("Full 10-step assignment flow including updateAvailability in-place", async (t) => {
  const users = [];
  const availabilities = [];
  const appointments = [];

  // Mock User model
  t.mock.method(User, "findOne", async (query) => {
    return users.find((u) => u.email === query.email) || null;
  });
  t.mock.method(User, "create", async (doc) => {
    const created = { _id: new mongoose.Types.ObjectId(), ...doc };
    users.push(created);
    return created;
  });

  // Mock Availability model
  t.mock.method(Availability.prototype, "save", async function () {
    const idx = availabilities.findIndex((a) => a._id.toString() === this._id.toString());
    const plain = {
      _id: this._id,
      professorId: this.professorId,
      startTime: new Date(this.startTime),
      endTime: new Date(this.endTime),
    };
    if (idx >= 0) {
      availabilities[idx] = plain;
    } else {
      availabilities.push(plain);
    }
    return this;
  });

  const wrapSlot = (slot) => {
    if (!slot) return null;
    const doc = new Availability(slot);
    doc._id = slot._id;
    doc.isNew = false;
    return doc;
  };

  t.mock.method(Availability, "findOne", async (query) => {
    const match = availabilities.find((a) => {
      if (query._id && typeof query._id === "object" && query._id.$ne) {
        if (a._id.toString() === query._id.$ne.toString()) return false;
      } else if (query._id && a._id.toString() !== query._id.toString()) {
        return false;
      }
      if (query.professorId && a.professorId.toString() !== query.professorId.toString()) {
        return false;
      }
      if (query.startTime?.$lt && !(a.startTime < query.startTime.$lt)) return false;
      if (query.endTime?.$gt && !(a.endTime > query.endTime.$gt)) return false;
      if (query.startTime?.$lte && !(a.startTime <= query.startTime.$lte)) return false;
      if (query.endTime?.$gte && !(a.endTime >= query.endTime.$gte)) return false;
      return true;
    });
    return wrapSlot(match);
  });

  t.mock.method(Availability, "find", async (query) => {
    return availabilities.filter(
      (a) => !query.professorId || a.professorId.toString() === query.professorId.toString()
    );
  });

  // Mock Appointment model
  t.mock.method(Appointment.prototype, "save", async function () {
    const plain = {
      _id: this._id,
      studentId: this.studentId,
      professorId: this.professorId,
      time: new Date(this.time),
      status: this.status || "booked",
    };
    appointments.push(plain);
    return this;
  });

  t.mock.method(Appointment, "findOne", async (query) => {
    return (
      appointments.find((ap) => {
        if (query.professorId && ap.professorId.toString() !== query.professorId.toString()) {
          return false;
        }
        if (query.studentId && ap.studentId.toString() !== query.studentId.toString()) {
          return false;
        }
        if (query.status && ap.status !== query.status) return false;
        if (query.time instanceof Date && ap.time.getTime() !== query.time.getTime()) return false;
        if (query.time?.$gte && ap.time < query.time.$gte) return false;
        if (query.time?.$lte && ap.time > query.time.$lte) return false;
        return true;
      }) || null
    );
  });

  t.mock.method(Appointment, "find", (query) => {
    const matches = appointments.filter((ap) => {
      if (query.studentId && ap.studentId.toString() !== query.studentId.toString()) return false;
      if (query.professorId && ap.professorId.toString() !== query.professorId.toString())
        return false;
      if (query.status && ap.status !== query.status) return false;
      return true;
    });

    const thenable = {
      populate: async () =>
        matches.map((ap) => {
          const prof = users.find((u) => u._id.toString() === ap.professorId.toString());
          return { ...ap, professorId: prof ? { _id: prof._id, name: prof.name } : null };
        }),
      then: (resolve, reject) => Promise.resolve(matches).then(resolve, reject),
    };
    return thenable;
  });

  t.mock.method(Appointment, "updateMany", async (query, update) => {
    let modified = 0;
    for (const ap of appointments) {
      const matchStudent =
        !query.studentId || ap.studentId.toString() === query.studentId.toString();
      const matchProf =
        !query.professorId || ap.professorId.toString() === query.professorId.toString();
      const matchStatus = !query.status || ap.status === query.status;
      if (matchStudent && matchProf && matchStatus) {
        Object.assign(ap, update);
        modified++;
      }
    }
    return { modifiedCount: modified };
  });

  const app = createTestApp();

  // 1. Student A1 registers & logs in
  let res = await requestJson(app, "POST", "/users/register", {
    name: "Student A1",
    email: "a1@test.edu",
    password: "secret",
    confirmPassword: "secret",
    role: "student",
  });
  assert.equal(res.status, 201);

  res = await requestJson(app, "POST", "/users/login", {
    email: "a1@test.edu",
    password: "secret",
  });
  assert.equal(res.status, 200);
  const studentA1Token = res.data.token;
  const studentA1Id = res.data.id;

  // 2. Professor P1 registers & logs in
  res = await requestJson(app, "POST", "/users/register", {
    name: "Professor P1",
    email: "p1@test.edu",
    password: "secret",
    confirmPassword: "secret",
    role: "professor",
  });
  assert.equal(res.status, 201);

  res = await requestJson(app, "POST", "/users/login", {
    email: "p1@test.edu",
    password: "secret",
  });
  assert.equal(res.status, 200);
  const profToken = res.data.token;
  const profId = res.data.id;

  // 3. Professor P1 sets two availability slots
  res = await requestJson(
    app,
    "POST",
    "/professor/availability",
    { startTime: "2026-12-01T10:00:00.000Z", endTime: "2026-12-01T12:00:00.000Z" },
    profToken
  );
  assert.equal(res.status, 201);
  const bookedSlotId = res.data.availability._id;

  res = await requestJson(
    app,
    "POST",
    "/professor/availability",
    { startTime: "2026-12-01T14:00:00.000Z", endTime: "2026-12-01T15:00:00.000Z" },
    profToken
  );
  assert.equal(res.status, 201);
  const freeSlotId = res.data.availability._id;

  // 4. Student A1 views available slots
  res = await requestJson(
    app,
    "GET",
    `/general/professor/${profId}/availability`,
    null,
    studentA1Token
  );
  assert.equal(res.status, 200);
  assert.equal(res.data.availableSlots.length, 2);

  // 5. Student A1 books T1
  res = await requestJson(
    app,
    "POST",
    "/general/book",
    { professorId: profId, time: "2026-12-01T10:30:00.000Z" },
    studentA1Token
  );
  assert.equal(res.status, 201);

  // 6. Student A2 registers & logs in
  await requestJson(app, "POST", "/users/register", {
    name: "Student A2",
    email: "a2@test.edu",
    password: "secret",
    confirmPassword: "secret",
    role: "student",
  });
  res = await requestJson(app, "POST", "/users/login", {
    email: "a2@test.edu",
    password: "secret",
  });
  const studentA2Token = res.data.token;

  // 7. Student A2 books T2
  res = await requestJson(
    app,
    "POST",
    "/general/book",
    { professorId: profId, time: "2026-12-01T11:30:00.000Z" },
    studentA2Token
  );
  assert.equal(res.status, 201);

  // 8a. Attempting to update a slot that already has booked appointments fails with 400
  res = await requestJson(
    app,
    "PATCH",
    `/professor/availability/${bookedSlotId}`,
    { startTime: "2026-12-01T09:00:00.000Z", endTime: "2026-12-01T11:00:00.000Z" },
    profToken
  );
  assert.equal(res.status, 400);

  // 8b. Professor P1 updates the FREE slot in-place (same _id, same DB count)
  const countBefore = availabilities.length;
  res = await requestJson(
    app,
    "PATCH",
    `/professor/availability/${freeSlotId}`,
    { startTime: "2026-12-01T15:00:00.000Z", endTime: "2026-12-01T16:30:00.000Z" },
    profToken
  );
  assert.equal(res.status, 200);
  assert.equal(res.data.availability._id, freeSlotId);
  assert.equal(availabilities.length, countBefore);
  assert.equal(
    new Date(res.data.availability.endTimeISO).toISOString(),
    "2026-12-01T16:30:00.000Z"
  );

  // 9. Professor P1 cancels appointment with Student A1
  res = await requestJson(
    app,
    "PATCH",
    `/professor/cancel-appointments/${studentA1Id}`,
    null,
    profToken
  );
  assert.equal(res.status, 200);

  // 10. Student A1 checks appointments and has none pending (404)
  res = await requestJson(app, "GET", "/general/appointments", null, studentA1Token);
  assert.equal(res.status, 404);
  assert.equal(res.data.message, "You have no pending appointments");
});
