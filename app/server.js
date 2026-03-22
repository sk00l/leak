const express = require("express");
const sqlite3 = require("sqlite3").verbose();
const session = require("express-session");
const csrf = require("csurf");
const bodyParser = require("body-parser");
const crypto = require("crypto");
const cookieParser = require("cookie-parser");

const app = express();
const PORT = process.env.PORT || 3000;

const db = new sqlite3.Database(":memory:");

db.serialize(() => {
  db.run(`CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL
  )`);

  db.run(`CREATE TABLE memos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    is_private INTEGER DEFAULT 0,
    footer TEXT,
    FOREIGN KEY(user_id) REFERENCES users(id)
  )`);

  db.run(
    `INSERT INTO users (username, password) VALUES ('${process.env.ADMIN_USERNAME}', '${process.env.ADMIN_PASSWORD}')`
  );

  db.run(
    `INSERT INTO memos (user_id, title, content, is_private) VALUES (1, 'This is a very secret memo', 'Congratulations! You found the flag: ${process.env.FLAG}', 1)`
  );
});

app.set("view engine", "ejs");
app.set("views", __dirname);

app.use((req, res, next) => {
  const nonce = crypto.randomBytes(16).toString("base64");
  res.locals.nonce = nonce;

  res.setHeader(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      "connect-src 'self'",
      "frame-src 'self'",
      "img-src * data:",
      `script-src 'self' 'nonce-${nonce}'`,
      `style-src 'self' 'nonce-${nonce}'`,
      "form-action 'self'",
      "object-src 'none'",
      "font-src 'self'",
    ].join(";")
  );

  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");

  return next();
});

app.use(cookieParser());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(
  session({
    secret: crypto.randomBytes(32).toString("hex"),
    resave: false,
    saveUninitialized: true,
    cookie: {
      httpOnly: true,
    },
  })
);

const csrfProtection = csrf({
  value: (req) => {
    return req.body.csrf_token;
  },
});

app.use(express.static(__dirname));

app.post("/register", csrfProtection, (req, res) => {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.status(400).json({ error: "Username and password required" });
  }

  db.run(
    "INSERT INTO users (username, password) VALUES (?, ?)",
    [username, password],
    function (err) {
      if (err) {
        return res.status(400).json({ error: "Username already exists" });
      }

      res.json({ message: "Registration successful", userId: this.lastID });
    }
  );
});

app.post("/login", csrfProtection, (req, res) => {
  const { username, password } = req.body;

  db.get(
    "SELECT * FROM users WHERE username = ? AND password = ?",
    [username, password],
    (err, user) => {
      if (err || !user) {
        return res.status(401).json({ error: "Invalid credentials" });
      }

      req.session.userId = user.id;
      req.session.username = user.username;

      res.json({ message: "Login successful", username: user.username });
    }
  );
});

app.get("/logout", (req, res) => {
  req.session.destroy();
  res.json({ message: "Logout successful" });
});

app.get("/user", (req, res) => {
  if (req.session.userId) {
    res.json({ userId: req.session.userId, username: req.session.username });
  } else {
    res.status(401).json({ error: "Not authenticated" });
  }
});

app.get("/memos", (req, res) => {
  const userId = req.session.userId;

  let query = `
    SELECT m.*, u.username
    FROM memos m
    JOIN users u ON m.user_id = u.id
    WHERE m.is_private = 0
  `;

  if (userId) {
    query += ` OR m.user_id = ${userId}`;
  }

  query += " ORDER BY m.id DESC";

  db.all(query, [], (err, memos) => {
    if (err) {
      return res.status(500).json({ error: "Database error" });
    }
    res.json({ memos });
  });
});

app.post("/memo", csrfProtection, (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: "Not authenticated" });
  }

  const { title, content, is_private, footer } = req.body;

  if (!title || !content) {
    return res.status(400).json({ error: "Title and content required" });
  }

  const isPrivate = is_private ? 1 : 0;

  db.run(
    "INSERT INTO memos (user_id, title, content, is_private, footer) VALUES (?, ?, ?, ?, ?)",
    [req.session.userId, title, content, isPrivate, footer || null],
    function (err) {
      if (err) {
        return res.status(500).json({ error: "Failed to create memo" });
      }

      res.json({ message: "Memo created", memoId: this.lastID });
    }
  );
});

app.post("/memo/:id", csrfProtection, (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: "Not authenticated" });
  }

  const memoId = req.params.id;
  const { title, content, is_private, footer } = req.body;

  db.get(
    "SELECT * FROM memos WHERE id = ? AND user_id = ?",
    [memoId, req.session.userId],
    (err, memo) => {
      if (err || !memo) {
        return res
          .status(404)
          .json({ error: "Memo not found or unauthorized" });
      }

      const updates = [];
      const values = [];

      if (title !== undefined) {
        updates.push("title = ?");
        values.push(title);
      }

      if (content !== undefined) {
        updates.push("content = ?");
        values.push(content);
      }

      if (is_private !== undefined) {
        updates.push("is_private = ?");
        const isPrivateValue =
          is_private === true || is_private === 1 || is_private === "1" ? 1 : 0;
        values.push(isPrivateValue);
      }

      if (footer !== undefined) {
        updates.push("footer = ?");
        values.push(footer);
      }

      if (updates.length === 0) {
        return res.json({ message: "No changes to update" });
      }

      values.push(memoId);

      const query = `UPDATE memos SET ${updates.join(", ")} WHERE id = ?`;

      db.run(query, values, (err) => {
        if (err) {
          return res.status(500).json({ error: "Failed to update memo" });
        }

        res.json({ message: "Memo updated" });
      });
    }
  );
});

app.get("/", csrfProtection, (req, res) => {
  if (!req.session.userId) {
    return res.redirect("/login");
  }

  res.render("index", {
    csrfToken: req.csrfToken(),
    username: req.session.username,
    userId: req.session.userId,
  });
});

app.get("/memo/:id", csrfProtection, (req, res) => {
  const memoId = req.params.id;

  db.get(
    "SELECT m.*, u.username FROM memos m JOIN users u ON m.user_id = u.id WHERE m.id = ?",
    [memoId],
    (err, memo) => {
      if (err || !memo) {
        return res.status(404).send("Memo not found");
      }

      if (
        memo.is_private &&
        (!req.session.userId || memo.user_id !== req.session.userId)
      ) {
        return res.status(403).send("Access denied");
      }

      const canEdit = req.session.userId === memo.user_id;

      res.render("memo-detail", {
        csrfToken: req.csrfToken(),
        memo: memo,
        canEdit: canEdit,
      });
    }
  );
});

app.get("/login", csrfProtection, (req, res) => {
  if (req.session.userId) {
    return res.redirect("/");
  }

  res.render("login", { csrfToken: req.csrfToken() });
});

app.get("/signup", csrfProtection, (req, res) => {
  if (req.session.userId) {
    return res.redirect("/");
  }

  res.render("signup", { csrfToken: req.csrfToken() });
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
