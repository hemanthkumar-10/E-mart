# ShopNest – e-commerce demo (HTML + CSS + JavaScript + Node.js)

A small shopping site where the frontend talks to a real backend API.

## Run it

```bash
node server.js        # needs Node 18+, no npm install required
```

Open http://localhost:3000

## Structure

```
shopnest/
├── server.js        Backend: static file server + REST API
├── products.js      Product catalogue (seed data)
├── db.json          Created automatically: users, carts, orders
└── public/
    ├── index.html   Page shell
    ├── style.css    Styling (responsive)
    └── app.js       Frontend logic, calls the API with fetch()
```

## API

| Method | Route | Purpose |
|---|---|---|
| GET | /api/products?q=&category=&sort= | Search, filter, sort |
| GET | /api/products/:id | Product details |
| GET | /api/categories | Category list |
| POST | /api/auth/register, /api/auth/login | Create account / sign in |
| GET | /api/auth/me | Current user |
| POST | /api/auth/logout | Sign out |
| GET/POST | /api/cart | View cart / add item |
| PUT/DELETE | /api/cart/:productId | Change quantity / remove |
| GET/POST | /api/orders | Order history / place order (login required) |

## Notes

- Guests get a cart tied to a generated ID; it merges into the user's cart on sign-in.
- Passwords are hashed with scrypt. Sessions use random bearer tokens.
- Payments are a demo only. Nothing is charged.
- To go further: swap db.json for SQLite/PostgreSQL, add real images, and integrate a payment gateway.
