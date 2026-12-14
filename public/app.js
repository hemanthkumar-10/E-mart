/* ShopNest frontend – talks to the Node.js backend through fetch() */
const $ = (sel, root = document) => root.querySelector(sel);
const app = $("#app");

/* ---------- state ---------- */
const state = {
  token: localStorage.getItem("sn_token") || null,
  user: JSON.parse(localStorage.getItem("sn_user") || "null"),
  guestId: localStorage.getItem("sn_guest") || (() => {
    const id = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()).replace(/[^\w-]/g, "");
    localStorage.setItem("sn_guest", id);
    return id;
  })(),
  categories: ["All"],
  filters: { q: "", category: "All", sort: "" },
  cart: { items: [], count: 0, subtotal: 0, shipping: 0, total: 0 }
};

/* ---------- API helper ---------- */
async function api(path, { method = "GET", body } = {}) {
  const headers = { "Content-Type": "application/json", "X-Guest-Id": state.guestId };
  if (state.token) headers.Authorization = "Bearer " + state.token;
  const res = await fetch("/api" + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || "Something went wrong");
    err.status = res.status;
    throw err;
  }
  return data;
}

/* ---------- utils ---------- */
const money = n => "₹" + Number(n).toLocaleString("en-IN");
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const stars = r => "★".repeat(Math.round(r)) + "☆".repeat(5 - Math.round(r));
const off = p => Math.round((1 - p.price / p.mrp) * 100);

let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2200);
}

/* ---------- header ---------- */
function renderHeader() {
  const link = $("#accountLink");
  link.textContent = state.user ? `Hi, ${state.user.name.split(" ")[0]} · Sign out` : "Sign in";
  $("#cartCount").textContent = state.cart.count;
  const sel = $("#searchCategory");
  sel.innerHTML = state.categories.map(c => `<option ${c === state.filters.category ? "selected" : ""}>${esc(c)}</option>`).join("");
}

async function refreshCart() {
  try { state.cart = await api("/cart"); } catch { /* ignore */ }
  renderHeader();
}

/* ---------- views ---------- */
function productCard(p) {
  return `
    <article class="product">
      <div class="thumb" data-go="#/product/${p.id}" aria-label="${esc(p.name)}">${p.emoji}</div>
      <div class="body">
        <h3 data-go="#/product/${p.id}">${esc(p.name)}</h3>
        <div class="rating">${stars(p.rating)} <small>${p.rating} (${p.reviews.toLocaleString("en-IN")})</small></div>
        <div class="price">${money(p.price)}<span class="mrp">${money(p.mrp)}</span><span class="off">${off(p)}% off</span></div>
        <button class="btn btn-primary" data-add="${p.id}">Add to Cart</button>
      </div>
    </article>`;
}

async function viewHome() {
  const { q, category, sort } = state.filters;
  app.innerHTML = `<p class="muted">Loading products…</p>`;
  const params = new URLSearchParams({ q, category, sort });
  const products = await api("/products?" + params);
  const heading = q ? `Results for “${esc(q)}”` : category !== "All" ? esc(category) : "Today's picks";
  app.innerHTML = `
    ${!q && category === "All" ? `<section class="hero"><h1>Everything you need, delivered.</h1><p>Free delivery on orders above ₹499 · Easy returns · Secure checkout</p></section>` : ""}
    <div class="toolbar">
      <div class="chips">${state.categories.map(c => `<button class="chip ${c === category ? "active" : ""}" data-cat="${esc(c)}">${esc(c)}</button>`).join("")}</div>
      <select class="sort" id="sortSel" aria-label="Sort by">
        <option value="">Featured</option>
        <option value="price-asc" ${sort === "price-asc" ? "selected" : ""}>Price: low to high</option>
        <option value="price-desc" ${sort === "price-desc" ? "selected" : ""}>Price: high to low</option>
        <option value="rating" ${sort === "rating" ? "selected" : ""}>Top rated</option>
      </select>
    </div>
    <h1>${heading} <small class="muted" style="font-size:.9rem">(${products.length})</small></h1>
    ${products.length ? `<div class="grid">${products.map(productCard).join("")}</div>`
      : `<div class="card empty"><div class="big-emoji">🔎</div><h2>No products found</h2><p class="muted">Try a different search or category.</p></div>`}`;
}

async function viewProduct(id) {
  let p;
  try { p = await api("/products/" + id); }
  catch { app.innerHTML = `<div class="card empty"><h2>Product not found</h2><a href="#/">Back to shop</a></div>`; return; }
  let qty = 1;
  app.innerHTML = `
    <p><a href="#/">← Back to results</a></p>
    <div class="card detail">
      <div class="big">${p.emoji}</div>
      <div>
        <h1>${esc(p.name)}</h1>
        <div class="rating">${stars(p.rating)} <small>${p.rating} · ${p.reviews.toLocaleString("en-IN")} ratings</small></div>
        <hr style="border:0;border-top:1px solid var(--line);margin:14px 0">
        <div class="price" style="font-size:1.8rem">${money(p.price)}<span class="mrp">${money(p.mrp)}</span><span class="off">${off(p)}% off</span></div>
        <p class="muted">Inclusive of all taxes. Free delivery above ₹499.</p>
        <p>${esc(p.description)}</p>
        <p class="${p.stock > 15 ? "stock-ok" : "stock-low"}">${p.stock > 15 ? "In stock" : `Only ${p.stock} left`}</p>
        <div class="qty-row">
          <div class="qty"><button id="qMinus" aria-label="Decrease">−</button><span id="qVal">1</span><button id="qPlus" aria-label="Increase">+</button></div>
          <button class="btn btn-primary" id="addBtn">Add to Cart</button>
          <button class="btn btn-dark" id="buyBtn">Buy Now</button>
        </div>
        <p class="muted">Category: ${esc(p.category)}</p>
      </div>
    </div>`;
  const max = Math.min(p.stock, 10);
  $("#qMinus").onclick = () => { qty = Math.max(1, qty - 1); $("#qVal").textContent = qty; };
  $("#qPlus").onclick = () => { qty = Math.min(max, qty + 1); $("#qVal").textContent = qty; };
  $("#addBtn").onclick = () => addToCart(p.id, qty);
  $("#buyBtn").onclick = async () => { await addToCart(p.id, qty, true); location.hash = "#/cart"; };
}

function cartLine(i) {
  const p = i.product;
  return `
    <div class="line">
      <div class="em">${p.emoji}</div>
      <div>
        <h3><a href="#/product/${p.id}">${esc(p.name)}</a></h3>
        <div class="muted">${money(p.price)} each</div>
        <div class="actions">
          <div class="qty">
            <button data-dec="${p.id}" data-qty="${i.qty}" aria-label="Decrease">−</button>
            <span>${i.qty}</span>
            <button data-inc="${p.id}" data-qty="${i.qty}" aria-label="Increase">+</button>
          </div>
          <button class="btn btn-danger" data-remove="${p.id}">Remove</button>
        </div>
      </div>
      <div class="line-total"><b>${money(i.lineTotal)}</b></div>
    </div>`;
}

function summaryBox(cart, withButton) {
  return `
    <aside class="card">
      <h2 style="margin-top:0">Order summary</h2>
      <div class="summary-row"><span>Items (${cart.count})</span><span>${money(cart.subtotal)}</span></div>
      <div class="summary-row"><span>Delivery</span><span>${cart.shipping ? money(cart.shipping) : "FREE"}</span></div>
      <div class="summary-row total"><span>Total</span><span>${money(cart.total)}</span></div>
      ${withButton ? `<button class="btn btn-primary btn-block" style="margin-top:14px" id="checkoutBtn">Proceed to Checkout</button>` : ""}
    </aside>`;
}

async function viewCart() {
  await refreshCart();
  const c = state.cart;
  if (!c.items.length) {
    app.innerHTML = `<div class="card empty"><div class="big-emoji">🛒</div><h2>Your cart is empty</h2><p class="muted">Add something you like.</p><a class="btn btn-primary" href="#/">Continue shopping</a></div>`;
    return;
  }
  app.innerHTML = `<h1>Shopping Cart</h1><div class="two-col"><section class="card">${c.items.map(cartLine).join("")}</section>${summaryBox(c, true)}</div>`;
  $("#checkoutBtn").onclick = () => { location.hash = "#/checkout"; };
}

async function viewCheckout() {
  if (!state.user) { openAuth("login", "#/checkout"); return; }
  await refreshCart();
  const c = state.cart;
  if (!c.items.length) { location.hash = "#/cart"; return; }
  app.innerHTML = `
    <h1>Checkout</h1>
    <div class="two-col">
      <form class="card" id="checkoutForm" novalidate>
        <h2 style="margin-top:0">Delivery address</h2>
        <div class="form-grid">
          <label>Full name<input name="fullName" value="${esc(state.user.name)}" autocomplete="name" required /></label>
          <label>Phone<input name="phone" inputmode="tel" autocomplete="tel" required /></label>
          <label class="full">Address<input name="line1" autocomplete="address-line1" placeholder="House no., street, area" required /></label>
          <label>City<input name="city" autocomplete="address-level2" required /></label>
          <label>State<input name="state" autocomplete="address-level1" required /></label>
          <label>Pincode<input name="pincode" inputmode="numeric" maxlength="6" autocomplete="postal-code" required /></label>
        </div>
        <h2>Payment</h2>
        <div class="radio-row">
          <label><input type="radio" name="payment" value="cod" checked /> Cash on Delivery</label>
          <label><input type="radio" name="payment" value="online" /> Online (demo)</label>
        </div>
        <p class="error" id="checkoutError" role="alert"></p>
        <button class="btn btn-primary" type="submit" id="placeBtn">Place order · ${money(c.total)}</button>
      </form>
      ${summaryBox(c, false)}
    </div>`;
  $("#checkoutForm").onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const address = Object.fromEntries(["fullName", "phone", "line1", "city", "state", "pincode"].map(k => [k, String(f.get(k) || "").trim()]));
    const btn = $("#placeBtn");
    btn.disabled = true;
    try {
      const order = await api("/orders", { method: "POST", body: { address, payment: f.get("payment") } });
      await refreshCart();
      viewOrderPlaced(order);
    } catch (err) {
      $("#checkoutError").textContent = err.message;
      btn.disabled = false;
    }
  };
}

function viewOrderPlaced(order) {
  app.innerHTML = `
    <div class="card empty">
      <div class="big-emoji">🎉</div>
      <h1>Order placed!</h1>
      <p>Thank you. Your order <b>${esc(order.id)}</b> for <b>${money(order.total)}</b> is confirmed.</p>
      <p class="muted">Delivering to ${esc(order.address.fullName)}, ${esc(order.address.city)} – ${esc(order.address.pincode)}</p>
      <a class="btn btn-primary" href="#/orders">View my orders</a>
      <a class="btn" href="#/">Keep shopping</a>
    </div>`;
}

async function viewOrders() {
  if (!state.user) { openAuth("login", "#/orders"); return; }
  const orders = await api("/orders");
  if (!orders.length) {
    app.innerHTML = `<div class="card empty"><div class="big-emoji">📦</div><h2>No orders yet</h2><a class="btn btn-primary" href="#/">Start shopping</a></div>`;
    return;
  }
  app.innerHTML = `<h1>Your Orders</h1>` + orders.map(o => `
    <section class="card order">
      <div class="order-head">
        <div>Placed on<b>${new Date(o.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</b></div>
        <div>Total<b>${money(o.total)}</b></div>
        <div>Ship to<b>${esc(o.address.fullName)}</b></div>
        <div>Payment<b>${esc(o.payment)}</b></div>
        <div style="margin-left:auto">Order # <b>${esc(o.id)}</b> <span class="status">${esc(o.status)}</span></div>
      </div>
      <div class="order-body">
        ${o.items.map(i => `<div class="line" style="grid-template-columns:56px 1fr auto"><div class="em" style="font-size:2rem">${i.emoji}</div><div>${esc(i.name)}<div class="muted">Qty ${i.qty}</div></div><b>${money(i.price * i.qty)}</b></div>`).join("")}
      </div>
    </section>`).join("");
}

/* ---------- cart actions ---------- */
async function addToCart(productId, qty = 1, silent = false) {
  try {
    state.cart = await api("/cart", { method: "POST", body: { productId, qty } });
    renderHeader();
    if (!silent) toast("Added to cart ✓");
  } catch (e) { toast(e.message); }
}
async function setQty(productId, qty) {
  state.cart = await api("/cart/" + productId, { method: "PUT", body: { qty } });
  renderHeader();
  viewCart();
}
async function removeItem(productId) {
  state.cart = await api("/cart/" + productId, { method: "DELETE" });
  renderHeader();
  viewCart();
}

/* ---------- auth ---------- */
let authMode = "login";
let afterAuthHash = null;

function openAuth(mode = "login", redirect = null) {
  authMode = mode;
  afterAuthHash = redirect;
  const isReg = mode === "register";
  $("#authTitle").textContent = isReg ? "Create account" : "Sign in";
  $("#authSubmit").textContent = isReg ? "Create account" : "Sign in";
  $("#nameRow").classList.toggle("hidden", !isReg);
  $("#authSwitchText").textContent = isReg ? "Already have an account?" : "New to ShopNest?";
  $("#authSwitch").textContent = isReg ? "Sign in" : "Create an account";
  $("#authError").textContent = "";
  $("#authModal").classList.remove("hidden");
  setTimeout(() => $("#authForm [name=" + (isReg ? "name" : "email") + "]").focus(), 30);
}
function closeAuth() { $("#authModal").classList.add("hidden"); }

function setSession(token, user) {
  state.token = token; state.user = user;
  if (token) { localStorage.setItem("sn_token", token); localStorage.setItem("sn_user", JSON.stringify(user)); }
  else { localStorage.removeItem("sn_token"); localStorage.removeItem("sn_user"); }
}

$("#authForm").addEventListener("submit", async e => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  try {
    const path = authMode === "register" ? "/auth/register" : "/auth/login";
    const { token, user } = await api(path, { method: "POST", body: f });
    setSession(token, user);
    e.target.reset();
    closeAuth();
    await refreshCart();
    toast(`Welcome, ${user.name.split(" ")[0]}!`);
    if (afterAuthHash) location.hash = afterAuthHash;
    route();
  } catch (err) { $("#authError").textContent = err.message; }
});
$("#authSwitch").onclick = e => { e.preventDefault(); openAuth(authMode === "login" ? "register" : "login", afterAuthHash); };
$("#authClose").onclick = closeAuth;
$("#authModal").addEventListener("click", e => { if (e.target.id === "authModal") closeAuth(); });
document.addEventListener("keydown", e => { if (e.key === "Escape") closeAuth(); });

$("#accountLink").onclick = async e => {
  e.preventDefault();
  if (!state.user) return openAuth("login");
  try { await api("/auth/logout", { method: "POST" }); } catch { /* ignore */ }
  setSession(null, null);
  await refreshCart();
  toast("Signed out");
  location.hash = "#/";
  route();
};

/* ---------- search & global click handling ---------- */
$("#searchForm").addEventListener("submit", e => {
  e.preventDefault();
  state.filters.q = $("#searchInput").value.trim();
  state.filters.category = $("#searchCategory").value;
  if (location.hash === "#/" || location.hash === "") route(); else location.hash = "#/";
});

app.addEventListener("click", e => {
  const t = e.target.closest("[data-go],[data-add],[data-cat],[data-inc],[data-dec],[data-remove]");
  if (!t) return;
  if (t.dataset.go) location.hash = t.dataset.go;
  else if (t.dataset.add) addToCart(Number(t.dataset.add));
  else if (t.dataset.cat) { state.filters.category = t.dataset.cat; state.filters.q = ""; $("#searchInput").value = ""; renderHeader(); viewHome(); }
  else if (t.dataset.inc) setQty(Number(t.dataset.inc), Number(t.dataset.qty) + 1);
  else if (t.dataset.dec) {
    const q = Number(t.dataset.qty);
    q <= 1 ? removeItem(Number(t.dataset.dec)) : setQty(Number(t.dataset.dec), q - 1);
  }
});
app.addEventListener("change", e => {
  if (e.target.id === "sortSel") { state.filters.sort = e.target.value; viewHome(); }
});

/* ---------- router ---------- */
async function route() {
  const hash = location.hash || "#/";
  window.scrollTo(0, 0);
  try {
    let m;
    if (hash === "#/" || hash === "") await viewHome();
    else if ((m = /^#\/product\/(\d+)$/.exec(hash))) await viewProduct(m[1]);
    else if (hash === "#/cart") await viewCart();
    else if (hash === "#/checkout") await viewCheckout();
    else if (hash === "#/orders") await viewOrders();
    else await viewHome();
  } catch (err) {
    if (err.status === 401) { setSession(null, null); renderHeader(); openAuth("login", hash); }
    else app.innerHTML = `<div class="card empty"><h2>Something went wrong</h2><p class="muted">${esc(err.message)}</p><a href="#/">Back to shop</a></div>`;
  }
}
window.addEventListener("hashchange", route);

/* ---------- boot ---------- */
(async function init() {
  try { state.categories = await api("/categories"); } catch { /* offline */ }
  if (state.token) {
    try { state.user = (await api("/auth/me")).user; }
    catch { setSession(null, null); }
  }
  await refreshCart();
  renderHeader();
  route();
})();
