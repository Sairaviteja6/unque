# UnQue 2.0 — College Appointment Backend (AWS EC2 + DocumentDB)

Backend REST API for a college appointment system allowing professors to publish/update/cancel availability & bookings, and students to register, log in, view slots, and book appointments.

## Key Changes Made
1. **New API — Update Free Availability Slot In-Place** (`PATCH /professor/availability/:slotId`):
   - Updates `startTime` and `endTime` on an existing `Availability` document without deleting it from the database (preserving `_id`).
   - Validates slot ownership, valid timestamps (`startTime < endTime`), that the slot has no active `"booked"` appointments, and that the new window does not overlap another slot.
2. **AWS DocumentDB Compatibility** (`index.js`):
   - Configures `retryWrites: false` (required by AWS DocumentDB).
   - Supports TLS connection using the AWS DocumentDB CA bundle via `DOCDB_CA_FILE`.
   - Binds Express to `0.0.0.0` and exposes `GET /health` for deployment verification.
3. **Bug Fixes**:
   - Fixed `middleware/error.js` so `HttpError.code` (400, 402, 403, 404, 422) is returned as the HTTP status code instead of `200`.
   - Fixed `controllers/proff.js` cancellation status from `"canceled"` to `"cancelled"` to match the `Appointment` Mongoose enum.
   - Fixed `models/user.js` stray syntax character and `package.json` `"start"` / `"dev"` scripts.
   - Normalized UTC date formatting in `controllers/general.js` and included slot `_id` + ISO timestamps in `GET /general/professor/:professorId/availability`.

## API Endpoints

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/health` | Public | Server & DB readiness check |
| `POST` | `/users/register` | Public | Register student or professor |
| `POST` | `/users/login` | Public | Login and receive JWT |
| `GET` | `/users/profile/:id` | Public | Get user profile (without password) |
| `POST` | `/professor/availability` | Professor | Add a new availability slot |
| `PATCH` | `/professor/availability/:slotId` | Professor | **[NEW]** Update an existing free slot timing in-place |
| `PATCH` | `/professor/cancel-appointments/:studentId` | Professor | Cancel booked appointments for a student |
| `GET` | `/general/professor/:professorId/availability` | Authenticated | View a professor's available slots |
| `POST` | `/general/book` | Authenticated | Book an appointment at time `T` |
| `GET` | `/general/appointments` | Authenticated | View student's pending (`booked`) appointments |

---

## Deploying to AWS EC2 + AWS DocumentDB

### 1. Create AWS DocumentDB Cluster (Free Trial)
1. Open **AWS Console → Amazon DocumentDB → Clusters → Create**.
2. Choose **Instance-based cluster**, select `db.t3.medium` (1 instance for free trial/dev), set master username/password.
3. Under **Network settings**, place it in your **default VPC** and attach a Security Group (e.g., `docdb-sg`).
4. Note the **Cluster Endpoint** (e.g., `unque-docdb.cluster-xxxx.us-east-1.docdb.amazonaws.com`).

### 2. Launch AWS EC2 Instance (Free Tier)
1. Open **AWS Console → EC2 → Launch instance**.
2. Choose **Amazon Linux 2023** (or Ubuntu 22.04/24.04) and `t2.micro` / `t3.micro`, in the **same VPC** as DocumentDB.
3. Create/select a Security Group (`ec2-api-sg`) with inbound rules:
   - `SSH (22)` from your IP
   - `Custom TCP (5001)` from `0.0.0.0/0` (for Postman access)
4. Edit `docdb-sg` inbound rules:
   - Allow `Custom TCP (27017)` with source = `ec2-api-sg` (so only your EC2 instance can reach DocumentDB).

### 3. Deploy Code on EC2
SSH into EC2 and run:
```bash
git clone <YOUR_GITHUB_REPO_URL>
cd UnQue-2.0
bash scripts/setup-ec2.sh
```
Edit `.env` (place your own secrets/keys here — never commit `.env` or `.pem` files to GitHub):
```env
PORT=5001
JWT_SECRET=<PLACE_YOUR_JWT_SECRET_HERE>
MONGO_URL=mongodb://<PLACE_DB_USER>:<PLACE_DB_PASSWORD>@<PLACE_DOCDB_CLUSTER_ENDPOINT>:27017/unque?tls=true&replicaSet=rs0&readPreference=secondaryPreferred&retryWrites=false&authMechanism=SCRAM-SHA-1
DOCDB_CA_FILE=./global-bundle.pem
```
> If you use AWS CLI on your machine or EC2, configure your AWS access keys locally (`aws configure`) — do not hardcode `AWS_ACCESS_KEY_ID` or `AWS_SECRET_ACCESS_KEY` in the repository.
Start the API with PM2:
```bash
pm2 start index.js --name unque-api
pm2 logs unque-api
```
Verify:
```bash
curl http://localhost:5001/health
```

### 4. Inspect Live Data in DocumentDB (for Demo Video)
Install `mongosh` on EC2 and connect to DocumentDB:
```bash
mongosh "mongodb://<db_user>:<db_pass>@<docdb-cluster-endpoint>:27017/unque?tls=true&replicaSet=rs0&readPreference=secondaryPreferred&retryWrites=false" --tlsCAFile ./global-bundle.pem
```
Inside `mongosh`:
```js
show collections
db.users.find({}, { password: 0 }).pretty()
db.availabilities.find().pretty()
db.appointments.find().pretty()
```

### 5. Run the Postman Flow
Import `postman_collection.json` into Postman, set collection variable `baseUrl` to `http://<EC2_PUBLIC_IP>:5001`, and execute requests `1a` through `10` in order.
