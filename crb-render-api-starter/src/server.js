\
import express from "express";
import cors from "cors";
import pkg from "pg";
import bcrypt from "bcryptjs";

const { Pool } = pkg;

const PORT = process.env.PORT || 10000;
const DATABASE_URL = process.env.DATABASE_URL;
const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || "*";

if (!DATABASE_URL) {
  console.error("Missing DATABASE_URL");
  process.exit(1);
}

const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function migrate() {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        userId TEXT PRIMARY KEY,
        fullName TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        passwordHash TEXT NOT NULL,
        createdAt TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS bookings (
        id TEXT PRIMARY KEY,
        userId TEXT NOT NULL,
        fullName TEXT NOT NULL,
        email TEXT NOT NULL,
        topicId TEXT NOT NULL,
        topicName TEXT NOT NULL,
        subtopicName TEXT,
        examDate TEXT NOT NULL,
        examType TEXT NOT NULL,
        examiner TEXT NOT NULL,
        status TEXT NOT NULL,
        examResult TEXT,
        examScore TEXT,
        examinerNotes TEXT,
        createdAt TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        completedAt TIMESTAMPTZ
      );
    `);

    await client.query("CREATE INDEX IF NOT EXISTS idx_bookings_userId ON bookings(userId);");
    await client.query("CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings(status);");
    await client.query("CREATE INDEX IF NOT EXISTS idx_bookings_examDate ON bookings(examDate);");

    await client.query("COMMIT");
    console.log("✅ DB migrated");
  } catch (e) {
    await client.query("ROLLBACK");
    console.error("❌ Migration failed:", e);
    throw e;
  } finally {
    client.release();
  }
}

const app = express();

app.use(cors({
  origin: (origin, cb) => {
    if (!origin) return cb(null, true);
    if (FRONTEND_ORIGIN === "*" || origin === FRONTEND_ORIGIN) return cb(null, true);
    return cb(new Error("Not allowed by CORS"), false);
  },
  methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"]
}));
app.use(express.json({ limit: "1mb" }));

app.get("/", (_req, res) => res.json({ ok: true, service: "crb-exam-api" }));

// USERS
app.get("/users", async (_req, res) => {
  const { rows } = await pool.query(
    "SELECT userId, fullName, email, createdAt FROM users ORDER BY createdAt DESC"
  );
  res.json(rows);
});

app.post("/users", async (req, res) => {
  const { userId, fullName, email, password } = req.body || {};
  if (!fullName || !email || !password) {
    return res.status(400).json({ error: "Missing fields" });
  }

  const id = userId || crypto.randomUUID();
  const normalizedEmail = String(email).trim().toLowerCase();
  const name = String(fullName).trim();
  const passwordHash = await bcrypt.hash(String(password), 10);

  try {
    const { rows } = await pool.query(
      "INSERT INTO users (userId, fullName, email, passwordHash) VALUES ($1,$2,$3,$4) RETURNING userId, fullName, email, createdAt",
      [id, name, normalizedEmail, passwordHash]
    );
    res.status(201).json(rows[0]);
  } catch (e) {
    if (String(e?.message || "").includes("duplicate key")) {
      return res.status(409).json({ error: "Email already exists" });
    }
    console.error(e);
    res.status(500).json({ error: "Database error" });
  }
});

// AUTH
app.post("/auth/login", async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: "Missing fields" });

  const normalizedEmail = String(email).trim().toLowerCase();
  const { rows } = await pool.query(
    "SELECT userId, fullName, email, passwordHash FROM users WHERE email = $1 LIMIT 1",
    [normalizedEmail]
  );

  if (!rows[0]) return res.status(401).json({ error: "Invalid credentials" });

  const ok = await bcrypt.compare(String(password), rows[0].passwordhash || rows[0].passwordHash);
  if (!ok) return res.status(401).json({ error: "Invalid credentials" });

  res.json({
    userId: rows[0].userid || rows[0].userId,
    fullName: rows[0].fullname || rows[0].fullName,
    email: rows[0].email
  });
});

// BOOKINGS
app.get("/bookings", async (_req, res) => {
  const { rows } = await pool.query("SELECT * FROM bookings ORDER BY createdAt DESC");
  res.json(rows);
});

app.post("/bookings", async (req, res) => {
  const b = req.body || {};
  const required = ["userId","fullName","email","topicId","topicName","examDate","examType","examiner","status"];
  for (const k of required) {
    if (!b[k] || String(b[k]).trim() === "") return res.status(400).json({ error: `Missing ${k}` });
  }

  const id = crypto.randomUUID();
  const q = `
    INSERT INTO bookings (
      id, userId, fullName, email, topicId, topicName, subtopicName,
      examDate, examType, examiner, status, examResult, examScore, examinerNotes, completedAt
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
    RETURNING id, createdAt
  `;

  const values = [
    id,
    String(b.userId),
    String(b.fullName),
    String(b.email).toLowerCase(),
    String(b.topicId),
    String(b.topicName),
    String(b.subtopicName || ""),
    String(b.examDate),
    String(b.examType),
    String(b.examiner),
    String(b.status),
    b.examResult ? String(b.examResult) : null,
    b.examScore ? String(b.examScore) : null,
    b.examinerNotes ? String(b.examinerNotes) : null,
    b.completedAt ? new Date(String(b.completedAt)) : null
  ];

  const { rows } = await pool.query(q, values);
  res.status(201).json(rows[0]);
});

app.patch("/bookings/:id", async (req, res) => {
  const id = req.params.id;
  const { status, examResult, examScore, examinerNotes, completedAt } = req.body || {};

  const { rowCount } = await pool.query(
    `UPDATE bookings
     SET status=$1, examResult=$2, examScore=$3, examinerNotes=$4, completedAt=$5
     WHERE id=$6`,
    [
      status ?? "",
      examResult ?? "",
      examScore ?? "",
      examinerNotes ?? "",
      completedAt ? new Date(String(completedAt)) : null,
      id
    ]
  );

  if (!rowCount) return res.status(404).json({ error: "Not found" });
  res.json({ ok: true });
});

app.delete("/bookings/:id", async (req, res) => {
  const id = req.params.id;
  const { rowCount } = await pool.query("DELETE FROM bookings WHERE id=$1", [id]);
  if (!rowCount) return res.status(404).json({ error: "Not found" });
  res.json({ ok: true });
});

migrate()
  .then(() => {
    app.listen(PORT, () => console.log(`✅ API running on :${PORT}`));
  })
  .catch(() => process.exit(1));
