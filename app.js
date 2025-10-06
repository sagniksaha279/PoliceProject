const express = require("express");
const path = require("path");
const fs = require("fs");
const multer = require("multer");
const http = require("http");
const { Server } = require("socket.io");
const mysql = require("mysql2");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const port = 3000;

// ✅ MySQL Connection
const db = mysql.createConnection({
  host: "localhost",
  user: "root",
  password: "1234",
  database: "club_reports",
});

db.connect(err => {
  if (err) throw err;
  console.log("✅ Connected to MySQL");
});

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "public")));
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

// Ensure upload directories exist
const uploadDirs = [
  path.join(__dirname, "public/uploads"),
  path.join(__dirname, "public/uploads/videos"),
  path.join(__dirname, "public/uploads/photos"),
];

uploadDirs.forEach((dir) => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

// Multer storage
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = file.mimetype.startsWith("video")
        ? "public/uploads/videos"
        : "public/uploads/photos";
      cb(null, dir);
    },
    filename: (req, file, cb) => cb(null, Date.now() + "-" + file.originalname),
  }),
  limits: { fileSize: 50 * 1024 * 1024 }, // 50 MB limit for larger videos
});

// ----- Routes -----

// Home redirect
app.get("/", (req, res) => res.redirect("/club"));

// Club form
app.get("/club", (req, res) => {
  res.render("clubRegister", { error: null, success: null });
});

// Police dashboard
app.get("/police", (req, res) => {
  const sql = "SELECT * FROM reports ORDER BY createdAt DESC";
  db.query(sql, (err, results) => {
    if (err) throw err;
    res.render("policeRegister", { reports: results });
  });
});

// Upload report
app.post("/club/upload", (req, res) => {
  upload.fields([
    { name: "video", maxCount: 1 },
    { name: "photo", maxCount: 5 },
  ])(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      const msg = err.code === "LIMIT_FILE_SIZE"
        ? "File too large! Please upload videos under 50MB."
        : "Upload error: " + err.message;
      return res.render("clubRegister", { error: msg, success: null });
    } else if (err) {
      return res.render("clubRegister", { error: "Server error: " + err.message, success: null });
    }

    const { clubName, incident, description, address, lat, lng } = req.body;
    const video = req.files.video ? req.files.video[0].filename : null;
    const photos = req.files.photo ? req.files.photo.map(f => f.filename).join(",") : null;

    const sql = `INSERT INTO reports 
      (club_name, incident_type, description, video, photos, address, latitude, longitude) 
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;

    db.query(sql, [clubName, incident, description, video, photos, address, lat, lng], (dbErr) => {
      if (dbErr) {
        console.log("❌ DB Error:", dbErr);
        return res.render("clubRegister", { error: "Database error.", success: null });
      }

      // Emit live update to police dashboard
      io.emit("newReport", { clubName, incident, description, video, photos, address, lat, lng });

      res.render("clubRegister", { success: "Report uploaded successfully and sent to police dashboard.", error: null });
    });
  });
});

// Delete report
app.delete("/report/:id", (req, res) => {
  const sql = "DELETE FROM reports WHERE id = ?";
  db.query(sql, [req.params.id], (err) => {
    if (err) throw err;
    io.emit("deleteReport", req.params.id);
    res.sendStatus(200);
  });
});

// Socket.io
io.on("connection", (socket) => {
  console.log("Police dashboard connected");
});

server.listen(port, () => console.log(`🚓 Server running on http://localhost:${port}`));
