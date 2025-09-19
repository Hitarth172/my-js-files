// server.js
require('dotenv').config();

const express = require("express");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const pool = require("./db"); // connect db.js

const app = express();
const PORT = process.env.PORT || 3000;

// =============== Storage setup for uploads ===============
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, "uploads/");
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || ".mp4";
    cb(null, Date.now() + ext);
  },
});

const upload = multer({
  storage,
  fileFilter: (req, file, cb) => {
    const allowed = [".mp4", ".mov", ".avi", ".webm"];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowed.includes(ext)) cb(null, true);
    else cb(new Error("Only video files are allowed (.mp4, .mov, .avi, .webm)"));
  },
});

// =============== Middleware ===============
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static("public")); // serve frontend
app.use("/uploads", express.static(path.join(__dirname, "uploads"))); // serve uploaded files

// =============== Ensure uploads folder exists ===============
if (!fs.existsSync("uploads")) fs.mkdirSync("uploads");

// =============== Default route ===============
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "login.html"));
});

// =============== Handle login ===============
app.post("/login", (req, res) => {
  const { name, email } = req.body;
  if (!name || !email) return res.json({ success: false, message: "Name and Email required" });
  const user = { name, email };
  res.json({ success: true, user });
});

// =============== Upload route (NEW updated version) ===============
app.post("/upload/:sport", upload.single("video"), async (req, res) => {
  try {
    const sport = req.params.sport;
    const file = req.file;
    const user = req.body.user ? JSON.parse(req.body.user) : null;

    if (!file) return res.status(400).json({ success: false, message: "No video uploaded" });

    // detect metric
    let metricName = null, metricValue = null, metricUnit = null;
    if (req.body.estimated_speed) {
      metricName = "speed";
      metricValue = parseFloat(req.body.estimated_speed);
      metricUnit = req.body.speed_unit || "m/s";
    } else if (req.body.estimated_distance) {
      metricName = "distance";
      metricValue = parseFloat(req.body.estimated_distance);
      metricUnit = req.body.distance_unit || "m";
    } else if (req.body.estimated_height) {
      metricName = "height";
      metricValue = parseFloat(req.body.estimated_height);
      metricUnit = req.body.height_unit || "m";
    }

    const filepath = path.join("uploads", file.filename);

    // create/find user
    let userId = null;
    if (user && user.email) {
      await pool.query(
        `INSERT INTO users (name,email) VALUES (?,?) 
         ON DUPLICATE KEY UPDATE name = VALUES(name)`,
        [user.name || null, user.email]
      );
      const [rows] = await pool.query(`SELECT id FROM users WHERE email = ? LIMIT 1`, [user.email]);
      if (rows && rows[0]) userId = rows[0].id;
    }

    // insert upload
    await pool.query(
      `INSERT INTO uploads 
       (user_id, user_name, user_email, sport, filename, filepath, metric_name, metric_value, metric_unit)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [userId, user?.name || null, user?.email || null, sport, file.filename, filepath, metricName, metricValue, metricUnit]
    );

    res.json({ success: true, message: "Uploaded and saved in MySQL" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// =============== API: list uploads for a user ===============
app.post('/api/uploads', async (req, res) => {
  try {
    const email = req.body.email;
    if (!email) return res.status(400).json({ success:false, message:'email required' });

    const [rows] = await pool.query(
      `SELECT id, sport, filename, filepath, metric_name, metric_value, metric_unit, created_at
       FROM uploads WHERE user_email = ? ORDER BY created_at DESC`,
      [email]
    );
    res.json({ success:true, uploads: rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success:false, message: err.message });
  }
});

// =============== API: delete upload ===============
app.post('/api/delete-upload', async (req, res) => {
  try {
    const { id, email } = req.body;
    if (!id || !email) return res.status(400).json({ success:false, message:'id & email required' });

    const [rows] = await pool.query(`SELECT filename, filepath, user_email FROM uploads WHERE id = ?`, [id]);
    if (!rows.length) return res.json({ success:false, message:'not found' });
    const row = rows[0];
    if (row.user_email !== email) return res.status(403).json({ success:false, message:'forbidden' });

    const filePath = path.join(__dirname, row.filepath || `uploads/${row.filename}`);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);

    await pool.query(`DELETE FROM uploads WHERE id = ?`, [id]);
    res.json({ success:true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success:false, message: err.message });
  }
});

// =============== Start server ===============
app.listen(PORT, () => {
  console.log(` Server running at http://localhost:${PORT}`);
});
