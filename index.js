import express from "express";
import fs from "fs";
import bodyParser from "body-parser";
import mongoose from "mongoose";
import cors from "cors";
import dotenv from "dotenv";
import helmet from "helmet";
import morgan from "morgan";
import { notFound, errorMiddleware } from "./middleware/error.js";

import userRoutes from "./routes/user.js";
import professorRoutes from "./routes/proff.js";
import generalRoutes from "./routes/general.js";

dotenv.config();
const app = express();
app.use(express.json());
app.use(helmet());
app.use(helmet.crossOriginResourcePolicy({ policy: "cross-origin" }));
app.use(morgan("common"));
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: false }));
app.use(cors());

app.get("/health", (req, res) => {
  res.status(200).json({
    status: "ok",
    dbReadyState: mongoose.connection.readyState,
  });
});

// The order of these routes are important
app.use("/users", userRoutes);
app.use("/professor", professorRoutes);
app.use("/general", generalRoutes);
app.use(notFound);
app.use(errorMiddleware);

const PORT = process.env.PORT || 5001;
const DB_URL = process.env.MONGO_URL || process.env.DOCUMENTDB_URL;

if (!DB_URL) {
  console.error("Missing MONGO_URL (or DOCUMENTDB_URL) in environment variables.");
  process.exit(1);
}

/**
 * Build Mongoose connection options compatible with both local MongoDB
 * and AWS DocumentDB (which disables retryable writes and defaults to TLS).
 */
const buildDbOptions = () => {
  const options = {
    retryWrites: false,
    serverSelectionTimeoutMS: 10000,
  };

  const caFile = process.env.DOCDB_CA_FILE;
  if (caFile) {
    if (!fs.existsSync(caFile)) {
      throw new Error(`DocumentDB CA file not found at: ${caFile}`);
    }
    options.tls = true;
    options.tlsCAFile = caFile;
  }

  // AWS DocumentDB only supports SCRAM-SHA-1 (MongoDB driver v6 defaults to SCRAM-SHA-256)
  if ((caFile || DB_URL.includes("docdb.amazonaws.com")) && !DB_URL.includes("authMechanism=")) {
    options.authMechanism = "SCRAM-SHA-1";
  }

  if (process.env.DOCDB_TLS_ALLOW_INVALID_HOSTNAMES === "true") {
    options.tlsAllowInvalidHostnames = true;
  }

  return options;
};

mongoose
  .connect(DB_URL, buildDbOptions())
  .then(() => {
    console.log("Connected to database successfully");
    app.listen(PORT, "0.0.0.0", () => console.log(`Server Port: ${PORT}`));
  })
  .catch((error) => {
    console.error(`${error} did not connect`);
    process.exit(1);
  });
