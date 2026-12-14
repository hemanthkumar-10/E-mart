// ShopNest backend: zero-dependency Node.js server (static files + JSON REST API)
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const PRODUCTS = require("./products");

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, "public");
const DB_FILE = path.join(__dirname, "db.json");

/* ---------- tiny JSON "database" ---------- */
let db = { users: [], sessions: {}, carts: {}, orders: [] };
if (fs.existsSync(DB_FILE)) {
  try { db = { ...db, ...JSON.parse(fs.readFileSync(DB_FILE, "utf8")) }; } catch { /* start fresh */ }
}
const save = () => fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));

/* ---------- helpers ---------- */
const MIME = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8", ".json": "application/json",
  ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".ico": "image/x-icon"
};

function send(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", c => { raw += c; if (raw.length > 1e6) { req.destroy(); reject(new Error("Body too large")); } });
    req.on("end", () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch { reject(new Error("Invalid JSON")); } });
    req.on("error", reject);
  });
}

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return { salt, hash };
}

function getUser(req) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || "");
  const userId = m && db.sessions[m[1]];
  return userId ? db.users.find(u => u.id === userId) : null;
}

// Logged-in users have a cart keyed by user id; guests by a client-generated id.
function cartKey(req, user) {
  if (user) return "user:" + user.id;
  const gid = String(req.headers["x-guest-id"] || "").replace(/[^\w-]/g, "").slice(0, 64);
  return gid ? "guest:" + gid : null;
}

function cartView(key) {
  const items = (db.carts[key] || []).map(i => {
    const p = PRODUCTS.find(p => p.id === i.productId);
    return p ? { product: p, qty: i.qty, lineTotal: p.price * i.qty } : null;
  }).filter(Boolean);
  const subtotal = items.reduce((s, i) => s + i.lineTotal, 0);
  const shipping = subtotal === 0 || subtotal >= 499 ? 0 : 49;
  return { items, count: items.reduce((s, i) => s + i.qty, 0), subtotal, shipping, total: subtotal + shipping };
}

const publicUser = u => ({ id: u.id, name: u.name, email: u.email });
const clampQty = (q, stock) => Math.max(1, Math.min(Number(q) || 1, stock, 10));

/* ---------- API routes ---------- */
async function handleApi(req, res, url) {
  const { pathname, searchParams } = url;
  const method = req.method;
  const user = getUser(req);

  // Products
  if (method === "GET" && pathname === "/api/products") {
    const q = (searchParams.get("q") || "").toLowerCase().trim();
    const category = searchParams.get("category");
    const sort = searchParams.get("sort");
    let list = PRODUCTS.filter(p =>
      (!category || category === "All" || p.category === category) &&
      (!q || p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q) || p.description.toLowerCase().includes(q)));
    if (sort === "price-asc") list.sort((a, b) => a.price - b.price);
    else if (sort === "price-desc") list.sort((a, b) => b.price - a.price);
    else if (sort === "rating") list.sort((a, b) => b.rating - a.rating);
    return send(res, 200, list);
  }
  if (method === "GET" && pathname === "/api/categories") {
    return send(res, 200, ["All", ...new Set(PRODUCTS.map(p => p.category))]);
  }
  let m = /^\/api\/products\/(\d+)$/.exec(pathname);
  if (method === "GET" && m) {
    const p = PRODUCTS.find(p => p.id === Number(m[1]));
    return p ? send(res, 200, p) : send(res, 404, { error: "Product not found" });
  }

  // Auth
  if (method === "POST" && pathname === "/api/auth/register") {
    const { name, email, password } = await readBody(req);
    if (!name || !email || !password) return send(res, 400, { error: "Name, email and password are required" });
    if (!/^\S+@\S+\.\S+$/.test(email)) return send(res, 400, { error: "Enter a valid email" });
    if (password.length < 6) return send(res, 400, { error: "Password must be at least 6 characters" });
    if (db.users.some(u => u.email.toLowerCase() === email.toLowerCase())) return send(res, 409, { error: "Email already registered" });
    const { salt, hash } = hashPassword(password);
    const newUser = { id: crypto.randomUUID(), name: name.trim(), email: email.trim(), salt, hash };
    db.users.push(newUser);
    const token = crypto.randomBytes(24).toString("hex");
    db.sessions[token] = newUser.id;
    mergeGuestCart(req, newUser);
    save();
    return send(res, 201, { token, user: publicUser(newUser) });
  }
  if (method === "POST" && pathname === "/api/auth/login") {
    const { email, password } = await readBody(req);
    const u = db.users.find(u => u.email.toLowerCase() === String(email || "").toLowerCase());
    if (!u) return send(res, 401, { error: "Invalid email or password" });
    const { hash } = hashPassword(String(password || ""), u.salt);
    if (!crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(u.hash))) return send(res, 401, { error: "Invalid email or password" });
    const token = crypto.randomBytes(24).toString("hex");
    db.sessions[token] = u.id;
    mergeGuestCart(req, u);
    save();
    return send(res, 200, { token, user: publicUser(u) });
  }
  if (method === "GET" && pathname === "/api/auth/me") {
    return user ? send(res, 200, { user: publicUser(user) }) : send(res, 401, { error: "Not logged in" });
  }
  if (method === "POST" && pathname === "/api/auth/logout") {
    const t = (req.headers.authorization || "").replace("Bearer ", "");
    delete db.sessions[t]; save();
    return send(res, 200, { ok: true });
  }

  // Cart
  if (pathname.startsWith("/api/cart")) {
    const key = cartKey(req, user);
    if (!key) return send(res, 400, { error: "Missing cart identity" });
    db.carts[key] = db.carts[key] || [];
    const cart = db.carts[key];

    if (method === "GET" && pathname === "/api/cart") return send(res, 200, cartView(key));

    if (method === "POST" && pathname === "/api/cart") {
      const { productId, qty = 1 } = await readBody(req);
      const p = PRODUCTS.find(p => p.id === Number(productId));
      if (!p) return send(res, 404, { error: "Product not found" });
      const line = cart.find(i => i.productId === p.id);
      if (line) line.qty = clampQty(line.qty + Number(qty), p.stock);
      else cart.push({ productId: p.id, qty: clampQty(qty, p.stock) });
      save();
      return send(res, 200, cartView(key));
    }
    m = /^\/api\/cart\/(\d+)$/.exec(pathname);
    if (m && method === "PUT") {
      const { qty } = await readBody(req);
      const line = cart.find(i => i.productId === Number(m[1]));
      const p = PRODUCTS.find(p => p.id === Number(m[1]));
      if (!line || !p) return send(res, 404, { error: "Item not in cart" });
      line.qty = clampQty(qty, p.stock);
      save();
      return send(res, 200, cartView(key));
    }
    if (m && method === "DELETE") {
      db.carts[key] = cart.filter(i => i.productId !== Number(m[1]));
      save();
      return send(res, 200, cartView(key));
    }
  }

  // Orders (login required)
  if (pathname === "/api/orders") {
    if (!user) return send(res, 401, { error: "Please log in to continue" });
    if (method === "GET") {
      return send(res, 200, db.orders.filter(o => o.userId === user.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
    }
    if (method === "POST") {
      const { address, payment } = await readBody(req);
      const required = ["fullName", "phone", "line1", "city", "state", "pincode"];
      if (!address || required.some(f => !String(address[f] || "").trim())) return send(res, 400, { error: "Please fill in all address fields" });
      if (!/^\d{6}$/.test(address.pincode)) return send(res, 400, { error: "Pincode must be 6 digits" });
      const key = "user:" + user.id;
      const view = cartView(key);
      if (!view.items.length) return send(res, 400, { error: "Your cart is empty" });
      const order = {
        id: "SN-" + Date.now().toString(36).toUpperCase(),
        userId: user.id,
        items: view.items.map(i => ({ productId: i.product.id, name: i.product.name, emoji: i.product.emoji, price: i.product.price, qty: i.qty })),
        subtotal: view.subtotal, shipping: view.shipping, total: view.total,
        address, payment: payment === "online" ? "Online (demo)" : "Cash on Delivery",
        status: "Placed", createdAt: new Date().toISOString()
      };
      db.orders.push(order);
      db.carts[key] = [];
      save();
      return send(res, 201, order);
    }
  }

  return send(res, 404, { error: "Unknown API route" });
}

// Move items from the guest cart into the user's cart after login/signup.
function mergeGuestCart(req, user) {
  const gid = cartKey(req, null);
  if (!gid || !db.carts[gid]) return;
  const ukey = "user:" + user.id;
  db.carts[ukey] = db.carts[ukey] || [];
  for (const g of db.carts[gid]) {
    const p = PRODUCTS.find(p => p.id === g.productId);
    const existing = db.carts[ukey].find(i => i.productId === g.productId);
    if (existing) existing.qty = clampQty(existing.qty + g.qty, p.stock);
    else db.carts[ukey].push({ ...g });
  }
  delete db.carts[gid];
}

/* ---------- static files ---------- */
function serveStatic(req, res, pathname) {
  const rel = pathname === "/" ? "/index.html" : pathname;
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end("Forbidden"); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end("Not found"); }
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" });
    res.end(data);
  });
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  try {
    if (url.pathname.startsWith("/api/")) await handleApi(req, res, url);
    else serveStatic(req, res, url.pathname);
  } catch (e) {
    send(res, 400, { error: e.message || "Bad request" });
  }
}).listen(PORT, () => console.log(`ShopNest running at http://localhost:${PORT}`));
